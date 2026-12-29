from __future__ import annotations

from functools import lru_cache
from typing import Literal

from pydantic import SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

DEV_SECRET = "solo-para-desarrollo-cambiar-en-produccion"  # noqa: S105


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_prefix="APP_", extra="ignore")

    environment: Literal["development", "test", "production"] = "development"
    database_url: str = "postgresql+psycopg://media:media@localhost:5432/media"

    # Firma los enlaces temporales del almacenamiento local.
    secret_key: SecretStr = SecretStr(DEV_SECRET)

    # Dirección de la web: arma los enlaces de invitación y se acepta como origen.
    web_url: str = "http://localhost:5173"
    # Otros orígenes que pueden mandar cambios con la cookie de sesión.
    allowed_origins: list[str] = []

    # Con esto apagado, solo se registra quien tiene una invitación.
    open_registration: bool = False
    # Adónde escribir por reclamos y privacidad. Aparece en los términos.
    contact_email: str = ""

    # La web ya armada, para que la API la sirva cuando todo va en un solo servicio.
    web_dir: str = ""
    # Convierte la música en el mismo proceso de la API. Los videos necesitan `media worker`.
    convert_audio_in_api: bool = False
    # Encabezado donde el proxy de adelante pone la dirección real de quien pide.
    client_ip_header: str = ""

    session_days: int = 30
    invite_days: int = 7
    login_window_minutes: int = 15
    login_max_failures: int = 5
    login_max_failures_per_ip: int = 30

    # Almacenamiento: "local" (carpeta en disco) o "s3" (Cloudflare R2, MinIO, etc.).
    storage: Literal["local", "s3"] = "local"
    storage_dir: str = "storage"
    s3_endpoint_url: str | None = None
    s3_region: str = "auto"
    s3_bucket: str = ""
    s3_access_key_id: str = ""
    s3_secret_access_key: SecretStr = SecretStr("")

    upload_url_minutes: int = 60
    play_url_minutes: int = 360
    max_audio_mb: int = 200
    max_video_mb: int = 1024
    # Espacio por usuario. 10 GB es lo que R2 da gratis en total.
    user_quota_mb: int = 2048
    # Tope entre todas las cuentas, para no pasarse de lo gratis. 0 es sin tope.
    total_storage_mb: int = 0
    max_uploads_per_day: int = 50
    max_cover_mb: int = 10
    max_covers_per_hour: int = 60

    # Con esta cantidad de reclamos aceptados, la cuenta no puede publicar más.
    max_strikes: int = 3
    # Por persona, o por dirección de internet si no tiene cuenta.
    max_registrations_per_hour: int = 5
    max_claims_per_hour: int = 5
    max_reports_per_hour: int = 20

    ffmpeg_path: str = "ffmpeg"
    ffprobe_path: str = "ffprobe"
    audio_timeout_seconds: int = 900
    video_timeout_seconds: int = 4 * 3600
    # Sin señales por este tiempo, otro proceso retoma el trabajo.
    job_stale_minutes: int = 30
    audio_bitrate_kbps: int = 256
    job_max_attempts: int = 3

    @property
    def secure_cookies(self) -> bool:
        return self.environment == "production"

    @property
    def sqlalchemy_url(self) -> str:
        """Neon y Render dan la dirección como postgresql://; SQLAlchemy necesita el driver."""
        for prefix in ("postgresql://", "postgres://"):
            if self.database_url.startswith(prefix):
                return "postgresql+psycopg://" + self.database_url.removeprefix(prefix)
        return self.database_url

    @model_validator(mode="after")
    def _check(self) -> Settings:
        secret = self.secret_key.get_secret_value()
        if self.environment == "production" and (secret == DEV_SECRET or len(secret) < 32):
            raise ValueError("En producción APP_SECRET_KEY tiene que tener al menos 32 caracteres")
        if self.storage == "s3" and not (
            self.s3_bucket and self.s3_access_key_id and self.s3_secret_access_key
        ):
            raise ValueError("Con APP_STORAGE=s3 hacen falta el bucket y las dos claves")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
