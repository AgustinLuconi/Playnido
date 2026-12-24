"""Lo que se usa solo al ponerla en internet con servicios gratuitos."""

from __future__ import annotations

import base64
import hashlib
import json
import threading
import time
from collections.abc import Callable, Iterator
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session
from starlette.requests import Request

from app.bucket import SAMPLE, prepare
from app.config import Settings
from app.db import session_factory
from app.deps import client_ip
from app.models import MediaItem, MediaKind, MediaStatus
from app.storage import LocalStorage
from app.web import serve_web
from app.worker import AudioWorker, has_pending, run_until_done

from .test_library import upload


def test_the_api_serves_the_web(tmp_path: Path) -> None:
    (tmp_path / "web/assets").mkdir(parents=True)
    (tmp_path / "web/index.html").write_text("<title>Playnido</title>")
    (tmp_path / "web/assets/app-123.js").write_text("hola()" * 500)
    (tmp_path / "secreto").write_text("no")
    app = FastAPI()
    serve_web(app, str(tmp_path / "web"))
    client = TestClient(app)
    # Cualquier dirección de la web abre la app, y el resto lo resuelve ella.
    for path in ("/", "/ver/123", "/assets/no-existe.js/..", "/..%2Fsecreto", "/%2e%2e/secreto"):
        page = client.get(path)
        assert (page.status_code, "Playnido" in page.text) == (200, True), path
        assert page.headers["cache-control"] == "no-cache"
    script = client.get("/assets/app-123.js")
    assert "immutable" in script.headers["cache-control"]
    assert script.headers["content-encoding"] == "gzip"
    assert client.get("/api/no-existe").status_code == 404
    assert client.head("/").status_code == 200


def test_the_address_comes_from_the_trusted_header(settings: Settings) -> None:
    scope = {
        "type": "http",
        "client": ("10.0.0.1", 1),
        "headers": [(b"cf-connecting-ip", b"200.1.2.3")],
    }
    behind = settings.model_copy(update={"client_ip_header": "cf-connecting-ip"})
    assert client_ip(Request(scope), behind) == "200.1.2.3"
    assert client_ip(Request(scope), settings) == "10.0.0.1"


@pytest.fixture
def one_of_each(
    sign_up: Callable[[str], TestClient],
    make_audio: Callable[..., Path],
    make_video: Callable[..., Path],
) -> None:
    client = sign_up("ana@test.com")
    upload(client, make_video("primero.mp4", seconds=2, size="320x240"))
    upload(client, make_audio("segundo.mp3"))


def statuses(db: Session) -> dict[MediaKind, MediaStatus]:
    db.expire_all()
    return dict(db.execute(select(MediaItem.kind, MediaItem.status)).tuples().all())


def test_music_is_converted_in_the_api_and_video_waits(
    one_of_each: None, db: Session, storage: LocalStorage, settings: Settings
) -> None:
    worker = AudioWorker(session_factory(), storage, settings, retry=0.2)
    worker.start()
    try:
        limit = time.monotonic() + 20
        while statuses(db)[MediaKind.AUDIO] != MediaStatus.READY and time.monotonic() < limit:
            time.sleep(0.1)
        assert statuses(db) == {
            MediaKind.AUDIO: MediaStatus.READY,
            MediaKind.VIDEO: MediaStatus.PROCESSING,
        }
    finally:
        worker.stop()
        worker._thread.join(5)
    assert not worker._thread.is_alive()
    assert has_pending(session_factory(), MediaKind.AUDIO) is False

    # En una compu se convierte lo que quedó, y termina solo.
    run_until_done(session_factory(), storage, settings)
    assert statuses(db)[MediaKind.VIDEO] == MediaStatus.READY


class FakeBucket(BaseHTTPRequestHandler):
    """Un almacenamiento que contesta como Backblaze, para mirar qué se le manda."""

    calls: list[tuple[str, str, dict[str, str], bytes]] = []
    exists = False

    def _answer(self) -> None:
        size = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(size)
        headers = {name.lower(): value for name, value in self.headers.items()}
        self.calls.append((self.command, self.path, headers, body))
        status, content = 200, b""
        if self.command == "HEAD":
            status = 200 if FakeBucket.exists else 404
        elif self.command == "PUT" and self.path == "/musica":
            FakeBucket.exists = True
        elif self.command == "GET":
            status, content = 206, SAMPLE[:6]
        self.send_response(status)
        self.send_header("Access-Control-Allow-Origin", "https://playnido.test")
        self.send_header("Content-Length", str(len(content)))
        self.end_headers()
        self.wfile.write(content)

    do_HEAD = do_GET = do_PUT = do_OPTIONS = do_DELETE = _answer  # noqa: N815

    def log_message(self, *_: object) -> None:
        pass


@pytest.fixture
def fake_bucket() -> Iterator[str]:
    FakeBucket.calls, FakeBucket.exists = [], False
    server = HTTPServer(("127.0.0.1", 0), FakeBucket)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}"
    server.shutdown()


def test_prepare_sends_what_backblaze_understands(fake_bucket: str) -> None:
    settings = Settings(
        web_url="https://playnido.test",
        storage="s3",
        s3_endpoint_url=fake_bucket,
        s3_region="us-east-005",
        s3_bucket="musica",
        s3_access_key_id="a",
        s3_secret_access_key="b",  # type: ignore[arg-type]
    )
    said: list[str] = []
    assert prepare(settings, said.append) is True, said
    assert len(said) == 4
    rules = [call for call in FakeBucket.calls if call[1].endswith(("?cors", "?lifecycle"))]
    assert len(rules) == 2
    for _, _, headers, body in rules:
        assert headers["content-md5"] == base64.b64encode(hashlib.md5(body).digest()).decode()  # noqa: S324
        assert "content-md5" in headers["authorization"]
        assert "checksum" not in json.dumps(headers)
    assert b"<AllowedOrigin>https://playnido.test</AllowedOrigin>" in rules[0][3]
