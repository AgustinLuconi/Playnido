from __future__ import annotations

import uuid
from collections.abc import Callable
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.channels import PAGE_SIZE
from app.config import Settings, get_settings
from app.main import app
from app.models import License, MediaItem, MediaKind, MediaStatus, User, Visibility
from app.storage import LocalStorage

from .conftest import PASSWORD

SignUp = Callable[[str], TestClient]
OWN = {"visibility": "public", "license": "own", "has_rights": True}


def add_item(db: Session, email: str, title: str = "Zamba nueva", **values: object) -> str:
    """Un tema ya convertido, sin pasar por FFmpeg."""
    owner = db.scalar(select(User).where(User.email == email))
    assert owner
    item = MediaItem(
        owner_id=owner.id,
        kind=MediaKind.AUDIO,
        status=MediaStatus.READY,
        title=title,
        source_name="a.mp3",
        source_type="audio/mpeg",
        source_bytes=10,
        **values,
    )
    db.add(item)
    db.commit()
    return str(item.id)


def open_channel(client: TestClient, handle: str, name: str = "Ana") -> None:
    response = client.put("/api/channel", json={"handle": handle, "name": name, "bio": "Hola"})
    assert response.status_code == 204, response.text


@pytest.fixture
def ana(sign_up: SignUp) -> TestClient:
    client = sign_up("ana@test.com")
    open_channel(client, "ana_musica")
    return client


@pytest.fixture
def beto(sign_up: SignUp) -> TestClient:
    return sign_up("beto@test.com")


@pytest.fixture
def published(ana: TestClient, db: Session) -> str:
    item_id = add_item(db, "ana@test.com")
    response = ana.put(f"/api/media/{item_id}/publication", json=OWN)
    assert response.status_code == 204, response.text
    return item_id


@pytest.fixture
def with_settings() -> object:
    def _set(**values: object) -> None:
        changed = get_settings().model_copy(update=values)
        app.dependency_overrides[get_settings] = lambda: changed

    yield _set
    app.dependency_overrides.pop(get_settings, None)


def titles(client: TestClient, path: str) -> list[str]:
    response = client.get(path)
    assert response.status_code == 200, response.text
    return [item["title"] for item in response.json()["items"]]


# --- Canales ---


def test_channel_address_is_unique_and_simple(ana: TestClient, beto: TestClient) -> None:
    taken = beto.put("/api/channel", json={"handle": "Ana_Musica", "name": "Beto"})
    assert taken.status_code == 409
    for bad in ("ab", "con espacio", "../x", "ñandú", "_x_"):
        assert beto.put("/api/channel", json={"handle": bad, "name": "B"}).status_code == 422, bad
    assert beto.put("/api/channel", json={"handle": "admin", "name": "B"}).status_code == 409


def test_follow_and_see_what_is_new(
    ana: TestClient, beto: TestClient, published: str, client: TestClient
) -> None:
    assert titles(beto, "/api/explore?following=true") == []
    for _ in range(2):  # Seguir dos veces no cuenta doble.
        assert beto.put("/api/channels/ana_musica/follow").status_code == 204
    channel = beto.get("/api/channels/ANA_musica").json()
    assert (channel["followers"], channel["following"], channel["mine"]) == (1, True, False)
    assert titles(beto, "/api/explore?following=true") == ["Zamba nueva"]
    assert beto.get("/api/following").json() == [{"handle": "ana_musica", "name": "Ana"}]
    assert beto.delete("/api/channels/ana_musica/follow").status_code == 204
    assert beto.get("/api/channels/ana_musica").json()["followers"] == 0
    assert ana.put("/api/channels/ana_musica/follow").status_code == 409
    assert client.put("/api/channels/ana_musica/follow").status_code == 401


# --- Publicar ---


def test_publishing_needs_channel_license_and_rights(
    beto: TestClient, db: Session, client: TestClient
) -> None:
    item_id = add_item(db, "beto@test.com")
    path = f"/api/media/{item_id}/publication"
    assert "canal" in beto.put(path, json=OWN).json()["detail"]
    open_channel(beto, "beto")
    for missing in (
        {**OWN, "license": None},
        {**OWN, "license": "other"},
        {**OWN, "license": "cc_by"},
        {**OWN, "license": "cc_by", "license_author": "Alguien"},
        {**OWN, "has_rights": False},
    ):
        assert beto.put(path, json=missing).status_code == 409, missing
    script = {
        **OWN,
        "license": "cc_by",
        "license_author": "A",
        "license_source_url": "javascript:x",
    }
    assert beto.put(path, json=script).status_code == 422
    assert titles(client, "/api/explore") == []

    right = {
        **OWN,
        "license": "cc_by",
        "license_author": "A",
        "license_source_url": "https://a.test",
    }
    assert beto.put(path, json=right).status_code == 204
    item = client.get(f"/api/media/{item_id}").json()
    assert item["license_author"] == "A"
    assert item["allows_commercial_use"] is True


