"""Catálogo inicial con contenido libre de Wikimedia Commons.

`catalogo.json` dice qué traer. La licencia y el autor no están ahí: se leen de Commons en el
momento, y lo que no tenga una licencia que se pueda publicar no se importa.
"""

from __future__ import annotations

import html
import json
import re
import secrets
import shutil
import tempfile
import urllib.request
import uuid
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from urllib.parse import urlencode, urlsplit

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.accounts import create_user
from app.channels import PUBLISHABLE
from app.config import Settings
from app.library import MB, total_bytes
from app.models import Job, License, MediaItem, MediaKind, MediaStatus, Role, User, Visibility
from app.storage import Storage

API = "https://commons.wikimedia.org/w/api.php"
HOSTS = {"commons.wikimedia.org", "upload.wikimedia.org"}
HANDLE = "catalogo_libre"
# Wikimedia pide que cada programa diga qué es.
USER_AGENT = "catalogo-libre/1.0 (importador para una app de video y musica)"


class CatalogError(Exception):
    pass


@dataclass(frozen=True)
class Found:
    url: str
    page: str
    size: int
    content_type: str
    license: License
    author: str


def _open(url: str) -> Any:
    parts = urlsplit(url)
    if parts.scheme != "https" or parts.hostname not in HOSTS:
        raise CatalogError("La dirección no es de Wikimedia.")
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})  # noqa: S310
    return urllib.request.urlopen(request, timeout=60)  # noqa: S310


def ask_commons(file: str) -> dict[str, Any]:
    query = {
        "action": "query",
        "titles": f"File:{file}",
        "prop": "imageinfo",
        "iiprop": "url|size|mime|extmetadata",
        "format": "json",
        "formatversion": "2",
    }
    with _open(f"{API}?{urlencode(query)}") as response:
        return dict(json.load(response))


def download(url: str, target: Path) -> None:
    with _open(url) as response, target.open("wb") as file:
        shutil.copyfileobj(response, file)


def read_license(code: str) -> License | None:
    """Los códigos de Commons son como "cc-by-3.0", "cc-by-sa-4.0" o "cc0"."""
    if code in ("cc0", "cc-zero"):
        return License.CC0
    if re.fullmatch(r"cc-by-\d\.\d(-[a-z]{2})?", code):
        return License.CC_BY
    if re.fullmatch(r"cc-by-sa-\d\.\d(-[a-z]{2})?", code):
        return License.CC_BY_SA
    return None


def read_answer(answer: dict[str, Any]) -> Found:
    pages = answer.get("query", {}).get("pages", [])
    info = (pages[0].get("imageinfo") if pages else None) or []
    if not info:
        raise CatalogError("no está en Commons")
    data = info[0]
    metadata = {key: str(value.get("value", "")) for key, value in data["extmetadata"].items()}
    license = read_license(metadata.get("License", "").lower())
    if license is None:
        name = metadata.get("LicenseShortName") or "desconocida"
        raise CatalogError(f"la licencia es {name}, y no la publicamos")
    author = html.unescape(re.sub(r"<[^>]+>", "", metadata.get("Artist", "")))
    author = " ".join(author.split())[:200]
    if not author:
        raise CatalogError("no dice quién es el autor")
    return Found(
        url=data["url"],
        page=data["descriptionurl"],
        size=int(data["size"]),
        content_type=data["mime"],
        license=license,
        author=author,
    )


def _channel(db: Session) -> User:
    channel = db.scalar(select(User).where(User.handle == HANDLE))
    if channel is None:
        # Nadie entra con esta cuenta: la contraseña es al azar y no se guarda en ningún lado.
        channel = create_user(
            db,
            email="catalogo@localhost",
            name="Catálogo libre",
            password=secrets.token_urlsafe(32),
            role=Role.USER,
        )
        channel.handle = HANDLE
        channel.bio = "Música y videos de licencia libre. Cada uno dice quién lo hizo."
        db.commit()
    return channel


def import_catalog(
    db: Session,
    storage: Storage,
    settings: Settings,
    entries: list[dict[str, str]],
    ask: Callable[[str], dict[str, Any]] = ask_commons,
    fetch: Callable[[str, Path], None] = download,
) -> Iterator[str]:
    """Trae lo que falta y lo deja en la cola de conversión. Va contando qué hizo."""
    channel = _channel(db)
    for entry in entries:
        title = entry["title"]
        try:
            added = _import_one(db, storage, settings, channel, entry, ask, fetch)
            yield f"{title}: {'agregado' if added else 'ya estaba'}"
        except CatalogError as error:
            yield f"{title}: no se agregó, {error}"
        except OSError as error:
            yield f"{title}: no se pudo bajar ({error})"


def _import_one(
    db: Session,
    storage: Storage,
    settings: Settings,
    channel: User,
    entry: dict[str, str],
    ask: Callable[[str], dict[str, Any]],
    fetch: Callable[[str, Path], None],
) -> bool:
    found = read_answer(ask(entry["file"]))
    exists = select(MediaItem.id).where(
        MediaItem.owner_id == channel.id, MediaItem.license_source_url == found.page
    )
    if db.scalar(exists):
        return False
    if found.size > settings.max_video_mb * MB:
        raise CatalogError(f"pesa {found.size // MB} MB")
    if settings.total_storage_mb and total_bytes(db) + found.size > settings.total_storage_mb * MB:
        raise CatalogError("no queda espacio en el servidor")

    item_id = uuid.uuid4()
    key = f"{item_id}/original"
    with tempfile.TemporaryDirectory(prefix="catalogo-") as folder:
        path = Path(folder) / "original"
        fetch(found.url, path)
        if path.stat().st_size != found.size:
            raise CatalogError("llegó incompleto")
        storage.save(key, path, found.content_type)
    is_video = found.content_type.startswith("video/")
    db.add(
        MediaItem(
            id=item_id,
            owner_id=channel.id,
            kind=MediaKind.VIDEO if is_video else MediaKind.AUDIO,
            status=MediaStatus.PROCESSING,
            visibility=Visibility.PUBLIC,
            published_at=datetime.now(UTC),
            title=entry["title"],
            artist=found.author,
            license=found.license,
            license_author=found.author,
            license_source_url=found.page[:500],
            allows_commercial_use=PUBLISHABLE[found.license],
            source_name=entry["file"][:255],
            source_type=found.content_type[:100],
            source_key=key,
            source_bytes=found.size,
        )
    )
    db.flush()
    db.add(Job(item_id=item_id))
    db.commit()
    return True
