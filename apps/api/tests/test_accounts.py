from __future__ import annotations

from collections.abc import Callable
from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.models import Invite, User, UserSession

from .conftest import PASSWORD


def body(invite: str, **changes: str) -> dict[str, object]:
    return {
        "invite": invite,
        "name": "Ana",
        "email": "ana@test.com",
        "password": PASSWORD,
        "accepts_terms": True,
        **changes,
    }


def test_admin_invites_and_the_invite_works_once(
    admin: TestClient, new_client: Callable[[], TestClient]
) -> None:
    url = admin.post("/api/invites").json()["url"]
    assert url.startswith("http://localhost:5173/registro?invitacion=")
    code = url.split("invitacion=")[1]

    ana = new_client()
    assert ana.post("/api/auth/register", json=body(code)).status_code == 201
    assert ana.get("/api/auth/me").json()["email"] == "ana@test.com"

    again = new_client().post("/api/auth/register", json=body(code, email="otra@test.com"))
    assert again.status_code == 400


def test_register_needs_a_valid_invite(client: TestClient, db: Session) -> None:
    assert client.post("/api/auth/register", json=body("inventada")).status_code == 400
    assert db.scalar(select(User)) is None


def test_expired_invite_is_rejected(
    admin: TestClient, new_client: Callable[[], TestClient], db: Session
) -> None:
    code = admin.post("/api/invites").json()["url"].split("invitacion=")[1]
    db.execute(update(Invite).values(expires_at=datetime.now(UTC) - timedelta(seconds=1)))
    db.commit()
    assert new_client().post("/api/auth/register", json=body(code)).status_code == 400


def test_a_repeated_email_does_not_burn_the_invite(
    admin: TestClient, new_client: Callable[[], TestClient]
) -> None:
    code = admin.post("/api/invites").json()["url"].split("invitacion=")[1]
    repeated = new_client().post("/api/auth/register", json=body(code, email="ADMIN@test.com"))
    assert repeated.status_code == 400
    assert new_client().post("/api/auth/register", json=body(code)).status_code == 201


def test_only_admins_invite(client: TestClient, sign_up: Callable[[str], TestClient]) -> None:
    assert client.post("/api/invites").status_code == 401
    assert sign_up("ana@test.com").post("/api/invites").status_code == 403


def test_cookie_is_http_only_and_token_is_not_stored(admin: TestClient, db: Session) -> None:
    response = admin.post(
        "/api/auth/login", json={"email": "Admin@Test.com ", "password": PASSWORD}
    )
    cookie = response.headers["set-cookie"].lower()
    assert "httponly" in cookie
    assert "samesite=lax" in cookie
    token = admin.cookies["session"]
    assert token not in {s.token_hash for s in db.scalars(select(UserSession))}


def test_logout_ends_the_session_on_the_server(admin: TestClient) -> None:
    token = admin.cookies["session"]
    assert admin.post("/api/auth/logout").status_code == 204
    assert admin.get("/api/auth/me", headers={"cookie": f"session={token}"}).status_code == 401


def test_a_disabled_user_is_out_at_once(admin: TestClient, db: Session) -> None:
    db.execute(update(User).values(is_active=False))
    db.commit()
    assert admin.get("/api/auth/me").status_code == 401


def test_login_blocks_after_five_failures(admin: TestClient) -> None:
    wrong = {"email": "admin@test.com", "password": "otra-clave"}
    for _ in range(5):
        assert admin.post("/api/auth/login", json=wrong).status_code == 401
    right = {"email": "admin@test.com", "password": PASSWORD}
    assert admin.post("/api/auth/login", json=right).status_code == 429


def test_other_sites_cannot_use_the_cookie(admin: TestClient) -> None:
    evil = admin.post("/api/invites", headers={"origin": "https://malo.example"})
    assert evil.status_code == 403
    own = admin.post("/api/invites", headers={"origin": "http://localhost:5173"})
    assert own.status_code == 201


def test_the_app_uses_a_token_instead_of_the_cookie(
    admin: TestClient, new_client: Callable[[], TestClient]
) -> None:
    phone = new_client()
    wrong = phone.post(
        "/api/auth/token", json={"email": "admin@test.com", "password": "otra-clave-larga"}
    )
    assert wrong.status_code == 401

    response = phone.post("/api/auth/token", json={"email": "admin@test.com", "password": PASSWORD})
    assert response.status_code == 200
    assert "set-cookie" not in response.headers
    phone.headers["Authorization"] = f"Bearer {response.json()['token']}"
    assert phone.get("/api/auth/me").json()["email"] == "admin@test.com"

    assert phone.post("/api/auth/logout").status_code == 204
    assert phone.get("/api/auth/me").status_code == 401
    # Salir en el teléfono no cierra la sesión del navegador.
    assert admin.get("/api/auth/me").status_code == 200
