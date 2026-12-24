"""Publicar, canales y explorar. Todo lo que sale de acá es lo que pueden ver los demás."""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, datetime

from sqlalchemy import ColumnElement, and_, delete, func, or_, select, tuple_, union
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload, selectinload

from app.config import Settings
from app.models import (
    Favorite,
    Follow,
    License,
    MediaItem,
    MediaKind,
    MediaStatus,
    Play,
    Playlist,
    PlaylistEntry,
    Role,
    User,
    Visibility,
)
from app.moderation import strikes

PAGE_SIZE = 30
RESERVED = {"admin", "ayuda", "canal", "explorar", "listas", "moderacion", "playnido", "videos"}
# Qué se puede publicar y si cada licencia deja usarlo con fines comerciales.
PUBLISHABLE = {
    License.OWN: None,
    License.CC0: True,
    License.CC_BY: True,
    License.CC_BY_SA: True,
}


class PublishError(Exception):
    pass


def _is_public(*levels: Visibility) -> ColumnElement[bool]:
    return and_(
        MediaItem.visibility.in_(levels),
        MediaItem.status == MediaStatus.READY,
        MediaItem.owner_id.in_(select(User.id).where(User.is_active)),
    )


def get_viewable(db: Session, viewer: User | None, item_id: uuid.UUID) -> MediaItem | None:
    """Lo propio, lo público y lo que tiene enlace. Moderación ve también lo que revisa."""
    allowed = _is_public(Visibility.PUBLIC, Visibility.UNLISTED)
    if viewer is not None:
        allowed = or_(allowed, MediaItem.owner_id == viewer.id)
        if viewer.role == Role.ADMIN:
            # Lo privado de los demás no lo ve nadie, tampoco quien administra.
            allowed = or_(allowed, MediaItem.visibility != Visibility.PRIVATE)
    return db.scalar(
        select(MediaItem)
        .where(MediaItem.id == item_id, allowed)
        .options(selectinload(MediaItem.renditions), selectinload(MediaItem.owner))
    )


def list_saved(db: Session, user: User) -> list[MediaItem]:
    """Lo de otras personas que guardó o escuchó y que sigue publicado."""
    saved = union(
        select(Favorite.item_id).where(Favorite.user_id == user.id),
        select(PlaylistEntry.item_id)
        .join(Playlist, Playlist.id == PlaylistEntry.playlist_id)
        .where(Playlist.owner_id == user.id),
        select(Play.item_id).where(Play.user_id == user.id),
    ).subquery()
    return list(
        db.scalars(
            select(MediaItem)
            .where(
                MediaItem.id.in_(select(saved.c.item_id)),
                MediaItem.owner_id != user.id,
                _is_public(Visibility.PUBLIC, Visibility.UNLISTED),
            )
            .options(joinedload(MediaItem.owner))
            .order_by(MediaItem.published_at.desc(), MediaItem.id)
        )
    )


# --- Publicar ---


def set_channel(db: Session, user: User, *, handle: str, name: str, bio: str) -> None:
    if handle in RESERVED and handle != user.handle:
        raise PublishError("Esa dirección está reservada. Elegí otra.")
    user.handle, user.name, user.bio = handle, name, bio or None
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        raise PublishError("Esa dirección ya está en uso. Elegí otra.") from error


@dataclass(frozen=True)
class Publication:
    visibility: Visibility
    description: str | None
    license: License | None
    author: str | None
    source_url: str | None
    has_rights: bool


def publish(db: Session, settings: Settings, item: MediaItem, data: Publication) -> None:
    if data.visibility == Visibility.PRIVATE:
        item.visibility = Visibility.PRIVATE
        db.commit()
        return
    if item.status != MediaStatus.READY:
        raise PublishError("Todavía no se puede publicar.")
    if item.owner.handle is None:
        raise PublishError("Primero creá tu canal.")
    if strikes(db, item.owner_id) >= settings.max_strikes:
        raise PublishError(
            "Tu cuenta no puede publicar porque tiene varios reclamos de derechos aceptados."
        )
    if data.license not in PUBLISHABLE:
        raise PublishError("Elegí con qué licencia lo publicás.")
    if data.license != License.OWN and not (data.author and data.source_url):
        raise PublishError("Para contenido de otra persona hacen falta el autor y la fuente.")
    if not data.has_rights:
        raise PublishError("Confirmá que tenés derecho a publicarlo.")
    item.visibility = data.visibility
    item.published_at = item.published_at or datetime.now(UTC)
    item.description = data.description or None
    item.license = data.license
    item.license_author = data.author or None
    item.license_source_url = data.source_url
    item.allows_commercial_use = PUBLISHABLE[data.license]
    db.commit()


