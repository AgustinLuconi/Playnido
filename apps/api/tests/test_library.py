from __future__ import annotations

from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import Settings
from app.main import app, get_settings
from app.models import Job, JobStatus, MediaItem, Visibility
from app.storage import LocalStorage

Convert = Callable[[], bool]
MakeAudio = Callable[..., Path]


def upload(client: TestClient, path: Path, name: str | None = None) -> str:
    data = path.read_bytes()
    start = client.post("/api/media", json={"filename": name or path.name, "size": len(data)})
    assert start.status_code == 201, start.text
    target = start.json()
    assert client.put(target["url"], content=data, headers=target["headers"]).status_code == 204
    assert client.post(f"/api/media/{target['id']}/complete").status_code == 202
    return str(target["id"])


def only_item(client: TestClient) -> dict[str, Any]:
    items = client.get("/api/media").json()["items"]
    assert len(items) == 1
    return dict(items[0])


@pytest.fixture
def ana(sign_up: Callable[[str], TestClient]) -> TestClient:
    return sign_up("ana@test.com")


def test_upload_convert_and_play(
    ana: TestClient, convert: Convert, make_audio: MakeAudio, storage: LocalStorage
) -> None:
    song = make_audio("tema.flac", title="Zamba", artist="Los de Uco", album="Vol. 1")
    item_id = upload(ana, song)

    item = only_item(ana)
    assert (item["status"], item["title"]) == ("processing", "tema")
    assert ana.get(f"/api/media/{item_id}/play").status_code == 409

    assert convert() is True
    assert convert() is False

    item = only_item(ana)
    assert item["status"] == "ready"
    assert (item["title"], item["artist"], item["album"]) == ("Zamba", "Los de Uco", "Vol. 1")
    assert item["duration_seconds"] == pytest.approx(2, abs=0.1)
    assert item["visibility"] == "private"

    play = ana.get(f"/api/media/{item_id}/play").json()
    assert play["type"] == "file"
    part = ana.get(play["url"], headers={"range": "bytes=0-99"})
    assert part.status_code == 206
    assert part.headers["content-type"] == "audio/mp4"
    assert len(part.content) == 100
    # El original se borra: queda solo lo que se reproduce.
    assert [p.name for p in (storage.root / item_id).iterdir()] == ["audio.m4a"]


def test_mp3_is_not_compressed_again_and_keeps_its_cover(
    ana: TestClient, convert: Convert, make_audio: MakeAudio
) -> None:
    item_id = upload(ana, make_audio("con-tapa.mp3", cover=True))
    convert()
    url = ana.get(f"/api/media/{item_id}/play").json()["url"]
    assert ana.get(url).headers["content-type"] == "audio/mpeg"
    cover = ana.get(only_item(ana)["cover_url"])
    assert cover.headers["content-type"] == "image/jpeg"
    assert cover.content.startswith(b"\xff\xd8")


@pytest.mark.parametrize("name", ["a.wav", "a.ogg", "a.m4a"])
def test_other_formats(ana: TestClient, convert: Convert, make_audio: MakeAudio, name: str) -> None:
    upload(ana, make_audio(name))
    convert()
    assert only_item(ana)["status"] == "ready"


def test_broken_file_explains_what_happened(
    ana: TestClient, convert: Convert, tmp_path: Path, db: Session
) -> None:
    path = tmp_path / "roto.mp3"
    path.write_bytes(b"esto no es musica" * 50)
    upload(ana, path)
    convert()
    item = only_item(ana)
    assert item["status"] == "failed"
    assert "dañado" in item["error"]
    assert db.scalars(select(Job.status)).one() == JobStatus.FAILED


def test_a_disguised_playlist_cannot_read_other_files(
    ana: TestClient, convert: Convert, make_audio: MakeAudio, tmp_path: Path
) -> None:
    secret = make_audio("secreto.mp3")
    for number, content in enumerate(
        [
            f"#EXTM3U\n#EXT-X-TARGETDURATION:2\n#EXTINF:2,\nfile://{secret}\n#EXT-X-ENDLIST\n",
            f"ffconcat version 1.0\nfile '{secret}'\n",
        ]
    ):
        path = tmp_path / f"lista{number}.mp3"
        path.write_text(content)
        upload(ana, path)
        convert()
    assert {i["status"] for i in ana.get("/api/media").json()["items"]} == {"failed"}


def test_nobody_else_sees_or_touches_a_private_item(
    ana: TestClient,
    sign_up: Callable[[str], TestClient],
    admin: TestClient,
    convert: Convert,
    make_audio: MakeAudio,
) -> None:
    item_id = upload(ana, make_audio("mio.mp3"))
    convert()
    for other in (sign_up("beto@test.com"), admin):
        assert other.get("/api/media").json()["items"] == []
        assert other.get(f"/api/media/{item_id}/play").status_code == 404
        assert other.patch(f"/api/media/{item_id}", json={"title": "x"}).status_code == 404
        assert other.post(f"/api/media/{item_id}/complete").status_code == 404
        assert other.delete(f"/api/media/{item_id}").status_code == 404


