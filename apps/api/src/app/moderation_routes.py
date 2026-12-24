"""Rutas de denuncias, reclamos y administración."""

from __future__ import annotations

import uuid
from collections import Counter
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import func, select

from app import channels, library, moderation
from app.deps import (
    Config,
    CurrentUser,
    Db,
    Files,
    Viewable,
    admin_user,
    client_ip,
    limit,
    show,
)
from app.models import MediaItem, Role, User
from app.moderation import ModerationError
from app.schemas import (
    AccountOut,
    AccountPatch,
    ClaimAnswerIn,
    ClaimIn,
    ClaimOut,
    DecisionIn,
    QueueOut,
    ReportIn,
    ReportOut,
)

router = APIRouter(prefix="/api")
Admin = Annotated[User, Depends(admin_user)]


# --- Pedidos ---


@router.post("/media/{item_id}/reports", status_code=204)
def report(body: ReportIn, item: Viewable, db: Db, config: Config, user: CurrentUser) -> None:
    limit(db, "denuncia", str(user.id), config.max_reports_per_hour)
    try:
        moderation.report(db, item, user, body.reason, body.details)
    except ModerationError as error:
        raise HTTPException(409, str(error)) from error


@router.post("/claims", status_code=204)
def claim(body: ClaimIn, request: Request, db: Db, config: Config) -> None:
    """No pide cuenta: quien reclama no tiene por qué usar la app."""
    limit(db, "reclamo", client_ip(request), config.max_claims_per_hour)
    item = channels.get_viewable(db, None, body.item_id)
    if item is None:
        raise HTTPException(404, "Eso ya no está publicado.")
    moderation.claim(
        db,
        item,
        name=body.name,
        email=body.email,
        work=body.work,
        work_url=str(body.work_url) if body.work_url else None,
    )


@router.post("/claims/{claim_id}/answer", status_code=204)
def answer_claim(claim_id: uuid.UUID, body: ClaimAnswerIn, db: Db, user: CurrentUser) -> None:
    try:
        moderation.answer(db, user, claim_id, body.answer)
    except ModerationError as error:
        raise HTTPException(409, str(error)) from error


# --- Moderación ---


@router.get("/admin/queue")
def queue(db: Db, storage: Files, admin: Admin) -> QueueOut:
    reports = moderation.open_reports(db)
    claims = moderation.open_claims(db)
    counts = Counter(report.item_id for report in reports)
    items = {r.item_id: r.item for r in reports} | {c.item.id: c.item for c in claims if c.item}
    shown = {out.id: out for out in show(db, storage, admin, items.values())}
    return QueueOut(
        reports=[
            ReportOut(
                id=r.id,
                reason=r.reason,
                details=r.details,
                created_at=r.created_at,
                item=shown[r.item_id],
                count=counts[r.item_id],
            )
            for r in reports
        ],
        claims=[
            ClaimOut(
                id=c.id,
                status=c.status,
                claimant_name=c.claimant_name,
                claimant_email=c.claimant_email,
                work=c.work,
                work_url=c.work_url,
                answer=c.answer,
                created_at=c.created_at,
                item_title=c.item_title,
                item=shown.get(c.item_id) if c.item_id else None,
                strikes=moderation.strikes(db, c.uploader_id) if c.uploader_id else 0,
            )
            for c in claims
        ],
    )


@router.post("/admin/media/{item_id}/decision", status_code=204)
def decide_reports(item_id: uuid.UUID, body: DecisionIn, db: Db, admin: Admin) -> None:
    item = db.get(MediaItem, item_id)
    if item is None:
        raise HTTPException(404, "Eso ya no existe.")
    moderation.decide_reports(db, admin, item, remove=body.action == "remove", reason=body.reason)


@router.post("/admin/claims/{claim_id}/decision", status_code=204)
def decide_claim(claim_id: uuid.UUID, body: DecisionIn, db: Db, admin: Admin) -> None:
    try:
        moderation.decide_claim(
            db, admin, claim_id, remove=body.action == "remove", reason=body.reason
        )
    except ModerationError as error:
        raise HTTPException(409, str(error)) from error


@router.get("/admin/accounts")
def accounts(db: Db, config: Config, admin: Admin) -> list[AccountOut]:
    users = db.scalars(select(User).order_by(func.lower(User.name))).all()
    return [
        AccountOut(
            id=user.id,
            email=user.email,
            name=user.name,
            handle=user.handle,
            role=user.role,
            is_active=user.is_active,
            created_at=user.created_at,
            used_bytes=library.used_bytes(db, user.id),
            quota_mb=library.quota_mb(user, config),
            strikes=moderation.strikes(db, user.id),
        )
        for user in users
    ]


@router.patch("/admin/accounts/{user_id}", status_code=204)
def change_account(user_id: uuid.UUID, body: AccountPatch, db: Db, admin: Admin) -> None:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(404, "Esa cuenta no existe.")
    if body.is_active is False and user.role == Role.ADMIN:
        raise HTTPException(409, "No se puede bloquear a quien administra.")
    if body.is_active is not None:
        user.is_active = body.is_active
    if body.quota_mb is not None:
        user.quota_mb = body.quota_mb
    db.commit()
