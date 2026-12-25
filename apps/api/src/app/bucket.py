"""Prepara el bucket: lo crea, deja que la web suba y reproduzca, y comprueba que ande."""

from __future__ import annotations

import base64
import hashlib
import urllib.error
import urllib.request
import uuid
from collections.abc import Callable
from typing import Any

from botocore.awsrequest import AWSRequest
from botocore.exceptions import BotoCoreError, ClientError

from app.config import Settings
from app.storage import s3_client

SAMPLE = b"prueba de playnido"


def _with_md5(request: AWSRequest, **_: Any) -> None:
    """Backblaze y otros piden Content-MD5 y no conocen las sumas nuevas que manda boto3."""
    for name in list(request.headers.keys()):
        if name.lower().startswith(("x-amz-checksum-", "x-amz-sdk-checksum")):
            del request.headers[name]
    body = request.data or b""
    raw = body.encode() if isinstance(body, str) else bytes(body)
    digest = hashlib.md5(raw, usedforsecurity=False).digest()
    del request.headers["Content-MD5"]
    request.headers["Content-MD5"] = base64.b64encode(digest).decode()


def _reason(error: Exception) -> str:
    if isinstance(error, ClientError):
        found = error.response.get("Error", {})
        return f"{found.get('Code', '')} {found.get('Message', '')}".strip()
    return str(error)


def prepare(settings: Settings, say: Callable[[str], None] = print) -> bool:
    """Devuelve True si todo quedó funcionando."""
    client = s3_client(settings)
    for operation in ("PutBucketCors", "PutBucketLifecycleConfiguration"):
        client.meta.events.register(f"before-sign.s3.{operation}", _with_md5)
    name = settings.s3_bucket

    def create() -> None:
        try:
            client.head_bucket(Bucket=name)
        except ClientError as error:
            if error.response.get("ResponseMetadata", {}).get("HTTPStatusCode") != 404:
                raise
            client.create_bucket(Bucket=name)

    def allow_web() -> None:
        rule = {
            "AllowedOrigins": [settings.web_url.rstrip("/")],
            "AllowedMethods": ["GET", "HEAD", "PUT"],
            "AllowedHeaders": ["*"],
            "ExposeHeaders": ["Content-Range", "Content-Length", "Accept-Ranges"],
            "MaxAgeSeconds": 3600,
        }
        client.put_bucket_cors(Bucket=name, CORSConfiguration={"CORSRules": [rule]})

    def clean() -> None:
        # Backblaze guarda versiones viejas de lo que se borra, y ocupan lugar.
        rule = {
            "ID": "limpiar",
            "Status": "Enabled",
            "Filter": {"Prefix": ""},
            "NoncurrentVersionExpiration": {"NoncurrentDays": 1},
            "AbortIncompleteMultipartUpload": {"DaysAfterInitiation": 1},
        }
        client.put_bucket_lifecycle_configuration(
            Bucket=name, LifecycleConfiguration={"Rules": [rule]}
        )

    steps = [
        ("El bucket existe", create, True),
        ("La web puede subir y reproducir", allow_web, True),
        ("Lo borrado deja de ocupar lugar", clean, False),
        ("Subir y reproducir desde la web anda", lambda: _try_it(client, settings), True),
    ]
    works = True
    for text, step, required in steps:
        try:
            step()
            say(f"✓ {text}")
        except (ClientError, BotoCoreError, OSError, ValueError) as error:
            say(f"✗ {text}: {_reason(error)}")
            works = works and not required
            if required:
                break
    return works


def _try_it(client: Any, settings: Settings) -> None:
    """Hace lo mismo que el navegador: pregunta si puede, sube y pide una parte."""
    origin = settings.web_url.rstrip("/")
    where = {"Bucket": settings.s3_bucket, "Key": f"prueba-{uuid.uuid4()}"}
    upload = client.generate_presigned_url(
        "put_object", Params={**where, "ContentType": "text/plain", "ContentLength": len(SAMPLE)}
    )
    play = client.generate_presigned_url("get_object", Params=where)

    def ask(method: str, url: str, headers: dict[str, str], data: bytes | None = None) -> bytes:
        request = urllib.request.Request(  # noqa: S310
            url, data, {"Origin": origin, **headers}, method=method
        )
        try:
            with urllib.request.urlopen(request, timeout=30) as response:  # noqa: S310
                allowed = response.headers.get("Access-Control-Allow-Origin")
                if allowed not in ("*", origin):
                    raise ValueError(f"no deja usarlo desde {origin}")
                return bytes(response.read())
        except urllib.error.HTTPError as error:
            raise ValueError(f"contestó {error.code} a {method}") from error

    try:
        preflight = {
            "Access-Control-Request-Method": "PUT",
            "Access-Control-Request-Headers": "content-type",
        }
        ask("OPTIONS", upload, preflight)
        ask("PUT", upload, {"Content-Type": "text/plain"}, SAMPLE)
        if ask("GET", play, {"Range": "bytes=0-5"}) != SAMPLE[:6]:
            raise ValueError("no devuelve partes de un archivo")
    finally:
        client.delete_object(**where)
