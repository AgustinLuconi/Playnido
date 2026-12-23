from __future__ import annotations

from collections.abc import Callable
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app import playlists


@pytest.fixture
def ana(sign_up: Callable[[str], TestClient]) -> TestClient:
    return sign_up("ana@test.com")


def add_item(client: TestClient, name: str) -> str:
    """Alcanza con reservar la subida: las listas no miran si el archivo está listo."""
    response = client.post("/api/media", json={"filename": f"{name}.mp3", "size": 10})
    return str(response.json()["id"])


def only_playlist(client: TestClient) -> dict[str, Any]:
    found = client.get("/api/playlists").json()
    assert len(found) == 1
    return dict(found[0])


def new_playlist(client: TestClient, *items: str) -> str:
    playlist_id = client.post("/api/playlists", json={"name": " Asado "}).json()["id"]
    for item in items:
        added = client.post(f"/api/playlists/{playlist_id}/items", json={"item_id": item})
        assert added.status_code == 204
    return str(playlist_id)


def test_add_reorder_and_remove(ana: TestClient) -> None:
    a, b, c = (add_item(ana, name) for name in "abc")
    playlist_id = new_playlist(ana, a, b, c, a)  # El repetido no cambia nada.
    assert only_playlist(ana) == {"id": playlist_id, "name": "Asado", "item_ids": [a, b, c]}

    order = ana.put(f"/api/playlists/{playlist_id}/order", json={"item_ids": [c, a, b]})
    assert order.status_code == 204
    assert only_playlist(ana)["item_ids"] == [c, a, b]

    ana.delete(f"/api/playlists/{playlist_id}/items/{a}")
    ana.post(f"/api/playlists/{playlist_id}/items", json={"item_id": a})
    assert only_playlist(ana)["item_ids"] == [c, b, a]

    # Borrar de la biblioteca también saca de las listas.
    ana.delete(f"/api/media/{b}")
    assert only_playlist(ana)["item_ids"] == [c, a]


def test_an_outdated_order_is_rejected(ana: TestClient) -> None:
    a, b = add_item(ana, "a"), add_item(ana, "b")
    playlist_id = new_playlist(ana, a, b)
    for order in ([a], [a, a], [a, b, a]):
        response = ana.put(f"/api/playlists/{playlist_id}/order", json={"item_ids": order})
        assert response.status_code == 409
    assert only_playlist(ana)["item_ids"] == [a, b]


def test_rename_and_delete(ana: TestClient) -> None:
    item = add_item(ana, "a")
    playlist_id = new_playlist(ana, item)
    assert ana.patch(f"/api/playlists/{playlist_id}", json={"name": "Viaje"}).status_code == 204
    assert only_playlist(ana)["name"] == "Viaje"
    assert ana.patch(f"/api/playlists/{playlist_id}", json={"name": "  "}).status_code == 422
    assert ana.delete(f"/api/playlists/{playlist_id}").status_code == 204
    assert ana.get("/api/playlists").json() == []
    assert ana.delete(f"/api/media/{item}").status_code == 204


def test_playlist_limit(ana: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(playlists, "MAX_PLAYLISTS", 1)
    new_playlist(ana)
    assert ana.post("/api/playlists", json={"name": "Otra"}).status_code == 409


def test_everything_is_private(ana: TestClient, sign_up: Callable[[str], TestClient]) -> None:
    beto = sign_up("beto@test.com")
    mine, theirs = add_item(ana, "mio"), add_item(beto, "suyo")
    playlist_id = new_playlist(ana, mine)
    url = f"/api/playlists/{playlist_id}"
    assert beto.get("/api/playlists").json() == []
    assert beto.patch(url, json={"name": "x"}).status_code == 404
    assert beto.delete(url).status_code == 404
    assert beto.post(f"{url}/items", json={"item_id": theirs}).status_code == 404
    assert beto.delete(f"{url}/items/{mine}").status_code == 404
    assert beto.put(f"{url}/order", json={"item_ids": [mine]}).status_code == 404
    # Tampoco se puede sumar a una lista propia algo privado de otra persona.
    assert ana.post(f"{url}/items", json={"item_id": theirs}).status_code == 404
    for method, path in (("PUT", "favorite"), ("DELETE", "favorite"), ("POST", "plays")):
        assert beto.request(method, f"/api/media/{mine}/{path}").status_code == 404


def test_favorites(ana: TestClient, make_audio: Callable[..., Any]) -> None:
    from .test_library import only_item, upload

    item = upload(ana, make_audio("fav.mp3"))
    assert only_item(ana)["favorite"] is False
    for _ in range(2):
        assert ana.put(f"/api/media/{item}/favorite").status_code == 204
    assert only_item(ana)["favorite"] is True
    ana.delete(f"/api/media/{item}/favorite")
    assert only_item(ana)["favorite"] is False


def test_history_shows_each_item_once_by_its_last_time(ana: TestClient) -> None:
    a, b = add_item(ana, "a"), add_item(ana, "b")
    for item in (a, b, a):
        assert ana.post(f"/api/media/{item}/plays").status_code == 204
    assert [entry["item_id"] for entry in ana.get("/api/history").json()] == [a, b]
    assert ana.delete("/api/history").status_code == 204
    assert ana.get("/api/history").json() == []
