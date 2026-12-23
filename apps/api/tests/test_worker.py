from __future__ import annotations

from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.config import Settings
from app.db import session_factory
from app.models import Job, JobStatus, MediaItem, MediaStatus
from app.storage import LocalStorage
from app.worker import claim_job, clean_up, run_once

from .test_library import upload


@pytest.fixture
def queued(sign_up: Callable[[str], TestClient], make_audio: Callable[..., Path]) -> str:
    return upload(sign_up("ana@test.com"), make_audio("cola.mp3"))


def test_two_workers_do_not_take_the_same_job(queued: str, db: Session, settings: Settings) -> None:
    db.scalar(select(Job).with_for_update())  # Otro proceso lo está tomando.
    with session_factory()() as other:
        assert claim_job(other, settings) is None


def test_a_job_from_a_dead_worker_is_taken_again(
    queued: str, db: Session, settings: Settings, storage: LocalStorage
) -> None:
    assert claim_job(db, settings) is not None
    assert claim_job(db, settings) is None
    db.execute(update(Job).values(heartbeat_at=datetime.now(UTC) - timedelta(days=1)))
    db.commit()
    assert run_once(session_factory(), storage, settings) is True
    assert db.scalars(select(Job.status)).one() == JobStatus.DONE


class DownStorage(LocalStorage):
    def download(self, key: str, target: Path) -> None:
        raise ConnectionError("sin conexión")


def test_temporary_errors_are_retried_and_then_reported(
    queued: str, db: Session, settings: Settings, storage: LocalStorage
) -> None:
    down = DownStorage(settings)
    for attempt in range(1, settings.job_max_attempts + 1):
        db.execute(update(Job).values(run_after=datetime.now(UTC)))
        db.commit()
        assert run_once(session_factory(), down, settings) is True
        db.expire_all()
        job = db.scalars(select(Job)).one()
        assert job.attempts == attempt
        last = attempt == settings.job_max_attempts
        assert job.status == (JobStatus.FAILED if last else JobStatus.QUEUED)
        db.commit()
    assert db.scalars(select(MediaItem.status)).one() == MediaStatus.FAILED


def test_abandoned_uploads_are_removed(
    sign_up: Callable[[str], TestClient], db: Session, settings: Settings, storage: LocalStorage
) -> None:
    ana = sign_up("ana@test.com")
    ana.post("/api/media", json={"filename": "vieja.mp3", "size": 10})
    db.execute(update(MediaItem).values(created_at=datetime.now(UTC) - timedelta(days=2)))
    db.commit()
    ana.post("/api/media", json={"filename": "nueva.mp3", "size": 10})
    clean_up(db, storage, settings)
    assert db.scalars(select(MediaItem.title)).all() == ["nueva"]
