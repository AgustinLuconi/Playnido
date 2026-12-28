"""Proceso aparte que convierte lo subido. Puede correr en la nube o en una compu."""

from __future__ import annotations

import logging
import tempfile
import threading
import time
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path

from sqlalchemy import or_, select, update
from sqlalchemy.orm import Session, sessionmaker

from app import limits, rhythm
from app.accounts import purge_expired
from app.config import Settings
from app.converter import (
    ConversionError,
    HlsTrack,
    SourceInfo,
    convert_audio,
    convert_video,
    extract_cover,
    probe,
)
from app.library import delete_item
from app.models import (
    Job,
    JobStatus,
    MediaItem,
    MediaKind,
    MediaStatus,
    Rendition,
    RenditionKind,
)
from app.storage import Storage

log = logging.getLogger("app.worker")

GENERIC_ERROR = "No pudimos convertir el archivo. Probá subirlo de nuevo."


def claim_job(
    db: Session, settings: Settings, only: MediaKind | None = None
) -> tuple[uuid.UUID, uuid.UUID, int] | None:
    """Toma el próximo trabajo. SKIP LOCKED deja correr varios procesos sin pisarse."""
    now = datetime.now(UTC)
    # Un trabajo sin señales de vida es de un proceso que se cortó.
    stale = now - timedelta(minutes=settings.job_stale_minutes)
    waiting = (
        select(Job)
        .where(
            or_(
                (Job.status == JobStatus.QUEUED) & (Job.run_after <= now),
                (Job.status == JobStatus.RUNNING) & (Job.heartbeat_at < stale),
            )
        )
        .order_by(Job.run_after)
        .limit(1)
        .with_for_update(skip_locked=True, of=Job)
    )
    if only is not None:
        waiting = waiting.join(MediaItem, MediaItem.id == Job.item_id).where(MediaItem.kind == only)
    job = db.scalar(waiting)
    if job is None:
        db.rollback()
        return None
    job.status = JobStatus.RUNNING
    job.heartbeat_at = now
    job.attempts += 1
    db.commit()
    return job.id, job.item_id, job.attempts


class CancelledError(Exception):
    """Lo borraron, o lo retomó otro proceso, mientras se convertía."""


class Reporter:
    """Guarda el avance y la señal de vida cada pocos segundos, con su propia conexión."""

    def __init__(self, sessions: sessionmaker[Session], job_id: uuid.UUID, attempt: int) -> None:
        self._sessions = sessions
        self._job_id = job_id
        self._attempt = attempt
        self._next = 0.0

    def __call__(self, fraction: float) -> None:
        if time.monotonic() < self._next:
            return
        self._next = time.monotonic() + 3
        with self._sessions() as db:
            item_id = db.scalar(
                update(Job)
                .where(Job.id == self._job_id, Job.attempts == self._attempt)
                .values(heartbeat_at=datetime.now(UTC))
                .returning(Job.item_id)
            )
            if item_id is None:
                raise CancelledError
            # 99 como mucho: falta guardar los archivos.
            progress = min(99, int(fraction * 100))
            db.execute(update(MediaItem).where(MediaItem.id == item_id).values(progress=progress))
            db.commit()


def _make_renditions(
    storage: Storage,
    settings: Settings,
    item_id: uuid.UUID,
    source: Path,
    info: SourceInfo,
    report: Reporter,
) -> list[Rendition]:
    folder = source.parent
    if info.video_size is None:
        audio = convert_audio(source, info, folder, settings)
        made: list[tuple[RenditionKind, Path, str, HlsTrack | None]] = [
            (RenditionKind.AUDIO, audio.path, audio.content_type, None)
        ]
    else:
        made = [
            (
                RenditionKind.HLS_AUDIO if track.name == "audio" else RenditionKind.HLS_VIDEO,
                track.path,
                "audio/mp4" if track.name == "audio" else "video/mp4",
                track,
            )
            for track in convert_video(source, info, folder, settings, report)
        ]
    result = []
    for kind, path, content_type, track in made:
        key = f"{item_id}/{path.name}"
        storage.save(key, path, content_type)
        result.append(
            Rendition(
                kind=kind,
                key=key,
                content_type=content_type,
                size_bytes=path.stat().st_size,
                name=track.name if track else None,
                width=track.width if track else None,
                height=track.height if track else None,
                bandwidth=track.bandwidth if track else None,
                playlist=track.playlist if track else None,
            )
        )
    return result


