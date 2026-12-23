from __future__ import annotations

import hashlib
import secrets

from pwdlib import PasswordHash

_hasher = PasswordHash.recommended()
# Se verifica contra este hash cuando el email no existe, para que tarde lo mismo.
_DUMMY_HASH = _hasher.hash("no-hay-nadie-con-este-email")


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password: str, password_hash: str | None) -> bool:
    valid = _hasher.verify(password, password_hash or _DUMMY_HASH)
    return valid and password_hash is not None


def new_token() -> str:
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()
