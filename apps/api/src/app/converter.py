"""Lee y convierte los archivos con FFmpeg.

Los archivos los suben usuarios, así que FFmpeg solo puede abrir archivos locales y formatos
de audio conocidos: una lista de reproducción disfrazada podría apuntar a otros archivos.
"""

from __future__ import annotations

import json
import subprocess
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from app.config import Settings

INPUT_FORMATS = "mp3,mov,aac,flac,ogg,wav,aiff,matroska"
# Estos ya se escuchan en cualquier navegador: se copian sin volver a comprimir.
COPY_CODECS = {"mp3": ("audio.mp3", "audio/mpeg"), "aac": ("audio.m4a", "audio/mp4")}


class ConversionError(Exception):
    """El archivo no sirve. El mensaje lo lee el usuario."""


@dataclass(frozen=True)
class AudioInfo:
    codec: str
    duration: float
    has_cover: bool
    title: str | None
    artist: str | None
    album: str | None


@dataclass(frozen=True)
class ConvertedAudio:
    path: Path
    name: str
    content_type: str


def _safe_input(source: Path) -> list[str]:
    return [
        "-protocol_whitelist",
        "file",
        "-format_whitelist",
        INPUT_FORMATS,
        "-i",
        f"file:{source}",
    ]


def _run(command: list[str], settings: Settings) -> bytes:
    try:
        result = subprocess.run(
            command, capture_output=True, timeout=settings.convert_timeout_seconds, check=False
        )
    except subprocess.TimeoutExpired as error:
        raise ConversionError("La conversión tardó demasiado.") from error
    if result.returncode != 0:
        raise ConversionError("No pudimos leer el archivo. Puede estar dañado.")
    return result.stdout


def _tag(tags: dict[str, Any], name: str) -> str | None:
    value = str(tags.get(name) or "").replace("\x00", "").strip()
    return value[:200] or None


def probe(source: Path, settings: Settings) -> AudioInfo:
    output = _run(
        [
            settings.ffprobe_path,
            "-v",
            "error",
            "-show_format",
            "-show_streams",
            "-of",
            "json",
            *_safe_input(source),
        ],
        settings,
    )
    data = json.loads(output)
    streams: list[dict[str, Any]] = data.get("streams", [])
    audio = next((s for s in streams if s.get("codec_type") == "audio"), None)
    if audio is None:
        raise ConversionError("El archivo no tiene audio.")
    duration = float(data["format"].get("duration") or audio.get("duration") or 0)
    if duration <= 0:
        raise ConversionError("No pudimos leer la duración del archivo.")
    # Ogg guarda las etiquetas en la pista; el resto, en el archivo.
    raw_tags = {**(audio.get("tags") or {}), **(data["format"].get("tags") or {})}
    tags = {str(k).lower(): v for k, v in raw_tags.items()}
    return AudioInfo(
        codec=str(audio.get("codec_name")),
        duration=duration,
        has_cover=any(s.get("disposition", {}).get("attached_pic") for s in streams),
        title=_tag(tags, "title"),
        artist=_tag(tags, "artist"),
        album=_tag(tags, "album"),
    )


def convert_audio(
    source: Path, info: AudioInfo, folder: Path, settings: Settings
) -> ConvertedAudio:
    if info.codec in COPY_CODECS:
        name, content_type = COPY_CODECS[info.codec]
        codec = ["-c:a", "copy"]
    else:
        name, content_type = "audio.m4a", "audio/mp4"
        codec = ["-c:a", "aac", "-b:a", f"{settings.audio_bitrate_kbps}k", "-ac", "2"]
    # faststart: deja el índice al principio para empezar a sonar sin bajar todo.
    extra = ["-movflags", "+faststart"] if name.endswith(".m4a") else []
    target = folder / name
    _run(
        [settings.ffmpeg_path, "-v", "error", "-nostdin", "-y", *_safe_input(source)]
        + ["-map", "0:a:0", "-map_metadata", "-1", *codec, *extra, str(target)],
        settings,
    )
    return ConvertedAudio(target, name, content_type)


def extract_cover(source: Path, folder: Path, settings: Settings) -> Path | None:
    target = folder / "cover.jpg"
    scale = "scale='min(640,iw)':'min(640,ih)':force_original_aspect_ratio=decrease"
    try:
        _run(
            [settings.ffmpeg_path, "-v", "error", "-nostdin", "-y", *_safe_input(source)]
            + ["-map", "0:v:0", "-frames:v", "1", "-vf", scale, "-q:v", "3", str(target)],
            settings,
        )
    except ConversionError:
        return None  # Una tapa rota no tiene que frenar el tema.
    return target if target.is_file() else None
