from __future__ import annotations

import json
import re
import subprocess
from collections.abc import Callable
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session

from app.config import Settings
from app.converter import _qualities, _run_with_progress
from app.db import session_factory
from app.models import Job, JobStatus, MediaItem
from app.storage import LocalStorage
from app.worker import CancelledError, Reporter, claim_job

from .test_library import only_item, upload

Convert = Callable[[], bool]
Make = Callable[..., Path]


@pytest.fixture
def ana(sign_up: Callable[[str], TestClient]) -> TestClient:
    return sign_up("ana@test.com")


def playlist(client: TestClient, item_id: str, name: str) -> str:
    response = client.get(f"/api/media/{item_id}/hls/{name}.m3u8")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("application/vnd.apple.mpegurl")
    return response.text


def byte_ranges(text: str) -> list[tuple[int, int]]:
    found = re.findall(r'(?:BYTERANGE="|#EXT-X-BYTERANGE:)(\d+)@(\d+)', text)
    return [(int(size), int(start)) for size, start in found]


def test_video_gets_two_qualities_and_separate_audio(
    ana: TestClient, convert: Convert, make_video: Make, storage: LocalStorage, tmp_path: Path
) -> None:
    item_id = upload(ana, make_video("paseo.mp4"))
    assert only_item(ana)["kind"] == "video"
    convert()

    item = only_item(ana)
    assert (item["status"], item["progress"]) == ("ready", 100)
    assert item["duration_seconds"] == pytest.approx(9, abs=0.2)
    assert ana.get(item["cover_url"]).content.startswith(b"\xff\xd8")

    play = ana.get(f"/api/media/{item_id}/play").json()
    assert play["type"] == "hls"
    assert play["audio_url"].endswith("/hls/audio.m3u8")
    master = ana.get(play["url"]).text
    assert "RESOLUTION=1280x720" in master
    assert "RESOLUTION=854x480" in master
    assert master.index("720.m3u8") < master.index("480.m3u8")

    # Las partes cubren cada archivo entero y todas las calidades cortan igual.
    times = []
    for name in ("720", "480"):
        text = playlist(ana, item_id, name)
        ranges = byte_ranges(text)
        assert len(ranges) == 4  # Encabezado y partes de 4, 4 y 1 segundos.
        size, start = ranges[-1]
        assert start + size <= (storage.root / item_id / f"{name}.mp4").stat().st_size
        times.append(re.findall(r"#EXTINF:([\d.]+)", text))
    assert times[0] == times[1]

    # Encabezado más una parte alcanzan para decodificar, que es lo que hace el navegador.
    text = playlist(ana, item_id, "480")
    url = next(line for line in text.splitlines() if line.startswith("/api/files/"))
    data = b""
    for size, start in byte_ranges(text)[:2]:
        part = ana.get(url, headers={"range": f"bytes={start}-{start + size - 1}"})
        assert (part.status_code, len(part.content)) == (206, size)
        data += part.content
    piece = tmp_path / "parte.mp4"
    piece.write_bytes(data)
    output = subprocess.run(
        ["ffprobe", "-v", "error", "-show_streams", "-of", "json", str(piece)],
        capture_output=True,
        check=True,
    ).stdout
    stream = json.loads(output)["streams"][0]
    # Lo mismo que anuncia la lista principal: avc1.4d4028.
    assert (stream["codec_name"], stream["profile"], stream["level"]) == ("h264", "Main", 40)


def test_vertical_video_is_measured_by_its_short_side(
    ana: TestClient, convert: Convert, make_video: Make
) -> None:
    item_id = upload(ana, make_video("vertical.mov", size="720x1280", seconds=1))
    convert()
    master = playlist(ana, item_id, "master")
    assert "RESOLUTION=720x1280" in master
    assert "RESOLUTION=480x854" in master


def test_small_video_without_sound(ana: TestClient, convert: Convert, make_video: Make) -> None:
    item_id = upload(ana, make_video("chico.webm", size="322x242", seconds=1, sound=False))
    convert()
    assert ana.get(f"/api/media/{item_id}/play").json()["audio_url"] is None
    master = playlist(ana, item_id, "master")
    assert master.count("#EXT-X-STREAM-INF") == 1
    assert "AUDIO" not in master
    assert ana.get(f"/api/media/{item_id}/hls/audio.m3u8").status_code == 404


