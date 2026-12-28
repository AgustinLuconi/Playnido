"""La biblioteca de cada usuario: subir, listar, editar, reproducir y borrar."""

from __future__ import annotations

import secrets
import tempfile
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path, PurePosixPath

from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import InvalidRequestError
from sqlalchemy.orm import Session, selectinload

from app.config import Settings
from app.converter import ConversionError, make_cover
from app.models import (
    Favorite,
    Job,
    MediaItem,
    MediaKind,
    MediaStatus,
    Play,
    PlaybackPosition,
    Rendition,
    RenditionKind,
    User,
)
from app.storage import Storage, UploadTarget

EXTENSIONS = {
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
    ".mp4": "video/mp4",
    ".m4v": "video/mp4",
    ".mov": "video/quicktime",
    ".mkv": "video/x-matroska",
    ".webm": "video/webm",
    ".avi": "video/x-msvideo",
}
MB = 1024 * 1024
HISTORY_SIZE = 100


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


def quota_mb(user: User, settings: Settings) -> int:
    return settings.user_quota_mb if user.quota_mb is None else user.quota_mb


def total_bytes(db: Session) -> int:
    sources = select(func.coalesce(func.sum(MediaItem.source_bytes), 0)).where(
        MediaItem.source_key.is_not(None)
    )
    renditions = select(func.coalesce(func.sum(Rendition.size_bytes), 0))
    return int(db.scalar(sources) or 0) + int(db.scalar(renditions) or 0)


def start_upload(
    db: Session, storage: Storage, settings: Settings, owner: User, *, filename: str, size: int
) -> tuple[MediaItem, UploadTarget]:
    name = PurePosixPath(filename.replace("\\", "/")).name.replace("\x00", "")[:255]
    content_type = EXTENSIONS.get(PurePosixPath(name).suffix.lower())
    if content_type is None:
        raise LibraryError(
            "Ese formato no se puede subir. Probá con MP3, M4A, FLAC, OGG o WAV, "
            "o con un video MP4, MOV, MKV o WEBM."
        )
    kind = MediaKind.VIDEO if content_type.startswith("video/") else MediaKind.AUDIO
    limit = settings.max_video_mb if kind == MediaKind.VIDEO else settings.max_audio_mb
    if size > limit * MB:
        raise LibraryError(f"El archivo supera los {limit} MB.")
    # Bloquea al usuario para que dos subidas a la vez no pasen juntas el límite de espacio.
    db.execute(select(User.id).where(User.id == owner.id).with_for_update())
    if used_bytes(db, owner.id) + size > quota_mb(owner, settings) * MB:
        raise LibraryError("No te queda espacio. Borrá algo para poder subir más.")
    since = datetime.now(UTC) - timedelta(days=1)
    today = db.scalar(
        select(func.count()).where(MediaItem.owner_id == owner.id, MediaItem.created_at > since)
    )
    if (today or 0) >= settings.max_uploads_per_day:
        raise LibraryError(
            f"Llegaste a las {settings.max_uploads_per_day} subidas de hoy. Seguí mañana."
        )
    if settings.total_storage_mb and total_bytes(db) + size > settings.total_storage_mb * MB:
        raise LibraryError("Ya no queda espacio en el servidor. Avisale a quien lo administra.")

    item_id = uuid.uuid4()
    item = MediaItem(
        id=item_id,
        owner_id=owner.id,
        kind=kind,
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
        .options(selectinload(MediaItem.renditions), selectinload(MediaItem.owner))
    )


def renditions(item: MediaItem, kind: RenditionKind) -> list[Rendition]:
    """Las versiones de ese tipo, de mayor a menor calidad. Vacío si todavía no está listo."""
    if item.status != MediaStatus.READY:
        return []
    found = [r for r in item.renditions if r.kind == kind]
    return sorted(found, key=lambda r: r.bandwidth or 0, reverse=True)


def positions(db: Session, user: User) -> dict[uuid.UUID, float]:
    rows = db.execute(
        select(PlaybackPosition.item_id, PlaybackPosition.seconds).where(
            PlaybackPosition.user_id == user.id
        )
    )
    return {item_id: seconds for item_id, seconds in rows}


def save_position(db: Session, user: User, item: MediaItem, seconds: float) -> None:
    db.execute(
        insert(PlaybackPosition)
        .values(user_id=user.id, item_id=item.id, seconds=seconds)
        .on_conflict_do_update(
            index_elements=["user_id", "item_id"],
            set_={"seconds": seconds, "updated_at": func.now()},
        )
    )
    db.commit()


def favorites(db: Session, user: User) -> set[uuid.UUID]:
    return set(db.scalars(select(Favorite.item_id).where(Favorite.user_id == user.id)))


def set_favorite(db: Session, user: User, item: MediaItem, value: bool) -> None:
    if value:
        db.execute(
            insert(Favorite).values(user_id=user.id, item_id=item.id).on_conflict_do_nothing()
        )
    else:
        db.execute(delete(Favorite).where(Favorite.user_id == user.id, Favorite.item_id == item.id))
    db.commit()


def add_play(db: Session, user: User, item: MediaItem) -> None:
    db.add(Play(user_id=user.id, item_id=item.id))
    db.commit()


def history(db: Session, user: User) -> list[tuple[uuid.UUID, datetime]]:
    """Lo último que escuchó o vio, sin repetir: cada cosa aparece por su última vez."""
    last = func.max(Play.played_at)
    rows = db.execute(
        select(Play.item_id, last)
        .where(Play.user_id == user.id)
        .group_by(Play.item_id)
        .order_by(last.desc())
        .limit(HISTORY_SIZE)
    )
    return [(item_id, played_at) for item_id, played_at in rows]


def clear_history(db: Session, user: User) -> None:
    db.execute(delete(Play).where(Play.user_id == user.id))
    db.commit()


def set_cover(
    db: Session, storage: Storage, settings: Settings, item: MediaItem, image: bytes
) -> None:
    """Cambia la tapa. Con `image` vacío la saca."""
    key = None
    if image:
        with tempfile.TemporaryDirectory(prefix="tapa-") as folder:
            try:
                cover = make_cover(image, Path(folder), settings)
            except ConversionError as error:
                raise LibraryError(str(error)) from error
            # Otro nombre cada vez: así nadie se queda con la anterior guardada.
            key = f"{item.id}/cover-{secrets.token_hex(4)}.jpg"
            storage.save(key, cover, "image/jpeg")
    try:
        db.refresh(item, with_for_update=True)
    except InvalidRequestError:  # Lo borraron mientras tanto.
        db.rollback()
        if key:
            storage.delete(key)
        return
    before, item.cover_key = item.cover_key, key
    db.commit()
    if before:
        storage.delete(before)


def delete_item(db: Session, storage: Storage, item: MediaItem) -> None:
    keys = [r.key for r in item.renditions]
    keys += [key for key in (item.source_key, item.cover_key) if key]
    db.delete(item)
    db.commit()
    storage.delete(*keys)
