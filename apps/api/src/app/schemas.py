from __future__ import annotations

import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import (
    AnyHttpUrl,
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    StringConstraints,
)

from app.converter import LYRICS_LIMIT
from app.models import (
    ClaimStatus,
    License,
    MediaKind,
    MediaStatus,
    ReportReason,
    Role,
    Visibility,
)

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
PlaylistName = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)
]
Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Text = Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)]


Handle = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, to_lower=True, pattern=r"^[A-Za-z0-9][A-Za-z0-9_]{2,29}$"
    ),
]


def long_text(limit: int, minimum: int = 0) -> object:
    return StringConstraints(strip_whitespace=True, min_length=minimum, max_length=limit)


class ConfigOut(BaseModel):
    open_registration: bool
    contact_email: str


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(max_length=200)


class RegisterIn(BaseModel):
    # Hace falta mientras el registro no esté abierto.
    invite: str | None = Field(default=None, max_length=200)
    accepts_terms: Literal[True]
    name: Name
    email: EmailStr
    password: str = Field(min_length=10, max_length=200)


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: str
    name: str
    role: Role
    handle: str | None
    bio: str | None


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


class ChannelRef(BaseModel):
    handle: str
    name: str


class ClaimNoticeOut(BaseModel):
    """Lo que ve quien subió algo cuando se lo dan de baja por un reclamo."""

    id: uuid.UUID
    status: ClaimStatus
    work: str
    can_answer: bool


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
    mine: bool
    channel: ChannelRef | None
    published_at: datetime | None
    description: str | None
    license: License | None
    license_author: str | None
    license_source_url: str | None
    allows_commercial_use: bool | None
    has_lyrics: bool
    has_rhythm: bool
    removal_reason: str | None = None
    claim: ClaimNoticeOut | None = None


class LyricsOut(BaseModel):
    text: str


class RhythmOut(BaseModel):
    # En qué segundo cae cada golpe, y su fuerza de 0 a 9.
    beats: list[float]
    force: list[int]


class LyricsIn(BaseModel):
    # Vacío la borra.
    text: Annotated[str, long_text(LYRICS_LIMIT)]


class LibraryOut(BaseModel):
    items: list[MediaOut]
    # Lo de otras personas que está en sus favoritos, listas o historial.
    saved: list[MediaOut]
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


class PublishIn(BaseModel):
    visibility: Visibility
    description: Annotated[str, long_text(2000)] | None = None
    license: License | None = None
    license_author: Text | None = None
    license_source_url: Annotated[AnyHttpUrl, Field(max_length=500)] | None = None
    # Confirma que puede publicarlo. Sin eso no sale de privado.
    has_rights: bool = False


class ChannelIn(BaseModel):
    handle: Handle
    name: Name
    bio: Annotated[str, long_text(500)] = ""


class ChannelOut(BaseModel):
    handle: str
    name: str
    bio: str | None
    followers: int
    following: bool
    mine: bool


class PageOut(BaseModel):
    items: list[MediaOut]
    # Para pedir lo que sigue. None si no hay más.
    next: str | None


class ReportIn(BaseModel):
    reason: ReportReason
    details: Annotated[str, long_text(1000)] | None = None


class ClaimIn(BaseModel):
    item_id: uuid.UUID
    name: Annotated[str, long_text(200, 3)]
    email: EmailStr
    work: Annotated[str, long_text(2000, 10)]
    work_url: Annotated[AnyHttpUrl, Field(max_length=500)] | None = None
    # Declara que es el titular o lo representa, y que lo que dice es cierto.
    declares: Literal[True]


class ClaimAnswerIn(BaseModel):
    answer: Annotated[str, long_text(2000, 10)]


class ReportOut(BaseModel):
    id: uuid.UUID
    reason: ReportReason
    details: str | None
    created_at: datetime
    item: MediaOut
    # Cuántas denuncias abiertas tiene lo mismo.
    count: int


class ClaimOut(BaseModel):
    id: uuid.UUID
    status: ClaimStatus
    claimant_name: str
    claimant_email: str
    work: str
    work_url: str | None
    answer: str | None
    created_at: datetime
    item_title: str
    item: MediaOut | None
    strikes: int


class QueueOut(BaseModel):
    reports: list[ReportOut]
    claims: list[ClaimOut]


class DecisionIn(BaseModel):
    action: Literal["keep", "remove"]
    # Se le muestra a quien lo subió.
    reason: Annotated[str, long_text(500)] | None = None


class AccountOut(BaseModel):
    id: uuid.UUID
    email: str
    name: str
    handle: str | None
    role: Role
    is_active: bool
    created_at: datetime
    used_bytes: int
    quota_mb: int
    strikes: int


class AccountPatch(BaseModel):
    is_active: bool | None = None
    quota_mb: int | None = Field(default=None, ge=0, le=1_000_000)