@pytest.mark.parametrize(
    ("size", "expected"), [(1080, [720, 480]), (720, [720, 480]), (600, [480]), (241, [240])]
)
def test_never_enlarges(size: int, expected: list[int]) -> None:
    assert [side for side, _ in _qualities(size)] == expected


def test_mp4_with_only_sound_becomes_music(
    ana: TestClient, convert: Convert, make_audio: Make
) -> None:
    item_id = upload(ana, make_audio("solo-audio.m4a"), "solo-audio.mp4")
    convert()
    assert only_item(ana)["kind"] == "audio"
    assert ana.get(f"/api/media/{item_id}/play").json()["type"] == "file"


def test_playlists_are_private(
    ana: TestClient, sign_up: Callable[[str], TestClient], convert: Convert, make_video: Make
) -> None:
    item_id = upload(ana, make_video("mio.mp4", seconds=1))
    assert ana.get(f"/api/media/{item_id}/hls/master.m3u8").status_code == 404
    convert()
    beto = sign_up("beto@test.com")
    for name in ("master", "720", "audio"):
        assert beto.get(f"/api/media/{item_id}/hls/{name}.m3u8").status_code == 404
    assert beto.put(f"/api/media/{item_id}/position", json={"seconds": 1}).status_code == 404


def test_position_is_saved_and_updated(ana: TestClient, make_video: Make) -> None:
    item_id = upload(ana, make_video("largo.mp4", seconds=1))
    assert only_item(ana)["position_seconds"] == 0
    for seconds in (12.5, 30):
        saved = ana.put(f"/api/media/{item_id}/position", json={"seconds": seconds})
        assert saved.status_code == 204
        assert only_item(ana)["position_seconds"] == seconds
    assert ana.put(f"/api/media/{item_id}/position", json={"seconds": -1}).status_code == 422
    assert ana.delete(f"/api/media/{item_id}").status_code == 204


def test_progress_is_visible_and_keeps_the_job_alive(
    ana: TestClient, make_video: Make, db: Session, settings: Settings
) -> None:
    upload(ana, make_video("avance.mp4", seconds=1))
    claimed = claim_job(db, settings)
    assert claimed is not None
    before = db.scalars(select(Job.heartbeat_at)).one()
    Reporter(session_factory(), claimed[0], claimed[2])(0.42)
    db.rollback()
    assert only_item(ana)["progress"] == 42
    after = db.scalars(select(Job.heartbeat_at)).one()
    assert before and after and after > before


@pytest.mark.parametrize("change", ["borrado", "retomado"])
def test_conversion_stops_if_it_is_no_longer_needed(
    ana: TestClient, make_video: Make, db: Session, settings: Settings, tmp_path: Path, change: str
) -> None:
    source = make_video("cancelar.mp4", seconds=1)
    upload(ana, source)
    claimed = claim_job(db, settings)
    assert claimed is not None
    db.execute(delete(MediaItem) if change == "borrado" else update(Job).values(attempts=2))
    db.commit()
    # Con -re FFmpeg tardaría una hora si no se cortara.
    command = ["ffmpeg", "-v", "error", "-re", "-f", "lavfi", "-i", "sine=duration=3600"]
    with pytest.raises(CancelledError):
        _run_with_progress(
            [*command, "-f", "null", "-"],
            3600,
            Reporter(session_factory(), claimed[0], claimed[2]),
            settings,
        )


def test_broken_video_is_reported(
    ana: TestClient, convert: Convert, make_video: Make, tmp_path: Path, db: Session
) -> None:
    path = tmp_path / "roto.mp4"
    path.write_bytes(make_video("sano.mp4", seconds=1).read_bytes()[:2000])
    upload(ana, path)
    convert()
    assert only_item(ana)["status"] == "failed"
    assert db.scalars(select(Job.status)).one() == JobStatus.FAILED
