from __future__ import annotations

import json
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.catalog import CatalogError, _open, import_catalog, read_answer
from app.cli import CATALOG
from app.config import Settings
from app.models import License
from app.storage import LocalStorage


def answer(size: int = 100, license: str = "cc-by-3.0", **metadata: str) -> dict[str, Any]:
    """Como contesta la API de Commons."""
    values = {
        "License": license,
        "LicenseShortName": license.upper(),
        "Artist": '<a href="//a.test">Ana &amp; Beto</a>',
        **metadata,
    }
    info = {
        "url": "https://upload.wikimedia.org/a.ogg",
        "descriptionurl": "https://commons.wikimedia.org/wiki/File:A.ogg",
        "size": size,
        "mime": "application/ogg",
        "extmetadata": {key: {"value": value} for key, value in values.items()},
    }
    return {"query": {"pages": [{"title": "File:A.ogg", "imageinfo": [info]}]}}


@pytest.mark.parametrize(
    ("code", "license"),
    [("cc0", License.CC0), ("cc-by-4.0", License.CC_BY), ("cc-by-sa-3.0-de", License.CC_BY_SA)],
)
def test_reads_license_and_author_from_commons(code: str, license: License) -> None:
    found = read_answer(answer(license=code))
    assert (found.license, found.author) == (license, "Ana & Beto")


@pytest.mark.parametrize("code", ["cc-by-nc-4.0", "cc-by-nd-3.0", "gfdl", "pd", "", "cc-by"])
def test_anything_else_is_not_imported(code: str) -> None:
    with pytest.raises(CatalogError):
        read_answer(answer(license=code))


def test_needs_an_author_and_an_existing_file() -> None:
    with pytest.raises(CatalogError):
        read_answer(answer(Artist=""))
    with pytest.raises(CatalogError):
        read_answer({"query": {"pages": [{"title": "File:X", "missing": True}]}})


def test_only_downloads_from_wikimedia() -> None:
    for url in ("https://malo.test/a", "http://upload.wikimedia.org/a", "file:///etc/passwd"):
        with pytest.raises(CatalogError):
            _open(url)


def test_imports_once_and_publishes_with_credit(
    db: Session,
    storage: LocalStorage,
    settings: Settings,
    client: TestClient,
    convert: Callable[[], bool],
    make_audio: Callable[..., Path],
) -> None:
    song = make_audio("libre.ogg", title="Título del archivo")
    entries = [{"file": "A.ogg", "title": "Vals libre"}]

    def run() -> list[str]:
        return list(
            import_catalog(
                db,
                storage,
                settings,
                entries,
                ask=lambda file: answer(song.stat().st_size),
                fetch=lambda url, target: target.write_bytes(song.read_bytes()) and None,
            )
        )

    assert run() == ["Vals libre: agregado"]
    assert client.get("/api/explore").json()["items"] == []  # Falta convertirlo.
    assert convert() is True
    assert run() == ["Vals libre: ya estaba"]
    item = client.get("/api/explore").json()["items"][0]
    assert item["title"] == "Vals libre"
    assert item["license_author"] == "Ana & Beto"
    assert item["license_source_url"].startswith("https://commons.wikimedia.org/")
    assert item["channel"]["handle"] == "catalogo_libre"
    assert client.get(f"/api/media/{item['id']}/play").status_code == 200


def test_the_list_is_well_formed() -> None:
    entries = json.loads(CATALOG.read_text())
    assert entries
    assert all(set(entry) == {"file", "title"} for entry in entries)
