"""La biblioteca de cada usuario: subir, listar, editar, reproducir y borrar."""

from __future__ import annotations

import uuid
from pathlib import PurePosixPath

from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.config import Settings
from app.models import (
    Job,
    MediaItem,
    MediaKind,
    MediaStatus,
    Rendition,
    RenditionKind,
    User,
)
from app.storage import Storage, UploadTarget

AUDIO_EXTENSIONS = {
    ".mp3": "audio/mpeg",
    ".m4a": "audio/mp4",
    ".aac": "audio/aac",
    ".flac": "audio/flac",
    ".ogg": "audio/ogg",
    ".opus": "audio/ogg",
    ".wav": "audio/wav",
    ".aif": "audio/aiff",
    ".aiff": "audio/aiff",
    ".weba": "audio/webm",
}
MB = 1024 * 1024


class LibraryError(Exception):
    pass


def used_bytes(db: Session, owner_id: uuid.UUID) -> int:
    """Lo que ocupa: lo convertido más los originales que todavía no se borraron."""
    sources = db.scalar(
        select(func.coalesce(func.sum(MediaItem.source_bytes), 0)).where(
            MediaItem.owner_id == owner_id, MediaItem.source_key.is_not(None)
        )
    )
    renditions = db.scalar(
        select(func.coalesce(func.sum(Rendition.size_bytes), 0))
        .join(MediaItem, MediaItem.id == Rendition.item_id)
        .where(MediaItem.owner_id == owner_id)
    )
    return int(sources or 0) + int(renditions or 0)


def start_upload(
    db: Session, storage: Storage, settings: Settings, owner: User, *, filename: str, size: int
) -> tuple[MediaItem, UploadTarget]:
    name = PurePosixPath(filename.replace("\\", "/")).name.replace("\x00", "")[:255]
    content_type = AUDIO_EXTENSIONS.get(PurePosixPath(name).suffix.lower())
    if content_type is None:
        raise LibraryError("Ese formato no se puede subir. Probá con MP3, M4A, FLAC, OGG o WAV.")
    if size > settings.max_upload_mb * MB:
        raise LibraryError(f"El archivo supera los {settings.max_upload_mb} MB.")
    # Bloquea al usuario para que dos subidas a la vez no pasen juntas el límite de espacio.
    db.execute(select(User.id).where(User.id == owner.id).with_for_update())
    if used_bytes(db, owner.id) + size > settings.user_quota_mb * MB:
        raise LibraryError("No te queda espacio. Borrá algún tema para subir otro.")

    item_id = uuid.uuid4()
    item = MediaItem(
        id=item_id,
        owner_id=owner.id,
        kind=MediaKind.AUDIO,
        title=PurePosixPath(name).stem[:200] or "Sin título",
        source_name=name,
        source_type=content_type,
        source_key=f"{item_id}/original",
        source_bytes=size,
    )
    db.add(item)
    db.commit()
    return item, storage.upload_target(f"{item_id}/original", content_type, size)


def finish_upload(db: Session, storage: Storage, item: MediaItem) -> None:
    db.refresh(item, with_for_update=True)
    if item.status != MediaStatus.UPLOADING or item.source_key is None:
        return  # Ya estaba confirmado: repetir el pedido no duplica el trabajo.
    size = storage.size(item.source_key)
    if size is None:
        raise LibraryError("El archivo no terminó de subir. Probá de nuevo.")
    if size != item.source_bytes:
        raise LibraryError("El archivo llegó incompleto. Probá de nuevo.")
    item.status = MediaStatus.PROCESSING
    db.add(Job(item_id=item.id))
    db.commit()


def list_items(db: Session, owner: User) -> list[MediaItem]:
    return list(
        db.scalars(
            select(MediaItem)
            .where(MediaItem.owner_id == owner.id, MediaItem.status != MediaStatus.UPLOADING)
            .order_by(MediaItem.created_at.desc(), MediaItem.id)
        )
    )


def get_owned(db: Session, owner: User, item_id: uuid.UUID) -> MediaItem | None:
    return db.scalar(
        select(MediaItem)
        .where(MediaItem.id == item_id, MediaItem.owner_id == owner.id)
        .options(selectinload(MediaItem.renditions))
    )


def audio_rendition(item: MediaItem) -> Rendition | None:
    if item.status != MediaStatus.READY:
        return None
    return next((r for r in item.renditions if r.kind == RenditionKind.AUDIO), None)


def delete_item(db: Session, storage: Storage, item: MediaItem) -> None:
    keys = [r.key for r in item.renditions]
    keys += [key for key in (item.source_key, item.cover_key) if key]
    db.delete(item)
    db.commit()
    storage.delete(*keys)
