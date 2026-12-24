"""Recomendaciones sin nada raro: se suman señales que cualquiera puede entender.

De lo que alguien escuchó y marcó salen los artistas y canales que le gustan, y qué más escuchan
quienes escuchan lo mismo. Nada privado de otra persona sale de acá: los candidatos son solo lo
público y lo propio, y de los demás se usa cuántos son, nunca quiénes.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import (
    CTE,
    ColumnElement,
    Float,
    Select,
    SQLColumnExpression,
    and_,
    case,
    cast,
    func,
    literal,
    or_,
    select,
    union_all,
)
from sqlalchemy.orm import Session, joinedload

from app.channels import is_public, plain
from app.models import Favorite, Follow, MediaItem, MediaStatus, Play, User, Visibility

FOR_YOU = 30
RELATED = 20
# Para que un solo canal no ocupe todo.
PER_CHANNEL = 5
# Escuchar cien veces lo mismo no tapa todo lo demás.
MAX_PLAYS = 5
TASTE_DAYS = 120
POPULAR_DAYS = 30
FRESH_DAYS = 21


def _artist(column: SQLColumnExpression[str | None]) -> ColumnElement[str]:
    return plain(func.coalesce(column, ""))


def _taste(user: User) -> CTE:
    """Lo que escuchó en los últimos meses y sus favoritos, con cuánto pesa cada cosa."""
    since = datetime.now(UTC) - timedelta(days=TASTE_DAYS)
    plays = (
        select(
            Play.item_id.label("item_id"),
            cast(func.least(func.count(), MAX_PLAYS), Float).label("weight"),
        )
        .where(Play.user_id == user.id, Play.played_at > since)
        .group_by(Play.item_id)
    )
    favorites = select(Favorite.item_id, literal(3.0)).where(Favorite.user_id == user.id)
    both = union_all(plays, favorites).subquery()
    return (
        select(both.c.item_id, func.sum(both.c.weight).label("weight"))
        .group_by(both.c.item_id)
        .cte("seed")
    )


def _one(item: MediaItem) -> CTE:
    return select(literal(item.id).label("item_id"), literal(1.0).label("weight")).cte("seed")


def _similarity(seed: CTE, viewer: User | None) -> tuple[ColumnElement[float], ...]:
    """Cuánto se parece cada candidato a `seed`, de 0 a 1 en cada señal."""
    liked = (
        select(
            _artist(MediaItem.artist).label("artist"),
            MediaItem.owner_id.label("owner_id"),
            seed.c.weight.label("weight"),
        )
        .join(seed, seed.c.item_id == MediaItem.id)
        .cte("liked")
    )
    top = select(func.nullif(func.max(seed.c.weight), 0)).scalar_subquery()

    def share(match: ColumnElement[bool]) -> ColumnElement[float]:
        found = select(func.max(liked.c.weight)).where(match).scalar_subquery()
        return func.coalesce(found / top, 0.0)

    artist = share(and_(liked.c.artist != "", liked.c.artist == _artist(MediaItem.artist)))
    channel = share(liked.c.owner_id == MediaItem.owner_id)

    mine, theirs = Play.__table__.alias("mine"), Play.__table__.alias("theirs")
    together = (
        select(
            theirs.c.item_id.label("item_id"),
            func.count(func.distinct(theirs.c.user_id)).label("people"),
        )
        .select_from(mine.join(theirs, mine.c.user_id == theirs.c.user_id))
        .where(
            mine.c.item_id.in_(select(seed.c.item_id)),
            theirs.c.item_id.not_in(select(seed.c.item_id)),
        )
        .group_by(theirs.c.item_id)
    )
    if viewer is not None:
        together = together.where(theirs.c.user_id != viewer.id)
    others = together.cte("together")
    people = select(others.c.people).where(others.c.item_id == MediaItem.id).scalar_subquery()
    # Con diez personas ya es la señal más alta.
    listeners = func.least(1.0, func.ln(1 + func.coalesce(people, 0)) / func.ln(11))
    return artist, channel, listeners


def _popularity() -> ColumnElement[float]:
    since = datetime.now(UTC) - timedelta(days=POPULAR_DAYS)
    people = (
        select(func.count(func.distinct(Play.user_id)))
        .where(Play.item_id == MediaItem.id, Play.played_at > since)
        .scalar_subquery()
    )
    return func.least(1.0, func.ln(1 + people) / func.ln(51))


def _freshness() -> ColumnElement[float]:
    age = func.extract("epoch", func.now() - MediaItem.published_at) / 86400
    return func.coalesce(func.exp(-func.greatest(age, 0) / FRESH_DAYS), 0.0)


def _best(db: Session, found: Select[uuid.UUID, float], limit: int) -> list[MediaItem]:
    ids = [item_id for item_id, _ in db.execute(found.limit(limit))]
    items = db.scalars(
        select(MediaItem).where(MediaItem.id.in_(ids)).options(joinedload(MediaItem.owner))
    )
    by_id = {item.id: item for item in items}
    return [by_id[item_id] for item_id in ids if item_id in by_id]


def for_you(db: Session, viewer: User | None) -> list[MediaItem]:
    """Lo público que más le puede gustar y todavía no escuchó. Sin cuenta, lo más escuchado."""
    score = 1.5 * _popularity() + 1.0 * _freshness()
    allowed: ColumnElement[bool] = is_public(Visibility.PUBLIC)
    if viewer is not None:
        artist, channel, listeners = _similarity(_taste(viewer), viewer)
        follows = select(Follow.channel_id).where(Follow.user_id == viewer.id)
        score += 4 * artist + 2 * channel + 4 * listeners
        score += case((MediaItem.owner_id.in_(follows), 2.0), else_=0.0)
        heard = select(Play.item_id).where(Play.user_id == viewer.id)
        marked = select(Favorite.item_id).where(Favorite.user_id == viewer.id)
        allowed = and_(
            allowed,
            MediaItem.owner_id != viewer.id,
            MediaItem.id.not_in(heard),
            MediaItem.id.not_in(marked),
        )
    scored = select(
        MediaItem.id.label("id"),
        MediaItem.owner_id.label("owner_id"),
        score.label("score"),
    ).where(allowed)
    rows = scored.subquery()
    place = (
        func.row_number()
        .over(partition_by=rows.c.owner_id, order_by=(rows.c.score.desc(), rows.c.id))
        .label("place")
    )
    ranked = select(rows.c.id, rows.c.score, place).subquery()
    # Primero lo mejor de cada canal; lo que se pasa del tope queda al final.
    found = select(ranked.c.id, ranked.c.score).order_by(
        (ranked.c.place > PER_CHANNEL), ranked.c.score.desc(), ranked.c.id
    )
    return _best(db, found, FOR_YOU)


def related(db: Session, viewer: User | None, item: MediaItem) -> list[MediaItem]:
    """Para seguir después de `item`: del mismo tipo, lo más parecido primero."""
    artist, channel, listeners = _similarity(_one(item), viewer)
    same_album = case(
        (
            and_(
                literal(bool(item.album)),
                _artist(MediaItem.album) == plain(literal(item.album or "")),
            ),
            1.0,
        ),
        else_=0.0,
    )
    score = 3 * artist + 1.5 * channel + 4 * listeners + same_album + _popularity()
    allowed: ColumnElement[bool] = is_public(Visibility.PUBLIC)
    if viewer is not None:
        own = and_(MediaItem.owner_id == viewer.id, MediaItem.status == MediaStatus.READY)
        allowed = or_(allowed, own)
        marked = select(Favorite.item_id).where(Favorite.user_id == viewer.id)
        score += case((MediaItem.id.in_(marked), 0.5), else_=0.0)
    found = (
        select(MediaItem.id, score.label("score"))
        .where(allowed, MediaItem.kind == item.kind, MediaItem.id != item.id)
        .order_by(score.desc(), MediaItem.id)
    )
    return _best(db, found, RELATED)