def test_private_is_only_for_the_owner(
    ana: TestClient, beto: TestClient, admin: TestClient, client: TestClient, db: Session
) -> None:
    item_id = add_item(db, "ana@test.com")
    assert ana.get(f"/api/media/{item_id}").status_code == 200
    for other in (beto, admin, client):
        for path in ("", "/play", "/hls/master.m3u8"):
            assert other.get(f"/api/media/{item_id}{path}").status_code == 404
    assert beto.put(f"/api/media/{item_id}/favorite").status_code == 404


def test_link_only_does_not_show_up_in_lists(
    ana: TestClient, beto: TestClient, client: TestClient, published: str
) -> None:
    ana.put(f"/api/media/{published}/publication", json={**OWN, "visibility": "unlisted"})
    assert client.get(f"/api/media/{published}").status_code == 200
    assert titles(client, "/api/explore") == []
    assert titles(client, "/api/channels/ana_musica/media") == []
    ana.put(f"/api/media/{published}/publication", json={"visibility": "private"})
    assert client.get(f"/api/media/{published}").status_code == 404


def test_others_can_play_and_save_but_not_change(
    ana: TestClient, beto: TestClient, client: TestClient, published: str
) -> None:
    item = client.get(f"/api/media/{published}").json()
    assert (item["mine"], item["channel"]["handle"]) == (False, "ana_musica")
    assert beto.put(f"/api/media/{published}/favorite").status_code == 204
    assert beto.post(f"/api/media/{published}/plays").status_code == 204
    library = beto.get("/api/media").json()
    assert library["items"] == []
    assert [saved["id"] for saved in library["saved"]] == [published]
    assert library["saved"][0]["favorite"] is True

    assert beto.patch(f"/api/media/{published}", json={"title": "x"}).status_code == 404
    assert beto.delete(f"/api/media/{published}").status_code == 404
    assert beto.put(f"/api/media/{published}/publication", json=OWN).status_code == 404
    assert client.put(f"/api/media/{published}/favorite").status_code == 401

    # Si deja de estar publicado, desaparece de lo guardado.
    ana.put(f"/api/media/{published}/publication", json={"visibility": "private"})
    assert beto.get("/api/media").json()["saved"] == []


def test_explore_searches_without_accents_and_treats_wildcards_as_text(
    ana: TestClient, client: TestClient, db: Session
) -> None:
    for title in ("Canción del Ñandú", "100% cueca"):
        item_id = add_item(db, "ana@test.com", title)
        ana.put(f"/api/media/{item_id}/publication", json=OWN)
    assert titles(client, "/api/explore?q=nandu CANCION") == ["Canción del Ñandú"]
    assert len(titles(client, "/api/explore?q=ana")) == 2  # También por el canal.
    assert titles(client, "/api/explore?q=100%25") == ["100% cueca"]
    assert titles(client, "/api/explore?q=a_a") == []
    assert titles(client, "/api/explore?kind=video") == []


