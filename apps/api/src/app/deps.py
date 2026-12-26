"""Lo que comparten las rutas: quién pide, qué puede ver y cómo se le muestra."""

from __future__ import annotations

import uuid
from collections.abc import Iterable
from typing import Annotated

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app import accounts, channels, library, limits, playlists
from app.config import Settings, get_settings
from app.db import get_db
from app.models import Claim, MediaItem, Playlist, Role, User
from app.schemas import ChannelRef, ClaimNoticeOut, MediaOut
from app.storage import Storage, get_storage

COOKIE = "session"

Db = Annotated[Session, Depends(get_db)]
Config = Annotated[Settings, Depends(get_settings)]
Files = Annotated[Storage, Depends(get_storage)]


def session_token(request: Request) -> str | None:
    """La app manda la sesión en una cabecera; la web, en una cookie."""
    scheme, _, token = request.headers.get("authorization", "").partition(" ")
    if scheme.lower() == "bearer" and token:
        return token
    return request.cookies.get(COOKIE)


def optional_user(request: Request, db: Db) -> User | None:
    token = session_token(request)
    return accounts.user_for_token(db, token) if token else None


Viewer = Annotated[User | None, Depends(optional_user)]


def current_user(user: Viewer) -> User:
    if user is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Iniciá sesión para seguir.")
    return user


CurrentUser = Annotated[User, Depends(current_user)]


def admin_user(user: CurrentUser) -> User:
    if user.role != Role.ADMIN:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Solo para administradores.")
    return user


def owned_item(item_id: uuid.UUID, db: Db, user: CurrentUser) -> MediaItem:
    item = library.get_owned(db, user, item_id)
    if item is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No lo encontramos. Puede que ya no exista.")
    return item


OwnedItem = Annotated[MediaItem, Depends(owned_item)]


def viewable_item(item_id: uuid.UUID, db: Db, viewer: Viewer) -> MediaItem:
    item = channels.get_viewable(db, viewer, item_id)
    if item is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No lo encontramos. Puede que ya no exista.")
    return item


Viewable = Annotated[MediaItem, Depends(viewable_item)]


def owned_playlist(playlist_id: uuid.UUID, db: Db, user: CurrentUser) -> Playlist:
    playlist = playlists.get_owned(db, user, playlist_id)
    if playlist is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No encontramos esa lista.")
    return playlist


OwnedPlaylist = Annotated[Playlist, Depends(owned_playlist)]


def client_ip(request: Request, config: Settings | None = None) -> str:
    header = (config or get_settings()).client_ip_header
    if header and (found := request.headers.get(header)):
        return found
    return request.client.host if request.client else "desconocida"


def limit(db: Session, action: str, who: str, most: int) -> None:
    try:
        limits.hit(db, action, who, most)
    except limits.TooManyError as error:
        raise HTTPException(429, str(error)) from error


def show(
    db: Session,
    storage: Storage,
    viewer: User | None,
    items: Iterable[MediaItem],
    claims: dict[uuid.UUID, Claim] | None = None,
) -> list[MediaOut]:
    """Cada cosa con lo propio de quien mira: dónde quedó y si es favorita."""
    positions = library.positions(db, viewer) if viewer else {}
    favorites = library.favorites(db, viewer) if viewer else set()
    result = []
    for item in items:
        mine = viewer is not None and item.owner_id == viewer.id
        claim = (claims or {}).get(item.id)
        result.append(
            MediaOut(
                id=item.id,
                kind=item.kind,
                title=item.title,
                artist=item.artist,
                album=item.album,
                duration_seconds=item.duration_seconds,
                status=item.status,
                progress=item.progress,
                position_seconds=positions.get(item.id, 0),
                favorite=item.id in favorites,
                visibility=item.visibility,
                error=item.error,
                cover_url=(
                    storage.play_url(item.cover_key, "image/jpeg") if item.cover_key else None
                ),
                created_at=item.created_at,
                mine=mine,
                channel=(
                    ChannelRef(handle=item.owner.handle, name=item.owner.name)
                    if item.owner.handle
                    else None
                ),
                published_at=item.published_at,
                description=item.description,
                license=item.license,
                license_author=item.license_author,
                license_source_url=item.license_source_url,
                allows_commercial_use=item.allows_commercial_use,
                has_lyrics=item.has_lyrics,
                has_rhythm=item.has_rhythm,
                removal_reason=item.removal_reason if mine else None,
                claim=(
                    ClaimNoticeOut(
                        id=claim.id,
                        status=claim.status,
                        work=claim.work,
                        can_answer=claim.answered_at is None,
                    )
                    if claim
                    else None
                ),
            )
        )
    return result
