"""Proceso aparte que convierte lo subido. Puede correr en la nube o en una compu."""

from __future__ import annotations

import logging
import tempfile
import time
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path

from sqlalchemy import or_, select
from sqlalchemy.orm import Session, sessionmaker

from app.accounts import purge_expired
from app.config import Settings
from app.converter import ConversionError, convert_audio, extract_cover, probe
from app.library import delete_item
from app.models import (
    Job,
    JobStatus,
    MediaItem,
    MediaStatus,
    Rendition,
    RenditionKind,
)
from app.storage import Storage

log = logging.getLogger("app.worker")

GENERIC_ERROR = "No pudimos convertir el archivo. Probá subirlo de nuevo."


def claim_job(db: Session, settings: Settings) -> tuple[uuid.UUID, uuid.UUID, int] | None:
    """Toma el próximo trabajo. SKIP LOCKED deja correr varios procesos sin pisarse."""
    now = datetime.now(UTC)
    # Un trabajo que quedó corriendo mucho más que el límite es de un proceso que se cortó.
    stale = now - timedelta(seconds=settings.convert_timeout_seconds * 4)
    job = db.scalar(
        select(Job)
        .where(
            or_(
                (Job.status == JobStatus.QUEUED) & (Job.run_after <= now),
                (Job.status == JobStatus.RUNNING) & (Job.started_at < stale),
            )
        )
        .order_by(Job.run_after)
        .limit(1)
        .with_for_update(skip_locked=True)
    )
    if job is None:
        db.rollback()
        return None
    job.status = JobStatus.RUNNING
    job.started_at = now
    job.attempts += 1
    db.commit()
    return job.id, job.item_id, job.attempts


def _convert(
    db: Session, storage: Storage, settings: Settings, job_id: uuid.UUID, item_id: uuid.UUID
) -> None:
    item = db.get(MediaItem, item_id)
    if item is None or item.source_key is None:
        return
    source_key, source_name = item.source_key, item.source_name
    db.commit()  # No dejar la conexión ocupada mientras FFmpeg trabaja.

    with tempfile.TemporaryDirectory(prefix="media-") as name:
        folder = Path(name)
        source = folder / "original"
        storage.download(source_key, source)
        info = probe(source, settings)
        audio = convert_audio(source, info, folder, settings)
        cover = extract_cover(source, folder, settings) if info.has_cover else None

        audio_key = f"{item_id}/{audio.name}"
        cover_key = f"{item_id}/cover.jpg" if cover else None
        storage.save(audio_key, audio.path, audio.content_type)
        if cover and cover_key:
            storage.save(cover_key, cover, "image/jpeg")
        size = audio.path.stat().st_size

    item = db.scalar(select(MediaItem).where(MediaItem.id == item_id).with_for_update())
    if item is None:  # Lo borraron mientras se convertía.
        db.rollback()
        storage.delete(audio_key, *([cover_key] if cover_key else []))
        return
    # Si el usuario ya cambió el título a mano, se respeta.
    if info.title and item.title == Path(source_name).stem[:200]:
        item.title = info.title
    item.artist = item.artist or info.artist
    item.album = item.album or info.album
    item.duration_seconds = info.duration
    item.cover_key = cover_key
    item.renditions = [
        Rendition(
            kind=RenditionKind.AUDIO,
            key=audio_key,
            content_type=audio.content_type,
            size_bytes=size,
        )
    ]
    item.status = MediaStatus.READY
    item.error = None
    item.source_key = None
    job = db.get_one(Job, job_id)
    job.status = JobStatus.DONE
    job.error = None
    db.commit()
    storage.delete(source_key)


def _fail(db: Session, job_id: uuid.UUID, message: str, detail: str) -> None:
    db.rollback()
    job = db.get(Job, job_id)
    if job is None:
        return
    job.status = JobStatus.FAILED
    job.error = detail[:1000]
    item = db.get_one(MediaItem, job.item_id)
    item.status = MediaStatus.FAILED
    item.error = message
    db.commit()


def run_once(sessions: sessionmaker[Session], storage: Storage, settings: Settings) -> bool:
    """Procesa un trabajo. Devuelve False si no había ninguno."""
    with sessions() as db:
        claimed = claim_job(db, settings)
        if claimed is None:
            return False
        job_id, item_id, attempts = claimed
        try:
            _convert(db, storage, settings, job_id, item_id)
            log.info("Convertido %s", item_id)
        except ConversionError as error:
            _fail(db, job_id, str(error), str(error))
            log.warning("No se pudo convertir %s: %s", item_id, error)
        except Exception as error:
            log.exception("Falló el trabajo de %s", item_id)
            if attempts >= settings.job_max_attempts:
                _fail(db, job_id, GENERIC_ERROR, repr(error))
            else:
                db.rollback()
                job = db.get(Job, job_id)
                if job is not None:
                    job.status = JobStatus.QUEUED
                    job.run_after = datetime.now(UTC) + timedelta(seconds=30 * attempts)
                    job.error = repr(error)[:1000]
                    db.commit()
        return True


def clean_up(db: Session, storage: Storage, settings: Settings) -> None:
    """Borra sesiones vencidas y subidas que quedaron a medias hace más de un día."""
    purge_expired(db, settings)
    limit = datetime.now(UTC) - timedelta(days=1)
    abandoned = db.scalars(
        select(MediaItem).where(
            MediaItem.status == MediaStatus.UPLOADING, MediaItem.created_at < limit
        )
    ).all()
    for item in abandoned:
        delete_item(db, storage, item)


def run_forever(
    sessions: sessionmaker[Session], storage: Storage, settings: Settings, *, poll: float = 3
) -> None:
    log.info("Esperando archivos para convertir")
    next_clean_up = 0.0
    while True:
        try:
            if time.monotonic() >= next_clean_up:
                with sessions() as db:
                    clean_up(db, storage, settings)
                next_clean_up = time.monotonic() + 3600
            if run_once(sessions, storage, settings):
                continue
        except Exception:
            log.exception("Error del proceso; sigue en un rato")
            time.sleep(10)
        time.sleep(poll)
