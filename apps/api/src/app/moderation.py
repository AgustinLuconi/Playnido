"""Denuncias y reclamos de derechos: qué se puede pedir y qué decide una persona."""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from datetime import UTC, datetime

from sqlalchemy import func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session, joinedload

from app.models import (
    Claim,
    ClaimStatus,
    MediaItem,
    MediaStatus,
    Report,
    ReportReason,
    ReportStatus,
    User,
)

BY_CLAIM = "Recibimos un reclamo de derechos de autor sobre este contenido."
BY_RULES = "No respeta las reglas de la comunidad."
COUNTS = (ClaimStatus.REMOVED, ClaimStatus.ANSWERED)


class ModerationError(Exception):
    pass


def strikes(db: Session, user_id: uuid.UUID) -> int:
    """Publicaciones dadas de baja por reclamos. Dos reclamos por lo mismo cuentan una vez."""
    return (
        db.scalar(
            select(func.count(func.distinct(func.coalesce(Claim.item_id, Claim.id)))).where(
                Claim.uploader_id == user_id, Claim.status.in_(COUNTS)
            )
        )
        or 0
    )


# --- Pedidos ---


def report(
    db: Session, item: MediaItem, reporter: User, reason: ReportReason, details: str | None
) -> None:
    """Denunciar dos veces lo mismo no suma otra."""
    if item.owner_id == reporter.id:
        raise ModerationError("Es tuyo: podés borrarlo o pasarlo a privado.")
    db.execute(
        insert(Report)
        .values(
            id=uuid.uuid4(),
            item_id=item.id,
            reporter_id=reporter.id,
            reason=reason,
            details=details or None,
            status=ReportStatus.OPEN,
        )
        .on_conflict_do_nothing()
    )
    db.commit()


def claim(
    db: Session, item: MediaItem, *, name: str, email: str, work: str, work_url: str | None
) -> None:
    db.add(
        Claim(
            item_id=item.id,
            uploader_id=item.owner_id,
            item_title=item.title,
            claimant_name=name,
            claimant_email=email,
            work=work,
            work_url=work_url,
        )
    )
    db.commit()


def notices(db: Session, owner: User) -> dict[uuid.UUID, Claim]:
    """El reclamo por el que se dio de baja cada cosa de esta persona."""
    found = db.scalars(
        select(Claim)
        .where(Claim.uploader_id == owner.id, Claim.status.in_(COUNTS))
        .order_by(Claim.created_at)
    )
    return {c.item_id: c for c in found if c.item_id is not None}


def answer(db: Session, owner: User, claim_id: uuid.UUID, text: str) -> None:
    found = db.scalar(
        select(Claim).where(Claim.id == claim_id, Claim.uploader_id == owner.id).with_for_update()
    )
    if found is None or found.status != ClaimStatus.REMOVED or found.answered_at is not None:
        db.rollback()
        raise ModerationError("Ese reclamo ya no se puede contestar.")
    found.status = ClaimStatus.ANSWERED
    found.answer = text
    found.answered_at = datetime.now(UTC)
    db.commit()


# --- Decisiones ---


def open_reports(db: Session) -> Sequence[Report]:
    return db.scalars(
        select(Report)
        .where(Report.status == ReportStatus.OPEN)
        .options(joinedload(Report.item).joinedload(MediaItem.owner))
        # Lo que involucra a menores se mira primero.
        .order_by(Report.reason != ReportReason.MINORS, Report.created_at)
    ).all()


def open_claims(db: Session) -> Sequence[Claim]:
    return db.scalars(
        select(Claim)
        .where(Claim.status.in_((ClaimStatus.OPEN, ClaimStatus.ANSWERED)))
        .options(joinedload(Claim.item).joinedload(MediaItem.owner))
        .order_by(Claim.created_at)
    ).all()


def _take_down(item: MediaItem, reason: str) -> None:
    if item.status == MediaStatus.READY:
        item.status = MediaStatus.REMOVED
    item.removal_reason = reason


def decide_reports(
    db: Session, admin: User, item: MediaItem, *, remove: bool, reason: str | None
) -> None:
    """Resuelve juntas todas las denuncias abiertas de lo mismo."""
    db.execute(
        update(Report)
        .where(Report.item_id == item.id, Report.status == ReportStatus.OPEN)
        .values(
            status=ReportStatus.REMOVED if remove else ReportStatus.DISMISSED,
            resolved_by=admin.id,
            resolved_at=func.now(),
        )
    )
    if remove:
        _take_down(item, reason or BY_RULES)
    db.commit()


def decide_claim(
    db: Session, admin: User, claim_id: uuid.UUID, *, remove: bool, reason: str | None
) -> None:
    found = db.scalar(select(Claim).where(Claim.id == claim_id).with_for_update())
    if found is None or found.status not in (ClaimStatus.OPEN, ClaimStatus.ANSWERED):
        db.rollback()
        raise ModerationError("Ese reclamo ya está resuelto.")
    was_answered = found.status == ClaimStatus.ANSWERED
    if remove:
        found.status = ClaimStatus.REMOVED
    else:
        found.status = ClaimStatus.RESTORED if was_answered else ClaimStatus.REJECTED
    found.resolved_by = admin.id
    found.resolved_at = datetime.now(UTC)
    db.flush()
    if found.item is not None:
        if remove:
            _take_down(found.item, reason or BY_CLAIM)
        elif was_answered and not _still_down(db, found.item.id):
            restore(found.item)
    db.commit()


def _still_down(db: Session, item_id: uuid.UUID) -> bool:
    """Si hay otro motivo para que siga dado de baja."""
    other_claims = select(Claim.id).where(Claim.item_id == item_id, Claim.status.in_(COUNTS))
    reports = select(Report.id).where(
        Report.item_id == item_id, Report.status == ReportStatus.REMOVED
    )
    return bool(db.scalar(select(other_claims.exists() | reports.exists())))


def restore(item: MediaItem) -> None:
    if item.status == MediaStatus.REMOVED:
        item.status = MediaStatus.READY
    item.removal_reason = None