def test_pages_do_not_repeat_or_skip(ana: TestClient, client: TestClient, db: Session) -> None:
    same_time = datetime.now(UTC)
    for i in range(PAGE_SIZE + 5):
        add_item(
            db,
            "ana@test.com",
            f"Tema {i}",
            visibility=Visibility.PUBLIC,
            license=License.OWN,
            published_at=same_time - timedelta(days=i // 10),
        )
    first = client.get("/api/explore").json()
    second = client.get("/api/explore", params={"before": first["next"]}).json()
    assert second["next"] is None
    ids = [item["id"] for item in first["items"] + second["items"]]
    assert len(ids) == len(set(ids)) == PAGE_SIZE + 5
    assert client.get("/api/explore?before=cualquiera").status_code == 400


# --- Denuncias ---


def test_reports_are_grouped_and_removal_is_explained(
    ana: TestClient, beto: TestClient, admin: TestClient, client: TestClient, published: str
) -> None:
    report = {"reason": "spam", "details": "Es una propaganda"}
    for _ in range(2):
        assert beto.post(f"/api/media/{published}/reports", json=report).status_code == 204
    assert ana.post(f"/api/media/{published}/reports", json=report).status_code == 409
    assert beto.get("/api/admin/queue").status_code == 403
    queue = admin.get("/api/admin/queue").json()
    assert [(r["item"]["id"], r["count"]) for r in queue["reports"]] == [(published, 1)]

    decision = {"action": "remove", "reason": "Es publicidad."}
    path = f"/api/admin/media/{published}/decision"
    assert beto.post(path, json=decision).status_code == 403
    assert admin.post(path, json=decision).status_code == 204
    assert admin.get("/api/admin/queue").json()["reports"] == []
    assert client.get(f"/api/media/{published}").status_code == 404
    mine = ana.get("/api/media").json()["items"][0]
    assert (mine["status"], mine["removal_reason"]) == ("removed", "Es publicidad.")
    assert ana.put(f"/api/media/{published}/publication", json=OWN).status_code == 409


def test_dismissed_report_keeps_the_item(
    beto: TestClient, admin: TestClient, client: TestClient, published: str
) -> None:
    beto.post(f"/api/media/{published}/reports", json={"reason": "other"})
    admin.post(f"/api/admin/media/{published}/decision", json={"action": "keep"})
    assert client.get(f"/api/media/{published}").status_code == 200
    # Puede volver a denunciar si pasa algo nuevo.
    beto.post(f"/api/media/{published}/reports", json={"reason": "hate"})
    assert len(admin.get("/api/admin/queue").json()["reports"]) == 1


# --- Reclamos de derechos ---


def claim_body(item_id: str) -> dict[str, object]:
    return {
        "item_id": item_id,
        "name": "Editorial Cuyo",
        "email": "legales@test.com",
        "work": "La canción es de nuestro catálogo desde 1998.",
        "work_url": "https://editorial.test/zamba",
        "declares": True,
    }


def test_claim_answer_and_restore(
    ana: TestClient, beto: TestClient, admin: TestClient, client: TestClient, published: str
) -> None:
    assert client.post("/api/claims", json={**claim_body(published), "declares": False}).is_error
    assert client.post("/api/claims", json=claim_body(published)).status_code == 204
    claim = admin.get("/api/admin/queue").json()["claims"][0]
    assert claim["claimant_email"] == "legales@test.com"
    decide = f"/api/admin/claims/{claim['id']}/decision"
    assert admin.post(decide, json={"action": "remove"}).status_code == 204
    assert client.get(f"/api/media/{published}").status_code == 404

    notice = ana.get("/api/media").json()["items"][0]["claim"]
    assert (notice["status"], notice["can_answer"]) == ("removed", True)
    assert "claimant_email" not in notice
    answer = {"answer": "La compuse yo, tengo el registro."}
    path = f"/api/claims/{claim['id']}/answer"
    assert beto.post(path, json=answer).status_code == 409
    assert ana.post(path, json=answer).status_code == 204
    assert ana.post(path, json=answer).status_code == 409

    again = admin.get("/api/admin/queue").json()["claims"][0]
    assert (again["status"], again["strikes"]) == ("answered", 1)
    assert admin.post(decide, json={"action": "keep"}).status_code == 204
    assert client.get(f"/api/media/{published}").status_code == 200
    assert ana.get("/api/media").json()["items"][0]["claim"] is None


def test_answering_a_claim_does_not_undo_another_removal(
    ana: TestClient, beto: TestClient, admin: TestClient, client: TestClient, published: str
) -> None:
    client.post("/api/claims", json=claim_body(published))
    beto.post(f"/api/media/{published}/reports", json={"reason": "hate"})
    claim_id = admin.get("/api/admin/queue").json()["claims"][0]["id"]
    admin.post(f"/api/admin/media/{published}/decision", json={"action": "remove"})
    admin.post(f"/api/admin/claims/{claim_id}/decision", json={"action": "remove"})
    ana.post(f"/api/claims/{claim_id}/answer", json={"answer": "Es mía desde siempre."})
    admin.post(f"/api/admin/claims/{claim_id}/decision", json={"action": "keep"})
    assert client.get(f"/api/media/{published}").status_code == 404


def test_repeat_offenders_cannot_publish(
    ana: TestClient, admin: TestClient, client: TestClient, db: Session, settings: Settings
) -> None:
    for i in range(settings.max_strikes):
        item_id = add_item(db, "ana@test.com", f"Copiado {i}")
        assert ana.put(f"/api/media/{item_id}/publication", json=OWN).status_code == 204
        client.post("/api/claims", json=claim_body(item_id))
        claim_id = admin.get("/api/admin/queue").json()["claims"][0]["id"]
        admin.post(f"/api/admin/claims/{claim_id}/decision", json={"action": "remove"})
        # Borrarlo no borra la falta.
        assert ana.delete(f"/api/media/{item_id}").status_code == 204
    item_id = add_item(db, "ana@test.com", "Otro")
    assert "reclamos" in ana.put(f"/api/media/{item_id}/publication", json=OWN).json()["detail"]


def test_claims_have_a_limit(client: TestClient, published: str, settings: Settings) -> None:
    for _ in range(settings.max_claims_per_hour):
        assert client.post("/api/claims", json=claim_body(published)).status_code == 204
    assert client.post("/api/claims", json=claim_body(published)).status_code == 429


# --- Cuentas y límites ---


def test_registration_opens_with_a_setting(
    client: TestClient, with_settings: Callable[..., None]
) -> None:
    body = {"name": "Caro", "email": "caro@test.com", "password": PASSWORD, "accepts_terms": True}
    assert client.get("/api/config").json()["open_registration"] is False
    assert client.post("/api/auth/register", json=body).status_code == 403
    with_settings(open_registration=True)
    assert client.get("/api/config").json()["open_registration"] is True
    refused = client.post("/api/auth/register", json={**body, "accepts_terms": False})
    assert refused.status_code == 422
    assert client.post("/api/auth/register", json=body).status_code == 201


def test_registrations_have_a_limit(client: TestClient, with_settings: Callable[..., None]) -> None:
    with_settings(open_registration=True, max_registrations_per_hour=2)
    codes = [
        client.post(
            "/api/auth/register",
            json={
                "name": "X",
                "email": f"x{i}@test.com",
                "password": PASSWORD,
                "accepts_terms": True,
            },
        ).status_code
        for i in range(3)
    ]
    assert codes == [201, 201, 429]


def test_blocking_an_account_hides_everything(
    ana: TestClient, admin: TestClient, client: TestClient, published: str, db: Session
) -> None:
    accounts = {a["email"]: a for a in admin.get("/api/admin/accounts").json()}
    path = f"/api/admin/accounts/{accounts['ana@test.com']['id']}"
    assert ana.patch(path, json={"is_active": False}).status_code == 403
    assert admin.patch(path, json={"is_active": False}).status_code == 204
    assert ana.get("/api/auth/me").status_code == 401
    assert client.get(f"/api/media/{published}").status_code == 404
    assert client.get("/api/channels/ana_musica").status_code == 404
    assert titles(client, "/api/explore") == []
    own = f"/api/admin/accounts/{accounts['admin@test.com']['id']}"
    assert admin.patch(own, json={"is_active": False}).status_code == 409


def test_space_and_daily_limits(
    ana: TestClient,
    admin: TestClient,
    db: Session,
    storage: LocalStorage,
    with_settings: Callable[..., None],
) -> None:
    upload = {"filename": "a.mp3", "size": 600 * 1024}
    with_settings(max_uploads_per_day=1)
    assert ana.post("/api/media", json=upload).status_code == 201
    assert "hoy" in ana.post("/api/media", json=upload).json()["detail"]
    with_settings(total_storage_mb=1)
    assert "servidor" in ana.post("/api/media", json=upload).json()["detail"]

    user_id = db.scalar(select(User.id).where(User.email == "ana@test.com"))
    with_settings()
    admin.patch(f"/api/admin/accounts/{user_id}", json={"quota_mb": 1})
    assert "espacio" in ana.post("/api/media", json=upload).json()["detail"]
    assert ana.get("/api/media").json()["quota_bytes"] == 1024 * 1024


def test_nothing_is_public_without_a_license_even_in_the_database(
    ana: TestClient, db: Session
) -> None:
    item_id = uuid.UUID(add_item(db, "ana@test.com"))
    with pytest.raises(Exception, match="ck_media_public"):
        db.execute(
            update(MediaItem).where(MediaItem.id == item_id).values(visibility=Visibility.PUBLIC)
        )
    db.rollback()
