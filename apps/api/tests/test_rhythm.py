from __future__ import annotations

import subprocess
from collections.abc import Callable
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app import rhythm
from app.config import Settings
from app.converter import read_levels
from app.db import session_factory
from app.models import MediaItem
from app.storage import LocalStorage
from app.worker import find_missing_rhythm

from .test_library import upload

SignUp = Callable[[str], TestClient]


def make_drum(path: Path, every: float, seconds: int = 12) -> Path:
    """Un bombo que suena cada `every` segundos."""
    hit = f"sin(2*PI*70*t)*exp(-18*mod(t,{every}))"
    command = ["ffmpeg", "-v", "error", "-y", "-f", "lavfi"]
    subprocess.run([*command, "-i", f"aevalsrc='{hit}':d={seconds}", str(path)], check=True)
    return path


@pytest.mark.parametrize("every", [0.4, 0.5, 0.75])
def test_it_finds_every_beat(every: float, tmp_path: Path, settings: Settings) -> None:
    bands = read_levels(make_drum(tmp_path / "bombo.wav", every), rhythm.RATE, settings)
    found = [frame / rhythm.RATE for frame, _ in rhythm.find_beats(bands)]
    assert abs(len(found) - 12 / every) <= 1
    assert all(abs(beat - round(beat / every) * every) < 0.05 for beat in found)


@pytest.mark.parametrize("sound", ["sine=d=8", "anoisesrc=d=8:seed=1", "anullsrc=d=8", "sine=d=1"])
def test_without_a_pulse_there_is_no_rhythm(sound: str, tmp_path: Path, settings: Settings) -> None:
    path = tmp_path / "sonido.wav"
    command = ["ffmpeg", "-v", "error", "-f", "lavfi", "-i", sound, "-t", "8", str(path)]
    subprocess.run(command, check=True)
    assert rhythm.analyze(path, 8, settings) == ""


def test_a_broken_file_or_a_long_one_has_no_rhythm(tmp_path: Path, settings: Settings) -> None:
    path = tmp_path / "roto.mp3"
    path.write_bytes(b"no es musica")
    assert rhythm.analyze(path, 10, settings) == ""
    assert rhythm.analyze(path, rhythm.MAX_SECONDS + 1, settings) == ""


def test_uploads_get_their_rhythm(
    sign_up: SignUp, convert: Callable[[], bool], make_audio: Callable[..., Path], tmp_path: Path
) -> None:
    client = sign_up("ana@test.com")
    upload(client, make_drum(tmp_path / "bombo.mp3", 0.5))
    assert convert() is True
    item = client.get("/api/media").json()["items"][0]
    assert item["has_rhythm"] is True
    path = f"/api/media/{item['id']}/rhythm"
    found = client.get(path).json()
    assert len(found["beats"]) == len(found["force"]) >= 22
    assert max(found["force"]) == 9
    assert sign_up("beto@test.com").get(path).status_code == 404

    client.delete(f"/api/media/{item['id']}")
    upload(client, make_audio("fijo.mp3"))
    assert convert() is True
    item = client.get("/api/media").json()["items"][0]
    assert item["has_rhythm"] is False
    assert client.get(f"/api/media/{item['id']}/rhythm").status_code == 404


def test_what_was_already_there_is_completed_once(
    sign_up: SignUp,
    convert: Callable[[], bool],
    db: Session,
    storage: LocalStorage,
    settings: Settings,
    tmp_path: Path,
) -> None:
    client = sign_up("ana@test.com")
    upload(client, make_drum(tmp_path / "bombo.mp3", 0.5))
    assert convert() is True
    db.execute(update(MediaItem).values(rhythm=None))
    db.commit()
    assert client.get("/api/media").json()["items"][0]["has_rhythm"] is False
    assert find_missing_rhythm(session_factory(), storage, settings) is True
    assert client.get("/api/media").json()["items"][0]["has_rhythm"] is True
    assert find_missing_rhythm(session_factory(), storage, settings) is False

    # Si falta el archivo, no se insiste para siempre.
    db.execute(update(MediaItem).values(rhythm=None))
    db.commit()
    for rendition in db.scalars(select(MediaItem)).one().renditions:
        storage.delete(rendition.key)
    assert find_missing_rhythm(session_factory(), storage, settings) is True
    assert find_missing_rhythm(session_factory(), storage, settings) is False
