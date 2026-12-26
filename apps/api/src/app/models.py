from __future__ import annotations

import enum
import uuid
from datetime import datetime

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    DateTime,
    Enum,
    ForeignKey,
    Index,
    String,
    Text,
    func,
    text,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, column_property, mapped_column, relationship


class Base(DeclarativeBase):
    pass


def _enum(cls: type[enum.StrEnum], name: str) -> Enum:
    """Texto con CHECK en vez de un tipo ENUM: agregar valores después es más simple."""
    return Enum(
        cls,
        name=name,
        native_enum=False,
        create_constraint=True,
        length=20,
        values_callable=lambda e: [m.value for m in e],
    )


class Role(enum.StrEnum):
    USER = "user"
    ADMIN = "admin"


class MediaKind(enum.StrEnum):
    AUDIO = "audio"
    VIDEO = "video"


class Visibility(enum.StrEnum):
    PRIVATE = "private"
    UNLISTED = "unlisted"
    PUBLIC = "public"


class MediaStatus(enum.StrEnum):
    UPLOADING = "uploading"
    PROCESSING = "processing"
    READY = "ready"
    FAILED = "failed"
    # Dado de baja por un reclamo o por moderación (etapa 5).
    REMOVED = "removed"


class License(enum.StrEnum):
    OWN = "own"
    CC0 = "cc0"
    CC_BY = "cc_by"
    CC_BY_SA = "cc_by_sa"
    # Se puede guardar, pero no publicar: no sabemos qué permite.
    OTHER = "other"


class RenditionKind(enum.StrEnum):
    AUDIO = "audio"
    # Video en partes (HLS): una pista de imagen por calidad y una de sonido.
    HLS_VIDEO = "hls_video"
    HLS_AUDIO = "hls_audio"


class JobStatus(enum.StrEnum):
    QUEUED = "queued"
    RUNNING = "running"
    DONE = "done"
    FAILED = "failed"


class ReportReason(enum.StrEnum):
    SEXUAL = "sexual"
    VIOLENCE = "violence"
    HATE = "hate"
    MINORS = "minors"
    SPAM = "spam"
    OTHER = "other"


class ReportStatus(enum.StrEnum):
    OPEN = "open"
    DISMISSED = "dismissed"
    REMOVED = "removed"


class ClaimStatus(enum.StrEnum):
    OPEN = "open"
    REJECTED = "rejected"
    # Dado de baja. Cuenta como falta, salvo que después se restaure.
    REMOVED = "removed"
    # Quien lo subió contestó que tiene los derechos: decide una persona.
    ANSWERED = "answered"
    RESTORED = "restored"


