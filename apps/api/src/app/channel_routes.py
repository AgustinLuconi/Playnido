"""Rutas de publicar, canales y explorar. Lo público se puede ver sin cuenta."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query

from app import channels, recommend
from app.channels import Publication, PublishError
from app.deps import (
    Config,
    CurrentUser,
    Db,
    Files,
    OwnedItem,
    Viewable,
    Viewer,
    show,
)
from app.models import MediaItem, MediaKind, User
from app.schemas import (
    ChannelIn,
    ChannelOut,
    ChannelRef,
    MediaOut,
    PageOut,
    PublishIn,
)

router = APIRouter(prefix="/api")

Before = Annotated[str | None, Query(max_length=100)]


def existing_channel(handle: str, db: Db) -> User:
    channel = channels.by_handle(db, handle)
    if channel is None:
        raise HTTPException(404, "No encontramos ese canal.")
    return channel


Channel = Annotated[User, Depends(existing_channel)]


@router.put("/channel", status_code=204)
def set_channel(body: ChannelIn, db: Db, user: CurrentUser) -> None:
    try:
        channels.set_channel(db, user, handle=body.handle, name=body.name, bio=body.bio)
    except PublishError as error:
        raise HTTPException(409, str(error)) from error


@router.put("/media/{item_id}/publication", status_code=204)
def publish(body: PublishIn, item: OwnedItem, db: Db, config: Config) -> None:
    try:
        channels.publish(
            db,
            config,
            item,
            Publication(
                visibility=body.visibility,
                description=body.description,
                license=body.license,
                author=body.license_author,
                source_url=str(body.license_source_url) if body.license_source_url else None,
                has_rights=body.has_rights,
            ),
        )
    except PublishError as error:
        raise HTTPException(409, str(error)) from error


@router.get("/media/{item_id}")
def get_media(item: Viewable, db: Db, storage: Files, viewer: Viewer) -> MediaOut:
    return show(db, storage, viewer, [item])[0]


@router.get("/channels/{handle}")
def get_channel(channel: Channel, db: Db, viewer: Viewer) -> ChannelOut:
    return ChannelOut(
        handle=channel.handle or "",
        name=channel.name,
        bio=channel.bio,
        followers=channels.followers(db, channel),
        following=channels.follows(db, viewer, channel),
        mine=viewer is not None and viewer.id == channel.id,
    )


def _page(
    db: Db, storage: Files, viewer: User | None, found: tuple[list[MediaItem], str | None]
) -> PageOut:
    items, following = found
    return PageOut(items=show(db, storage, viewer, items), next=following)


@router.get("/channels/{handle}/media")
def channel_media(
    channel: Channel, db: Db, storage: Files, viewer: Viewer, before: Before = None
) -> PageOut:
    try:
        return _page(db, storage, viewer, channels.list_public(db, channel=channel, before=before))
    except PublishError as error:
        raise HTTPException(400, str(error)) from error


@router.put("/channels/{handle}/follow", status_code=204)
def follow(channel: Channel, db: Db, user: CurrentUser) -> None:
    try:
        channels.set_follow(db, user, channel, True)
    except PublishError as error:
        raise HTTPException(409, str(error)) from error


@router.delete("/channels/{handle}/follow", status_code=204)
def unfollow(channel: Channel, db: Db, user: CurrentUser) -> None:
    try:
        channels.set_follow(db, user, channel, False)
    except PublishError as error:
        raise HTTPException(409, str(error)) from error


@router.get("/following")
def following(db: Db, user: CurrentUser) -> list[ChannelRef]:
    return [
        ChannelRef(handle=channel.handle, name=channel.name)
        for channel in channels.followed(db, user)
        if channel.handle
    ]


@router.get("/recommendations")
def recommendations(db: Db, storage: Files, viewer: Viewer) -> list[MediaOut]:
    return show(db, storage, viewer, recommend.for_you(db, viewer))


@router.get("/media/{item_id}/related")
def related(item: Viewable, db: Db, storage: Files, viewer: Viewer) -> list[MediaOut]:
    return show(db, storage, viewer, recommend.related(db, viewer, item))


@router.get("/explore")
def explore(
    db: Db,
    storage: Files,
    viewer: Viewer,
    q: Annotated[str, Query(max_length=200)] = "",
    kind: MediaKind | None = None,
    following: bool = False,
    before: Before = None,
) -> PageOut:
    if following and viewer is None:
        raise HTTPException(401, "Iniciá sesión para seguir.")
    try:
        found = channels.list_public(
            db, follower=viewer if following else None, kind=kind, query=q, before=before
        )
    except PublishError as error:
        raise HTTPException(400, str(error)) from error
    return _page(db, storage, viewer, found)