# --- Ver lo publicado ---


def by_handle(db: Session, handle: str) -> User | None:
    return db.scalar(select(User).where(User.handle == handle.lower(), User.is_active))


def followers(db: Session, channel: User) -> int:
    return db.scalar(select(func.count()).where(Follow.channel_id == channel.id)) or 0


def follows(db: Session, user: User | None, channel: User) -> bool:
    return user is not None and db.get(Follow, (user.id, channel.id)) is not None


def set_follow(db: Session, user: User, channel: User, value: bool) -> None:
    if user.id == channel.id:
        raise PublishError("Es tu propio canal.")
    if value:
        db.execute(
            insert(Follow).values(user_id=user.id, channel_id=channel.id).on_conflict_do_nothing()
        )
    else:
        db.execute(delete(Follow).where(Follow.user_id == user.id, Follow.channel_id == channel.id))
    db.commit()


def followed(db: Session, user: User) -> Sequence[User]:
    return db.scalars(
        select(User)
        .join(Follow, Follow.channel_id == User.id)
        .where(Follow.user_id == user.id, User.is_active, User.handle.is_not(None))
        .order_by(func.lower(User.name))
    ).all()


def _plain(column: ColumnElement[str] | str) -> ColumnElement[str]:
    return func.unaccent(func.lower(column))


def _matching(query: str) -> list[ColumnElement[bool]]:
    """Cada palabra tiene que estar en el título, el artista o el nombre del canal."""
    text = _plain(func.concat_ws(" ", MediaItem.title, MediaItem.artist, User.name))
    return [text.contains(_plain(word), autoescape=False) for word in _words(query)]


def _words(query: str) -> list[str]:
    # % y _ son comodines en LIKE: acá se buscan como cualquier otra letra.
    escaped = query.replace("\\", "\\\\").replace("%", r"\%").replace("_", r"\_")
    return escaped.split()[:8]


def list_public(
    db: Session,
    *,
    channel: User | None = None,
    follower: User | None = None,
    kind: MediaKind | None = None,
    query: str = "",
    before: str | None = None,
) -> tuple[list[MediaItem], str | None]:
    """De lo más nuevo a lo más viejo, de a una página."""
    found = (
        select(MediaItem)
        .join(User, User.id == MediaItem.owner_id)
        .where(_is_public(Visibility.PUBLIC), *_matching(query))
        .options(joinedload(MediaItem.owner))
        .order_by(MediaItem.published_at.desc(), MediaItem.id.desc())
        .limit(PAGE_SIZE + 1)
    )
    if channel is not None:
        found = found.where(MediaItem.owner_id == channel.id)
    if follower is not None:
        found = found.where(
            MediaItem.owner_id.in_(select(Follow.channel_id).where(Follow.user_id == follower.id))
        )
    if kind is not None:
        found = found.where(MediaItem.kind == kind)
    if before is not None:
        found = found.where(tuple_(MediaItem.published_at, MediaItem.id) < _read_mark(before))
    items = list(db.scalars(found))
    more = len(items) > PAGE_SIZE
    items = items[:PAGE_SIZE]
    return items, _mark(items[-1]) if more else None


def _mark(item: MediaItem) -> str:
    at = item.published_at or item.created_at  # Lo público siempre tiene fecha.
    return f"{at.astimezone(UTC).isoformat()}~{item.id}"


def _read_mark(mark: str) -> tuple[datetime, uuid.UUID]:
    try:
        at, _, item_id = mark.partition("~")
        return datetime.fromisoformat(at), uuid.UUID(item_id)
    except ValueError as error:
        raise PublishError("Esa página no existe.") from error