class User(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    email: Mapped[str] = mapped_column(String(254), unique=True)
    name: Mapped[str] = mapped_column(String(80))
    password_hash: Mapped[str] = mapped_column(String(255))
    role: Mapped[Role] = mapped_column(_enum(Role, "user_role"), default=Role.USER)
    is_active: Mapped[bool] = mapped_column(default=True)
    # Dirección del canal. Quien no publica no la tiene.
    handle: Mapped[str | None] = mapped_column(String(30), unique=True)
    bio: Mapped[str | None] = mapped_column(String(500))
    # Vacío usa el límite general.
    quota_mb: Mapped[int | None]
    terms_accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class UserSession(Base):
    """Sesión iniciada. Se guarda el hash del token: con la base sola no se puede entrar."""

    __tablename__ = "user_sessions"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    user: Mapped[User] = relationship()


class LoginFailure(Base):
    __tablename__ = "login_failures"
    __table_args__ = (Index("ix_login_failures_email_at", "email", "at"),)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    email: Mapped[str] = mapped_column(String(254))
    ip: Mapped[str] = mapped_column(String(45), index=True)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Invite(Base):
    __tablename__ = "invites"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    code_hash: Mapped[str] = mapped_column(String(64), unique=True)
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class MediaItem(Base):
    __tablename__ = "media_items"
    __table_args__ = (
        # Nada se puede publicar sin licencia cargada, aunque falle una validación de la API.
        CheckConstraint(
            "visibility = 'private' OR license IS NOT NULL", name="ck_media_public_needs_license"
        ),
        CheckConstraint(
            "visibility = 'private' OR published_at IS NOT NULL", name="ck_media_public_has_date"
        ),
        Index("ix_media_items_owner_created", "owner_id", "created_at"),
        Index(
            "ix_media_items_public",
            "published_at",
            "id",
            postgresql_where=text("visibility = 'public' AND status = 'ready'"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    kind: Mapped[MediaKind] = mapped_column(_enum(MediaKind, "media_kind"))
    status: Mapped[MediaStatus] = mapped_column(
        _enum(MediaStatus, "media_status"), default=MediaStatus.UPLOADING
    )
    visibility: Mapped[Visibility] = mapped_column(
        _enum(Visibility, "media_visibility"), default=Visibility.PRIVATE
    )

    title: Mapped[str] = mapped_column(String(200))
    artist: Mapped[str | None] = mapped_column(String(200))
    album: Mapped[str | None] = mapped_column(String(200))
    duration_seconds: Mapped[float | None]
    error: Mapped[str | None] = mapped_column(Text)
    # Avance de la conversión, de 0 a 100.
    progress: Mapped[int] = mapped_column(default=0, server_default="0")

    license: Mapped[License | None] = mapped_column(_enum(License, "media_license"))
    license_author: Mapped[str | None] = mapped_column(String(200))
    license_source_url: Mapped[str | None] = mapped_column(String(500))
    allows_commercial_use: Mapped[bool | None]
    description: Mapped[str | None] = mapped_column(String(2000))
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Lo que se le explica a quien lo subió cuando se da de baja.
    removal_reason: Mapped[str | None] = mapped_column(String(500))

    # Texto común o LRC, que dice en qué momento va cada línea. Se lee solo al pedirla.
    lyrics: Mapped[str | None] = mapped_column(Text, deferred=True)
    has_lyrics: Mapped[bool] = column_property(lyrics.is_not(None))

    # Los golpes de la música en JSON. None si falta buscarlos; vacío si no tiene un ritmo claro.
    rhythm: Mapped[str | None] = mapped_column(Text, deferred=True)
    has_rhythm: Mapped[bool] = column_property(func.coalesce(rhythm, "") != "")

    source_name: Mapped[str] = mapped_column(String(255))
    source_type: Mapped[str] = mapped_column(String(100))
    source_key: Mapped[str | None] = mapped_column(String(300))
    source_bytes: Mapped[int] = mapped_column(BigInteger)
    cover_key: Mapped[str | None] = mapped_column(String(300))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    renditions: Mapped[list[Rendition]] = relationship(cascade="all, delete-orphan")
    owner: Mapped[User] = relationship()


class Rendition(Base):
    """Una versión lista para reproducir."""

    __tablename__ = "renditions"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    item_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("media_items.id", ondelete="CASCADE"), index=True
    )
    kind: Mapped[RenditionKind] = mapped_column(_enum(RenditionKind, "rendition_kind"))
    key: Mapped[str] = mapped_column(String(300))
    content_type: Mapped[str] = mapped_column(String(100))
    size_bytes: Mapped[int] = mapped_column(BigInteger)
    # Solo para HLS. "name" es la calidad ("720") o "audio".
    name: Mapped[str | None] = mapped_column(String(20))
    width: Mapped[int | None]
    height: Mapped[int | None]
    bandwidth: Mapped[int | None]
    # Lista de partes que escribe FFmpeg, con FILE_MARK donde va el enlace firmado.
    playlist: Mapped[str | None] = mapped_column(Text)


class PlaybackPosition(Base):
    """Dónde quedó cada persona en cada video. Es por persona para cuando haya contenido público."""

    __tablename__ = "playback_positions"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    item_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("media_items.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    seconds: Mapped[float]
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class Favorite(Base):
    __tablename__ = "favorites"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    item_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("media_items.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Play(Base):
    """Cada vez que alguien escuchó o vio algo. Sirve para el historial y las recomendaciones."""

    __tablename__ = "plays"
    __table_args__ = (Index("ix_plays_user_played", "user_id", "played_at"),)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    item_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("media_items.id", ondelete="CASCADE"), index=True
    )
    played_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Playlist(Base):
    __tablename__ = "playlists"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(100))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    entries: Mapped[list[PlaylistEntry]] = relationship(
        cascade="all, delete-orphan", order_by="PlaylistEntry.position"
    )


class PlaylistEntry(Base):
    __tablename__ = "playlist_entries"

    playlist_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("playlists.id", ondelete="CASCADE"), primary_key=True
    )
    item_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("media_items.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    position: Mapped[int]


class Job(Base):
    """Cola de conversión en la misma base: no hace falta Redis."""

    __tablename__ = "jobs"
    __table_args__ = (Index("ix_jobs_status_run_after", "status", "run_after"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    item_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("media_items.id", ondelete="CASCADE"), index=True
    )
    status: Mapped[JobStatus] = mapped_column(
        _enum(JobStatus, "job_status"), default=JobStatus.QUEUED
    )
    attempts: Mapped[int] = mapped_column(default=0)
    run_after: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    # Última señal de vida del proceso que lo está convirtiendo.
    heartbeat_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    error: Mapped[str | None] = mapped_column(Text)


class Follow(Base):
    __tablename__ = "follows"
    __table_args__ = (CheckConstraint("user_id <> channel_id", name="ck_follows_not_self"),)

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    channel_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Report(Base):
    """Denuncia de alguien con cuenta porque algo no respeta las reglas."""

    __tablename__ = "reports"
    __table_args__ = (
        # Una sola denuncia abierta por persona y por publicación.
        Index(
            "ix_reports_one_open",
            "item_id",
            "reporter_id",
            unique=True,
            postgresql_where=text("status = 'open'"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    item_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("media_items.id", ondelete="CASCADE"))
    reporter_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    reason: Mapped[ReportReason] = mapped_column(_enum(ReportReason, "report_reason"))
    details: Mapped[str | None] = mapped_column(String(1000))
    status: Mapped[ReportStatus] = mapped_column(
        _enum(ReportStatus, "report_status"), default=ReportStatus.OPEN
    )
    resolved_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    item: Mapped[MediaItem] = relationship()


class Claim(Base):
    """Reclamo de derechos de autor. Queda guardado aunque se borre lo publicado."""

    __tablename__ = "claims"
    __table_args__ = (Index("ix_claims_uploader_status", "uploader_id", "status"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    item_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("media_items.id", ondelete="SET NULL"), index=True
    )
    uploader_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    item_title: Mapped[str] = mapped_column(String(200))
    claimant_name: Mapped[str] = mapped_column(String(200))
    claimant_email: Mapped[str] = mapped_column(String(254))
    work: Mapped[str] = mapped_column(String(2000))
    work_url: Mapped[str | None] = mapped_column(String(500))
    status: Mapped[ClaimStatus] = mapped_column(
        _enum(ClaimStatus, "claim_status"), default=ClaimStatus.OPEN
    )
    answer: Mapped[str | None] = mapped_column(String(2000))
    answered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    resolved_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    item: Mapped[MediaItem | None] = relationship()


class RateHit(Base):
    """Usos recientes de lo que se puede hacer sin cuenta, para frenar abusos."""

    __tablename__ = "rate_hits"
    __table_args__ = (Index("ix_rate_hits_key_at", "key", "at"),)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    key: Mapped[str] = mapped_column(String(100))
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
