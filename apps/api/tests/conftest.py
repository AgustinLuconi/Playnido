from __future__ import annotations

import os
import subprocess
from collections.abc import Callable, Iterator
from pathlib import Path

import pytest

os.environ["APP_ENVIRONMENT"] = "test"
os.environ["APP_STORAGE"] = "local"
os.environ["APP_DATABASE_URL"] = os.environ.get(
    "APP_TEST_DATABASE_URL", "postgresql+psycopg://media:media@localhost:5432/media_test"
)

from alembic.config import Config  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import create_engine, text  # noqa: E402
from sqlalchemy.engine import make_url  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from alembic import command  # noqa: E402
from app.accounts import create_invite, create_user  # noqa: E402
from app.config import Settings, get_settings  # noqa: E402
from app.db import get_engine, session_factory  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Base, Role  # noqa: E402
from app.storage import LocalStorage, get_storage  # noqa: E402
from app.worker import run_once  # noqa: E402

API = Path(__file__).parent.parent
PASSWORD = "una-clave-larga"


@pytest.fixture(scope="session", autouse=True)
def database() -> None:
    url = make_url(get_settings().sqlalchemy_url)
    assert url.database and url.database.endswith("_test"), "Las pruebas borran la base"
    admin = create_engine(url.set(database="postgres"), isolation_level="AUTOCOMMIT")
    with admin.connect() as connection:
        connection.execute(text(f'DROP DATABASE IF EXISTS "{url.database}" WITH (FORCE)'))
        connection.execute(text(f'CREATE DATABASE "{url.database}"'))
    config = Config(str(API / "alembic.ini"))
    config.set_main_option("script_location", str(API / "alembic"))
    command.upgrade(config, "head")


@pytest.fixture
def settings() -> Settings:
    return get_settings()


@pytest.fixture
def storage(tmp_path: Path, settings: Settings) -> LocalStorage:
    return LocalStorage(settings.model_copy(update={"storage_dir": str(tmp_path / "storage")}))


@pytest.fixture
def db() -> Iterator[Session]:
    with session_factory()() as session:
        yield session
    tables = ", ".join(table.name for table in Base.metadata.sorted_tables)
    with get_engine().begin() as connection:
        connection.execute(text(f"TRUNCATE {tables} CASCADE"))


@pytest.fixture
def new_client(db: Session, storage: LocalStorage) -> Iterator[Callable[[], TestClient]]:
    app.dependency_overrides[get_storage] = lambda: storage
    yield lambda: TestClient(app)
    app.dependency_overrides.clear()


@pytest.fixture
def client(new_client: Callable[[], TestClient]) -> TestClient:
    return new_client()


@pytest.fixture
def sign_up(
    db: Session, settings: Settings, new_client: Callable[[], TestClient]
) -> Callable[[str], TestClient]:
    """Registra a alguien con una invitación y devuelve su navegador ya con sesión."""

    def _sign_up(email: str) -> TestClient:
        url, _ = create_invite(db, settings, None)
        client = new_client()
        response = client.post(
            "/api/auth/register",
            json={
                "invite": url.split("invitacion=")[1],
                "name": email.split("@")[0],
                "email": email,
                "password": PASSWORD,
                "accepts_terms": True,
            },
        )
        assert response.status_code == 201, response.text
        return client

    return _sign_up


@pytest.fixture
def admin(db: Session, new_client: Callable[[], TestClient]) -> TestClient:
    create_user(db, email="admin@test.com", name="Admin", password=PASSWORD, role=Role.ADMIN)
    db.commit()
    client = new_client()
    response = client.post(
        "/api/auth/login", json={"email": "admin@test.com", "password": PASSWORD}
    )
    assert response.status_code == 200
    return client


@pytest.fixture
def convert(storage: LocalStorage, settings: Settings) -> Callable[[], bool]:
    return lambda: run_once(session_factory(), storage, settings)


@pytest.fixture(scope="session")
def make_audio(tmp_path_factory: pytest.TempPathFactory) -> Callable[..., Path]:
    """Genera un tono de prueba con FFmpeg."""
    folder = tmp_path_factory.mktemp("audio")

    def _make(name: str, *, seconds: int = 2, cover: bool = False, **tags: str) -> Path:
        path = folder / name
        command = ["ffmpeg", "-v", "error", "-y", "-f", "lavfi"]
        command += ["-i", f"sine=frequency=440:duration={seconds}"]
        if cover:
            command += ["-f", "lavfi", "-i", "color=c=orange:s=900x900:d=1"]
            command += ["-map", "0:a", "-map", "1:v", "-frames:v", "1", "-c:v", "mjpeg"]
            command += ["-disposition:v", "attached_pic"]
        for key, value in tags.items():
            command += ["-metadata", f"{key}={value}"]
        subprocess.run([*command, str(path)], check=True)
        return path

    return _make


@pytest.fixture(scope="session")
def make_video(tmp_path_factory: pytest.TempPathFactory) -> Callable[..., Path]:
    """Genera un video de prueba con FFmpeg."""
    folder = tmp_path_factory.mktemp("video")

    def _make(name: str, *, size: str = "1280x720", seconds: int = 9, sound: bool = True) -> Path:
        path = folder / name
        command = ["ffmpeg", "-v", "error", "-y", "-f", "lavfi"]
        command += ["-i", f"testsrc2=size={size}:rate=25:duration={seconds}"]
        if sound:
            command += ["-f", "lavfi", "-i", f"sine=frequency=330:duration={seconds}"]
        subprocess.run([*command, str(path)], check=True)
        return path

    return _make


@pytest.fixture(scope="session")
def make_image(tmp_path_factory: pytest.TempPathFactory) -> Callable[..., bytes]:
    folder = tmp_path_factory.mktemp("imagenes")

    def _make(kind: str, *, color: str = "red") -> bytes:
        path = folder / f"{color}.{kind}"
        source = ["-f", "lavfi", "-i", f"color=c={color}:s=900x700:d=1", "-frames:v", "1"]
        subprocess.run(["ffmpeg", "-v", "error", "-y", *source, str(path)], check=True)
        return path.read_bytes()

    return _make