def _convert(
    db: Session,
    storage: Storage,
    settings: Settings,
    job_id: uuid.UUID,
    item_id: uuid.UUID,
    report: Reporter,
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
        is_video = info.video_size is not None
        renditions = _make_renditions(storage, settings, item_id, source, info, report)
        beats = rhythm.analyze(source, info.duration, settings) if info.audio_codec else ""
        cover = None
        if is_video or info.has_cover:
            at = info.duration * 0.1 if is_video else 0
            cover = extract_cover(source, folder, settings, at=at)
        cover_key = f"{item_id}/cover.jpg" if cover else None
        if cover and cover_key:
            storage.save(cover_key, cover, "image/jpeg")

    item = db.scalar(select(MediaItem).where(MediaItem.id == item_id).with_for_update())
    if item is None:  # Lo borraron mientras se convertía.
        db.rollback()
        storage.delete(*(r.key for r in renditions), *([cover_key] if cover_key else []))
        return
    # Si el usuario ya cambió el título a mano, se respeta.
    if info.title and item.title == Path(source_name).stem[:200]:
        item.title = info.title
    # Un .mp4 o .webm puede traer solo sonido.
    item.kind = MediaKind.VIDEO if is_video else MediaKind.AUDIO
    item.artist = item.artist or info.artist
    item.album = item.album or info.album
    item.lyrics = item.lyrics or info.lyrics
    item.rhythm = beats
    item.duration_seconds = info.duration
    # Lo mismo con la tapa: la que eligió queda, y la del archivo no hace falta.
    spare = cover_key if item.cover_key else None
    item.cover_key = item.cover_key or cover_key
    item.renditions = renditions
    item.status = MediaStatus.READY
    item.progress = 100
    item.error = None
    item.source_key = None
    job = db.get_one(Job, job_id)
    job.status = JobStatus.DONE
    job.error = None
    db.commit()
    storage.delete(source_key, *([spare] if spare else []))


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


def run_once(
    sessions: sessionmaker[Session],
    storage: Storage,
    settings: Settings,
    only: MediaKind | None = None,
) -> bool:
    """Procesa un trabajo. Devuelve False si no había ninguno."""
    with sessions() as db:
        claimed = claim_job(db, settings, only)
        if claimed is None:
            return False
        job_id, item_id, attempts = claimed
        try:
            _convert(db, storage, settings, job_id, item_id, Reporter(sessions, job_id, attempts))
            log.info("Convertido %s", item_id)
        except CancelledError:
            log.info("Se dejó de convertir %s", item_id)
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


def find_missing_rhythm(
    sessions: sessionmaker[Session],
    storage: Storage,
    settings: Settings,
    only: MediaKind | None = None,
) -> bool:
    """Busca el ritmo de algo convertido antes de que existiera. Devuelve False si no quedaba."""
    query = select(MediaItem).where(
        MediaItem.rhythm.is_(None), MediaItem.status == MediaStatus.READY
    )
    if only is not None:
        query = query.where(MediaItem.kind == only)
    with sessions() as db:
        item = db.scalar(query.order_by(MediaItem.created_at.desc()).limit(1))
        if item is None:
            return False
        item_id, duration = item.id, item.duration_seconds or 0
        sound = (RenditionKind.AUDIO, RenditionKind.HLS_AUDIO)
        key = next((r.key for r in item.renditions if r.kind in sound), None)
        db.commit()  # No dejar la conexión ocupada mientras se analiza.
        beats = ""
        if key and duration <= rhythm.MAX_SECONDS:
            try:
                with tempfile.TemporaryDirectory(prefix="media-") as folder:
                    source = Path(folder) / "sonido"
                    storage.download(key, source)
                    beats = rhythm.analyze(source, duration, settings)
            except Exception:  # Queda sin ritmo: insistir trabaría a los que siguen.
                log.exception("No se pudo buscar el ritmo de %s", item_id)
        db.execute(update(MediaItem).where(MediaItem.id == item_id).values(rhythm=beats))
        db.commit()
    return True


def clean_up(db: Session, storage: Storage, settings: Settings) -> None:
    """Borra sesiones vencidas y subidas que quedaron a medias hace más de un día."""
    purge_expired(db, settings)
    limits.purge(db)
    limit = datetime.now(UTC) - timedelta(days=1)
    abandoned = db.scalars(
        select(MediaItem).where(
            MediaItem.status == MediaStatus.UPLOADING, MediaItem.created_at < limit
        )
    ).all()
    for item in abandoned:
        delete_item(db, storage, item)


def has_pending(sessions: sessionmaker[Session], only: MediaKind | None = None) -> bool:
    """Si queda algo por convertir, aunque lo tenga otro proceso o espere un reintento."""
    query = select(Job.id).where(Job.status.in_((JobStatus.QUEUED, JobStatus.RUNNING)))
    if only is not None:
        query = query.join(MediaItem, MediaItem.id == Job.item_id).where(MediaItem.kind == only)
    with sessions() as db:
        return db.scalar(query.limit(1)) is not None


def run_until_done(
    sessions: sessionmaker[Session],
    storage: Storage,
    settings: Settings,
    only: MediaKind | None = None,
    *,
    poll: float = 10,
) -> None:
    """Convierte lo que haya y termina. Es lo cómodo para correrlo en una compu cada tanto."""
    while True:
        while run_once(sessions, storage, settings, only):
            pass
        if not has_pending(sessions, only):
            while find_missing_rhythm(sessions, storage, settings, only):
                pass
            return
        time.sleep(poll)


class AudioWorker:
    """Convierte la música dentro del proceso de la API.

    Solo mira la base cuando le avisan que se subió algo: preguntar todo el tiempo no dejaría
    dormir a una base gratuita, que cobra por el tiempo que está despierta.
    """

    def __init__(
        self,
        sessions: sessionmaker[Session],
        storage: Storage,
        settings: Settings,
        *,
        retry: float = 30,
    ) -> None:
        self._sessions = sessions
        self._storage = storage
        self._settings = settings
        self._retry = retry
        self._wake = threading.Event()
        self._stopping = False
        self._thread = threading.Thread(target=self._run, name="convertir-musica", daemon=True)

    def start(self) -> None:
        self._thread.start()

    def notify(self) -> None:
        self._wake.set()

    def stop(self) -> None:
        self._stopping = True
        self._wake.set()

    def _run(self) -> None:
        next_clean_up = 0.0
        while not self._stopping:
            self._wake.clear()
            wait: float | None = None
            try:
                context = (self._sessions, self._storage, self._settings, MediaKind.AUDIO)
                while not self._stopping and (run_once(*context) or find_missing_rhythm(*context)):
                    pass
                if time.monotonic() >= next_clean_up:
                    with self._sessions() as db:
                        clean_up(db, self._storage, self._settings)
                    next_clean_up = time.monotonic() + 3600
                if has_pending(self._sessions, MediaKind.AUDIO):
                    wait = self._retry  # Espera un reintento, o uno que se cortó.
            except Exception:
                log.exception("Error al convertir; sigue en un rato")
                wait = self._retry
            self._wake.wait(wait)


def run_forever(
    sessions: sessionmaker[Session],
    storage: Storage,
    settings: Settings,
    only: MediaKind | None = None,
    *,
    poll: float = 3,
) -> None:
    log.info("Esperando archivos para convertir")
    next_clean_up = 0.0
    while True:
        try:
            if time.monotonic() >= next_clean_up:
                with sessions() as db:
                    clean_up(db, storage, settings)
                next_clean_up = time.monotonic() + 3600
            context = (sessions, storage, settings, only)
            if run_once(*context) or find_missing_rhythm(*context):
                continue
        except Exception:
            log.exception("Error del proceso; sigue en un rato")
            time.sleep(10)
        time.sleep(poll)