def test_links_are_signed(ana: TestClient, convert: Convert, make_audio: MakeAudio) -> None:
    item_id = upload(ana, make_audio("firma.mp3"))
    convert()
    url = ana.get(f"/api/media/{item_id}/play").json()["url"]
    assert ana.get(url.replace("audio.mp3", "original")).status_code == 403
    assert ana.get(url[:-1] + ("0" if url[-1] != "0" else "1")).status_code == 403
    assert ana.put(url, content=b"x").status_code == 403


def test_cannot_upload_more_than_declared(ana: TestClient) -> None:
    target = ana.post("/api/media", json={"filename": "a.mp3", "size": 10}).json()
    assert ana.put(target["url"], content=b"x" * 11).status_code == 413
    assert ana.post(f"/api/media/{target['id']}/complete").status_code == 409


def test_incomplete_upload_is_not_queued(ana: TestClient, convert: Convert) -> None:
    target = ana.post("/api/media", json={"filename": "a.mp3", "size": 10}).json()
    ana.put(target["url"], content=b"x" * 5)
    assert ana.post(f"/api/media/{target['id']}/complete").status_code == 409
    assert convert() is False


def test_completing_twice_makes_one_job(
    ana: TestClient, make_audio: MakeAudio, db: Session
) -> None:
    item_id = upload(ana, make_audio("doble.mp3"))
    assert ana.post(f"/api/media/{item_id}/complete").status_code == 202
    assert len(db.scalars(select(Job)).all()) == 1


def test_format_size_and_quota_limits(ana: TestClient, settings: Settings) -> None:
    small = settings.model_copy(update={"max_audio_mb": 2, "user_quota_mb": 3})
    app.dependency_overrides[get_settings] = lambda: small
    mb = 1024 * 1024
    ask = lambda name, size: ana.post("/api/media", json={"filename": name, "size": size})  # noqa: E731
    assert "formato" in ask("video.exe", 10).json()["detail"]
    assert "2 MB" in ask("a.mp3", 3 * mb).json()["detail"]
    assert ask("a.mp3", 2 * mb).status_code == 201
    assert "espacio" in ask("b.mp3", 2 * mb).json()["detail"]


def test_edit_and_delete(
    ana: TestClient, convert: Convert, make_audio: MakeAudio, storage: LocalStorage
) -> None:
    item_id = upload(ana, make_audio("editar.mp3", title="Del archivo"))
    edited = ana.patch(f"/api/media/{item_id}", json={"title": " A mano ", "artist": ""})
    assert edited.status_code == 204
    assert (only_item(ana)["title"], only_item(ana)["artist"]) == ("A mano", None)
    convert()
    assert only_item(ana)["title"] == "A mano"

    assert ana.delete(f"/api/media/{item_id}").status_code == 204
    data = ana.get("/api/media").json()
    assert data["items"] == []
    assert data["used_bytes"] == 0
    assert not (storage.root / item_id).exists()


def test_change_and_remove_the_cover(
    ana: TestClient,
    sign_up: Callable[[str], TestClient],
    convert: Convert,
    make_audio: MakeAudio,
    make_image: Callable[..., bytes],
    storage: LocalStorage,
) -> None:
    item_id = upload(ana, make_audio("tapa.mp3", cover=True))
    url = f"/api/media/{item_id}/cover"
    folder = storage.root / item_id

    def cover() -> bytes:
        return bytes(ana.get(only_item(ana)["cover_url"]).content)

    # Elegida antes de convertir, le gana a la que trae el archivo.
    assert ana.put(url, content=make_image("png")).status_code == 204
    convert()
    first = cover()
    assert first.startswith(b"\xff\xd8\xff")
    assert len(list(folder.iterdir())) == 2

    before = only_item(ana)["cover_url"].split("?")[0]
    assert ana.put(url, content=make_image("webp", color="blue")).status_code == 204
    assert only_item(ana)["cover_url"].split("?")[0] != before
    assert cover() != first
    assert len(list(folder.iterdir())) == 2

    # Lo que no sirve no toca la que hay.
    kept = cover()
    assert "JPG" in ana.put(url, content=b"<svg/>").json()["detail"]
    assert "dañada" in ana.put(url, content=b"\xff\xd8\xff nada").json()["detail"]
    assert ana.put(url, content=b"").status_code == 400
    assert ana.put(url, content=b"\xff\xd8\xff" + bytes(11 * 1024 * 1024)).status_code == 413
    assert cover() == kept
    assert sign_up("beto@test.com").put(url, content=make_image("png")).status_code == 404

    assert ana.delete(url).status_code == 204
    assert only_item(ana)["cover_url"] is None
    assert len(list(folder.iterdir())) == 1


def test_deleting_before_the_conversion_leaves_nothing(
    ana: TestClient, convert: Convert, make_audio: MakeAudio, storage: LocalStorage
) -> None:
    item_id = upload(ana, make_audio("borrar.mp3"))
    ana.delete(f"/api/media/{item_id}")
    assert convert() is False
    assert not (storage.root / item_id).exists()


def test_the_database_refuses_public_without_license(
    ana: TestClient, make_audio: MakeAudio, db: Session
) -> None:
    upload(ana, make_audio("publico.mp3"))
    item = db.scalars(select(MediaItem)).one()
    item.visibility = Visibility.PUBLIC
    with pytest.raises(IntegrityError):
        db.commit()
    db.rollback()
