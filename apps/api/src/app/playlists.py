"""Listas de reproducción. Mezclan música y videos, y nada se repite dentro de una lista."""

from __future__ import annotations

import uuid
from collections.abc import Sequence

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session, selectinload

from app.models import Playlist, PlaylistEntry, User

MAX_PLAYLISTS = 200
MAX_ITEMS = 5000


class PlaylistError(Exception):
    pass


def list_owned(db: Session, owner: User) -> Sequence[Playlist]:
    return db.scalars(
        select(Playlist)
        .where(Playlist.owner_id == owner.id)
        .options(selectinload(Playlist.entries))
        .order_by(func.lower(Playlist.name), Playlist.created_at)
    ).all()


def get_owned(db: Session, owner: User, playlist_id: uuid.UUID) -> Playlist | None:
    return db.scalar(
        select(Playlist).where(Playlist.id == playlist_id, Playlist.owner_id == owner.id)
    )


def create(db: Session, owner: User, name: str) -> Playlist:
    count = db.scalar(select(func.count()).where(Playlist.owner_id == owner.id)) or 0
    if count >= MAX_PLAYLISTS:
        raise PlaylistError(f"Llegaste al máximo de {MAX_PLAYLISTS} listas.")
    playlist = Playlist(owner_id=owner.id, name=name)
    db.add(playlist)
    db.commit()
    return playlist


def _lock(db: Session, playlist: Playlist) -> list[PlaylistEntry]:
    """Bloquea la lista para que dos cambios a la vez no mezclen las posiciones."""
    db.execute(select(Playlist.id).where(Playlist.id == playlist.id).with_for_update())
    return list(
        db.scalars(
            select(PlaylistEntry)
            .where(PlaylistEntry.playlist_id == playlist.id)
            .order_by(PlaylistEntry.position)
            .execution_options(populate_existing=True)
        )
    )


def add(db: Session, playlist: Playlist, item_id: uuid.UUID) -> None:
    """Agrega al final. Si ya estaba, la lista queda igual."""
    entries = _lock(db, playlist)
    if len(entries) >= MAX_ITEMS:
        raise PlaylistError("La lista está llena.")
    position = entries[-1].position + 1 if entries else 0
    db.execute(
        insert(PlaylistEntry)
        .values(playlist_id=playlist.id, item_id=item_id, position=position)
        .on_conflict_do_nothing()
    )
    db.commit()


def remove(db: Session, playlist: Playlist, item_id: uuid.UUID) -> None:
    for entry in _lock(db, playlist):
        if entry.item_id == item_id:
            db.delete(entry)
    db.commit()


def reorder(db: Session, playlist: Playlist, item_ids: list[uuid.UUID]) -> None:
    entries = {entry.item_id: entry for entry in _lock(db, playlist)}
    if len(item_ids) != len(entries) or set(item_ids) != set(entries):
        db.rollback()
        raise PlaylistError("La lista cambió en otro dispositivo. Probá de nuevo.")
    for position, item_id in enumerate(item_ids):
        entries[item_id].position = position
    db.commit()
