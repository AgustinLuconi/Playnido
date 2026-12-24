"""Contra un servicio S3 de verdad (SeaweedFS). Se saltea si no está APP_TEST_S3_URL."""

from __future__ import annotations

import os
from pathlib import Path

import boto3
import httpx
import pytest

from app.bucket import prepare
from app.config import Settings
from app.storage import S3Storage

URL = os.environ.get("APP_TEST_S3_URL", "")
pytestmark = pytest.mark.skipif(not URL, reason="Falta APP_TEST_S3_URL")


@pytest.fixture
def s3() -> S3Storage:
    settings = Settings(
        storage="s3",
        s3_endpoint_url=URL,
        s3_region="us-east-1",
        s3_bucket="pruebas",
        s3_access_key_id="claves-de-prueba",
        s3_secret_access_key="claves-de-prueba",  # type: ignore[arg-type]
    )
    client = boto3.client(
        "s3",
        endpoint_url=URL,
        region_name="us-east-1",
        aws_access_key_id="claves-de-prueba",
        aws_secret_access_key="claves-de-prueba",
    )
    if "pruebas" not in [b["Name"] for b in client.list_buckets()["Buckets"]]:
        client.create_bucket(Bucket="pruebas")
    return S3Storage(settings)


def test_upload_play_and_delete(s3: S3Storage, tmp_path: Path) -> None:
    target = s3.upload_target("x/original", "audio/mpeg", 5)
    # Más grande que lo declarado: el servicio lo rechaza por la firma.
    assert httpx.put(target.url, content=b"123456", headers=target.headers).status_code == 403
    assert httpx.put(target.url, content=b"12345", headers=target.headers).status_code == 200
    assert s3.size("x/original") == 5

    s3.download("x/original", tmp_path / "bajado")
    assert (tmp_path / "bajado").read_bytes() == b"12345"
    s3.save("x/audio.mp3", tmp_path / "bajado", "audio/mpeg")

    url = s3.play_url("x/audio.mp3", "audio/mpeg")
    part = httpx.get(url, headers={"range": "bytes=1-2"})
    assert (part.status_code, part.content) == (206, b"23")
    assert part.headers["content-type"] == "audio/mpeg"

    s3.delete("x/original", "x/audio.mp3")
    assert s3.size("x/original") is None


def test_prepare_leaves_the_bucket_ready_for_the_web() -> None:
    settings = Settings(
        web_url="https://playnido.test",
        storage="s3",
        s3_endpoint_url=URL,
        s3_region="us-east-1",
        s3_bucket="recien-creado",
        s3_access_key_id="claves-de-prueba",
        s3_secret_access_key="claves-de-prueba",  # type: ignore[arg-type]
    )
    for _ in range(2):  # Repetirlo no rompe nada.
        said: list[str] = []
        assert prepare(settings, said.append) is True, said
    wrong = settings.model_copy(update={"s3_access_key_id": "otra"})
    assert prepare(wrong, said.append) is False
    assert said[-1].startswith("✗")
