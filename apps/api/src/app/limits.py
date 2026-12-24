"""Freno para lo que se puede repetir sin límite: registrarse, reclamar y denunciar."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, func, select, text
from sqlalchemy.orm import Session

from app.models import RateHit

WINDOW = timedelta(hours=1)


class TooManyError(Exception):
    pass


def hit(db: Session, action: str, who: str, limit: int) -> None:
    """Anota un uso, o avisa si ya hubo `limit` en la última hora."""
    key = f"{action}:{who}"[:100]
    # Sin esto, varios pedidos juntos pasarían todos antes de que se anote el primero.
    db.execute(text("SELECT pg_advisory_xact_lock(hashtext(:key))"), {"key": key})
    since = datetime.now(UTC) - WINDOW
    count = db.scalar(select(func.count()).where(RateHit.key == key, RateHit.at > since)) or 0
    if count >= limit:
        db.rollback()
        raise TooManyError("Hiciste muchos pedidos seguidos. Probá de nuevo en una hora.")
    db.add(RateHit(key=key))
    db.commit()


def purge(db: Session) -> None:
    db.execute(delete(RateHit).where(RateHit.at < datetime.now(UTC) - WINDOW))
    db.commit()
