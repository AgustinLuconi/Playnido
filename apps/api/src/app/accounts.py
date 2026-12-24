"""Cuentas: invitaciones, registro, sesiones y límite de intentos."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import Settings
from app.models import Invite, LoginFailure, Role, User, UserSession
from app.security import hash_password, hash_token, new_token, verify_password


class AccountError(Exception):
    pass


class TooManyAttemptsError(AccountError):
    pass


def normalize_email(email: str) -> str:
    return email.strip().lower()


def create_user(db: Session, *, email: str, name: str, password: str, role: Role) -> User:
    user = User(
        email=normalize_email(email),
        name=name.strip(),
        password_hash=hash_password(password),
        role=role,
        terms_accepted_at=datetime.now(UTC),
    )
    db.add(user)
    try:
        db.flush()
    except IntegrityError as error:
        db.rollback()
        raise AccountError("Ya hay una cuenta con ese email.") from error
    return user


def create_invite(
    db: Session, settings: Settings, created_by: uuid.UUID | None
) -> tuple[str, Invite]:
    code = new_token()
    invite = Invite(
        code_hash=hash_token(code),
        created_by=created_by,
        expires_at=datetime.now(UTC) + timedelta(days=settings.invite_days),
    )
    db.add(invite)
    db.commit()
    return f"{settings.web_url.rstrip('/')}/registro?invitacion={code}", invite


def register(db: Session, *, code: str | None, email: str, name: str, password: str) -> User:
    if code is not None:
        _use_invite(db, code)
    user = create_user(db, email=email, name=name, password=password, role=Role.USER)
    db.commit()
    return user


def _use_invite(db: Session, code: str) -> None:
    # Marcarla como usada en un solo UPDATE evita que dos registros usen la misma invitación.
    used = db.execute(
        update(Invite)
        .where(
            Invite.code_hash == hash_token(code),
            Invite.used_at.is_(None),
            Invite.expires_at > func.now(),
        )
        .values(used_at=func.now())
        .returning(Invite.id)
    ).scalar_one_or_none()
    if used is None:
        db.rollback()
        raise AccountError("La invitación no es válida o ya venció. Pedí una nueva.")


def login(db: Session, settings: Settings, *, email: str, password: str, ip: str) -> User | None:
    email = normalize_email(email)
    since = datetime.now(UTC) - timedelta(minutes=settings.login_window_minutes)
    by_ip = select(func.count()).where(LoginFailure.at > since, LoginFailure.ip == ip)
    if (
        db.scalar(by_ip.where(LoginFailure.email == email)) or 0
    ) >= settings.login_max_failures or (
        db.scalar(by_ip) or 0
    ) >= settings.login_max_failures_per_ip:
        raise TooManyAttemptsError(
            f"Demasiados intentos. Probá de nuevo en {settings.login_window_minutes} minutos."
        )
    user = db.scalar(select(User).where(User.email == email))
    if not verify_password(password, user.password_hash if user else None) or not user:
        db.add(LoginFailure(email=email, ip=ip))
        db.commit()
        return None
    if not user.is_active:
        return None
    db.execute(delete(LoginFailure).where(LoginFailure.email == email, LoginFailure.ip == ip))
    db.commit()
    return user


def start_session(db: Session, settings: Settings, user: User) -> str:
    token = new_token()
    db.add(
        UserSession(
            user_id=user.id,
            token_hash=hash_token(token),
            expires_at=datetime.now(UTC) + timedelta(days=settings.session_days),
        )
    )
    db.commit()
    return token


def user_for_token(db: Session, token: str) -> User | None:
    return db.scalar(
        select(User)
        .join(UserSession, UserSession.user_id == User.id)
        .where(
            UserSession.token_hash == hash_token(token),
            UserSession.expires_at > func.now(),
            User.is_active,
        )
    )


def end_session(db: Session, token: str) -> None:
    db.execute(delete(UserSession).where(UserSession.token_hash == hash_token(token)))
    db.commit()


def purge_expired(db: Session, settings: Settings) -> None:
    db.execute(delete(UserSession).where(UserSession.expires_at < func.now()))
    since = datetime.now(UTC) - timedelta(minutes=settings.login_window_minutes)
    db.execute(delete(LoginFailure).where(LoginFailure.at < since))
    db.commit()
