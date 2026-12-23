from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app import cli

from .conftest import PASSWORD


def create_admin(monkeypatch: pytest.MonkeyPatch, email: str) -> int:
    monkeypatch.setenv("APP_ADMIN_PASSWORD", PASSWORD)
    monkeypatch.setattr("sys.argv", ["media", "crear-admin", "--email", email, "--nombre", "Yo"])
    return cli.main()


def test_the_created_admin_can_log_in(
    client: TestClient, db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert create_admin(monkeypatch, "Yo@Ejemplo.com") == 0
    login = client.post("/api/auth/login", json={"email": "yo@ejemplo.com", "password": PASSWORD})
    assert login.json()["role"] == "admin"


@pytest.mark.parametrize("email", ["sin-arroba", "yo@algo.test"])
def test_an_email_that_could_not_log_in_is_rejected(
    db: Session, monkeypatch: pytest.MonkeyPatch, email: str
) -> None:
    with pytest.raises(SystemExit):
        create_admin(monkeypatch, email)
