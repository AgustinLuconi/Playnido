"""Dónde viven los archivos. El navegador sube y reproduce con enlaces firmados que vencen."""

from __future__ import annotations

import hashlib
import hmac
import shutil
import time
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path
from typing import Any, Protocol
from urllib.parse import quote, urlencode

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError

from app.config import Settings, get_settings


@dataclass(frozen=True)
class UploadTarget:
    url: str
    headers: dict[str, str] = field(default_factory=dict)


class Storage(Protocol):
    def upload_target(self, key: str, content_type: str, size: int) -> UploadTarget: ...
    def play_url(self, key: str, content_type: str) -> str: ...
    def size(self, key: str) -> int | None: ...
    def download(self, key: str, target: Path) -> None: ...
    def save(self, key: str, source: Path, content_type: str) -> None: ...
    def delete(self, *keys: str) -> None: ...


class LocalStorage:
    """Carpeta en disco para desarrollo. La API sirve los archivos en /api/files."""

    def __init__(self, settings: Settings) -> None:
        self.root = Path(settings.storage_dir).resolve()
        self._secret = settings.secret_key.get_secret_value().encode()
        self._upload_seconds = settings.upload_url_minutes * 60
        self._play_seconds = settings.play_url_minutes * 60

    def path(self, key: str) -> Path:
        path = (self.root / key).resolve()
        if not path.is_relative_to(self.root) or path == self.root:
            raise ValueError("Clave de archivo inválida")
        return path

    def _sign(self, *parts: str) -> str:
        return hmac.new(self._secret, "\n".join(parts).encode(), hashlib.sha256).hexdigest()

    def _url(self, method: str, key: str, detail: str, seconds: int) -> str:
        expires = str(int(time.time()) + seconds)
        signature = self._sign(method, key, detail, expires)
        query = urlencode({"d": detail, "e": expires, "s": signature})
        return f"/api/files/{quote(key)}?{query}"

    def check(self, method: str, key: str, detail: str, expires: int, signature: str) -> bool:
        expected = self._sign(method, key, detail, str(expires))
        return hmac.compare_digest(expected, signature) and expires >= time.time()

    def upload_target(self, key: str, content_type: str, size: int) -> UploadTarget:
        return UploadTarget(
            self._url("PUT", key, str(size), self._upload_seconds), {"Content-Type": content_type}
        )

    def play_url(self, key: str, content_type: str) -> str:
        return self._url("GET", key, content_type, self._play_seconds)

    def size(self, key: str) -> int | None:
        path = self.path(key)
        return path.stat().st_size if path.is_file() else None

    def download(self, key: str, target: Path) -> None:
        shutil.copyfile(self.path(key), target)

    def save(self, key: str, source: Path, content_type: str) -> None:
        path = self.path(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, path)

    def delete(self, *keys: str) -> None:
        for key in keys:
            path = self.path(key)
            path.unlink(missing_ok=True)
            if path.parent != self.root and path.parent.is_dir() and not any(path.parent.iterdir()):
                path.parent.rmdir()


def s3_client(settings: Settings) -> Any:
    return boto3.client(
        "s3",
        endpoint_url=settings.s3_endpoint_url,
        region_name=settings.s3_region,
        aws_access_key_id=settings.s3_access_key_id,
        aws_secret_access_key=settings.s3_secret_access_key.get_secret_value(),
        config=Config(
            signature_version="s3v4",
            s3={"addressing_style": "path"},
            # R2 no acepta las sumas de control que boto3 agrega solo.
            request_checksum_calculation="when_required",
            response_checksum_validation="when_required",
        ),
    )


class S3Storage:
    """Cloudflare R2 o cualquier servicio compatible con S3."""

    def __init__(self, settings: Settings) -> None:
        self._bucket = settings.s3_bucket
        self._upload_seconds = settings.upload_url_minutes * 60
        self._play_seconds = settings.play_url_minutes * 60
        self._client = s3_client(settings)

    def upload_target(self, key: str, content_type: str, size: int) -> UploadTarget:
        # El tamaño va firmado: no se puede subir algo más grande que lo declarado.
        url = self._client.generate_presigned_url(
            "put_object",
            Params={
                "Bucket": self._bucket,
                "Key": key,
                "ContentType": content_type,
                "ContentLength": size,
            },
            ExpiresIn=self._upload_seconds,
        )
        return UploadTarget(url, {"Content-Type": content_type})

    def play_url(self, key: str, content_type: str) -> str:
        url: str = self._client.generate_presigned_url(
            "get_object",
            Params={"Bucket": self._bucket, "Key": key, "ResponseContentType": content_type},
            ExpiresIn=self._play_seconds,
        )
        return url

    def size(self, key: str) -> int | None:
        try:
            return int(self._client.head_object(Bucket=self._bucket, Key=key)["ContentLength"])
        except ClientError as error:
            if error.response.get("Error", {}).get("Code") in ("404", "NoSuchKey", "NotFound"):
                return None
            raise

    def download(self, key: str, target: Path) -> None:
        self._client.download_file(self._bucket, key, str(target))

    def save(self, key: str, source: Path, content_type: str) -> None:
        self._client.upload_file(
            str(source), self._bucket, key, ExtraArgs={"ContentType": content_type}
        )

    def delete(self, *keys: str) -> None:
        for key in keys:
            self._client.delete_object(Bucket=self._bucket, Key=key)


@lru_cache
def get_storage() -> Storage:
    settings = get_settings()
    return S3Storage(settings) if settings.storage == "s3" else LocalStorage(settings)
