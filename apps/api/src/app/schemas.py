from __future__ import annotations

import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, StringConstraints

from app.models import MediaKind, MediaStatus, Role, Visibility

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
PlaylistName = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)
]
Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Text = Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)]


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(max_length=200)


class RegisterIn(BaseModel):
    invite: str = Field(max_length=200)
    name: Name
    email: EmailStr
    password: str = Field(min_length=10, max_length=200)


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: str
    name: str
    role: Role


class TokenOut(BaseModel):
    token: str
    user: UserOut


class InviteOut(BaseModel):
    url: str
    expires_at: datetime


class UploadIn(BaseModel):
    filename: str = Field(min_length=1, max_length=500)
    size: int = Field(gt=0)


class UploadOut(BaseModel):
    id: uuid.UUID
    url: str
    headers: dict[str, str]


class MediaOut(BaseModel):
    id: uuid.UUID
    kind: MediaKind
    title: str
    artist: str | None
    album: str | None
    duration_seconds: float | None
    status: MediaStatus
    progress: int
    position_seconds: float
    favorite: bool
    visibility: Visibility
    error: str | None
    cover_url: str | None
    created_at: datetime


class LibraryOut(BaseModel):
    items: list[MediaOut]
    used_bytes: int
    quota_bytes: int


class MediaPatch(BaseModel):
    title: Title | None = None
    artist: Text | None = None
    album: Text | None = None


class PositionIn(BaseModel):
    seconds: float = Field(ge=0, le=1_000_000, allow_inf_nan=False)


class PlaylistIn(BaseModel):
    name: PlaylistName


class PlaylistItemIn(BaseModel):
    item_id: uuid.UUID


class PlaylistOrderIn(BaseModel):
    item_ids: list[uuid.UUID] = Field(max_length=5000)


class PlaylistOut(BaseModel):
    id: uuid.UUID
    name: str
    item_ids: list[uuid.UUID]


class HistoryEntryOut(BaseModel):
    item_id: uuid.UUID
    played_at: datetime


class PlayOut(BaseModel):
    # "file" es un archivo común; "hls" es una lista de partes (.m3u8).
    type: Literal["file", "hls"]
    url: str
    # Para pasar un video a solo audio. None si el video no tiene sonido.
    audio_url: str | None = None
