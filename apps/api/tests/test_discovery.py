from __future__ import annotations

from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models import License, MediaKind, Visibility
from app.recommend import PER_CHANNEL

from .test_library import upload
from .test_publishing import add_item, open_channel

SignUp = Callable[[str], TestClient]


def add_public(db: Session, email: str, title: str, *, days: int = 60, **values: object) -> str:
    return add_item(
        db,
        email,
        title,
        visibility=Visibility.PUBLIC,
        license=License.OWN,
        published_at=datetime.now(UTC) - timedelta(days=days),
        **values,
    )


@pytest.fixture
def people(sign_up: SignUp) -> dict[str, TestClient]:
    clients = {name: sign_up(f"{name}@test.com") for name in ("ana", "beto", "carla", "dino")}
    open_channel(clients["ana"], "ana_musica")
    open_channel(clients["beto"], "beto_musica", "Beto")
    return clients


def for_you(client: TestClient) -> list[str]:
    response = client.get("/api/recommendations")
    assert response.status_code == 200, response.text
    return [item["title"] for item in response.json()]


def related(client: TestClient, item_id: str) -> list[str]:
    response = client.get(f"/api/media/{item_id}/related")
    assert response.status_code == 200, response.text
    return [item["title"] for item in response.json()]


def listen(client: TestClient, *items: str) -> None:
    for item_id in items:
        assert client.post(f"/api/media/{item_id}/plays").status_code == 204


def test_without_taste_it_shows_what_is_popular(
    people: dict[str, TestClient], client: TestClient, db: Session
) -> None:
    add_public(db, "ana@test.com", "Callada")
    heard = add_public(db, "ana@test.com", "Escuchada")
    add_item(db, "ana@test.com", "Privada")
    listen(people["beto"], heard)
    listen(people["carla"], heard)
    assert for_you(client) == ["Escuchada", "Callada"]
    assert for_you(people["dino"]) == ["Escuchada", "Callada"]


def test_same_artist_wins_and_nothing_heard_or_own_comes_back(
    people: dict[str, TestClient], db: Session
) -> None:
    heard = add_public(db, "ana@test.com", "Zamba", artist="Dúo Ñandú")
    add_public(db, "beto@test.com", "Nueva", days=0, artist="Otro")
    add_public(db, "beto@test.com", "Cueca", artist="DUO ÑANDU")
    listen(people["carla"], heard)
    assert for_you(people["carla"]) == ["Cueca", "Nueva"]
    # Beto no se recomienda a sí mismo.
    assert for_you(people["beto"]) == ["Zamba"]


def test_people_with_the_same_taste_help(people: dict[str, TestClient], db: Session) -> None:
    shared = add_public(db, "ana@test.com", "En común")
    add_public(db, "beto@test.com", "Nadie la escuchó", days=20)
    found = add_public(db, "beto@test.com", "También les gusta")
    listen(people["dino"], shared, found)
    listen(people["carla"], shared)
    assert for_you(people["carla"])[0] == "También les gusta"


def test_following_a_channel_counts(people: dict[str, TestClient], db: Session) -> None:
    add_public(db, "ana@test.com", "De Ana", days=1)
    add_public(db, "beto@test.com", "De Beto")
    assert for_you(people["carla"]) == ["De Ana", "De Beto"]
    people["carla"].put("/api/channels/beto_musica/follow")
    assert for_you(people["carla"]) == ["De Beto", "De Ana"]


def test_one_channel_does_not_take_everything(people: dict[str, TestClient], db: Session) -> None:
    for number in range(PER_CHANNEL + 2):
        add_public(db, "ana@test.com", f"Ana {number}", days=0)
    add_public(db, "beto@test.com", "De Beto")
    assert for_you(people["carla"])[PER_CHANNEL] == "De Beto"


def test_related_continues_with_what_is_similar(
    people: dict[str, TestClient], client: TestClient, db: Session
) -> None:
    first = add_public(db, "ana@test.com", "Primera", artist="Los de Uco", album="Uno")
    add_public(db, "ana@test.com", "Otra cosa", artist="Alguien")
    add_public(db, "beto@test.com", "Mismo artista", artist="los de uco")
    add_public(db, "ana@test.com", "Mismo disco", artist="Los de Uco", album="uno")
    add_public(db, "ana@test.com", "Un video", artist="Los de Uco", kind=MediaKind.VIDEO)
    add_item(db, "ana@test.com", "Privada de Ana", artist="Los de Uco")
    expected = ["Mismo disco", "Mismo artista", "Otra cosa"]
    assert related(client, first) == expected
    assert related(people["carla"], first) == expected
    # A Ana también le sirve lo suyo que no publicó.
    assert "Privada de Ana" in related(people["ana"], first)


def test_related_needs_access(people: dict[str, TestClient], db: Session) -> None:
    private = add_item(db, "ana@test.com", "Privada")
    assert people["beto"].get(f"/api/media/{private}/related").status_code == 404
    assert people["beto"].get(f"/api/media/{private}/lyrics").status_code == 404


def test_lyrics_are_written_by_the_owner_and_read_by_whoever_can_listen(
    people: dict[str, TestClient], client: TestClient, db: Session
) -> None:
    item_id = add_public(db, "ana@test.com", "Con letra")
    path = f"/api/media/{item_id}/lyrics"
    assert client.get(path).status_code == 404
    assert people["beto"].put(path, json={"text": "x"}).status_code == 404
    text = "[00:01.00]Uno\r\n[00:02.00]Dos"
    assert people["ana"].put(path, json={"text": text}).status_code == 204
    assert client.get(path).json() == {"text": "[00:01.00]Uno\n[00:02.00]Dos"}
    assert client.get(f"/api/media/{item_id}").json()["has_lyrics"] is True
    assert people["ana"].put(path, json={"text": "a" * 20_001}).status_code == 422
    assert people["ana"].put(path, json={"text": "  "}).status_code == 204
    assert client.get(f"/api/media/{item_id}").json()["has_lyrics"] is False


@pytest.mark.parametrize("name", ["letra.mp3", "letra.flac"])
def test_lyrics_inside_the_file_are_kept(
    name: str,
    sign_up: SignUp,
    convert: Callable[[], bool],
    make_audio: Callable[..., Path],
) -> None:
    client = sign_up("ana@test.com")
    upload(client, make_audio(name, title="Tema", lyrics="Primera línea\nSegunda"))
    assert convert() is True
    item = client.get("/api/media").json()["items"][0]
    assert item["has_lyrics"] is True
    text = client.get(f"/api/media/{item['id']}/lyrics").json()["text"]
    assert text == "Primera línea\nSegunda"
