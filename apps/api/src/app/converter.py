"""Lee y convierte los archivos con FFmpeg.

Los archivos los suben usuarios, así que FFmpeg solo puede abrir archivos locales y formatos
conocidos: una lista de reproducción disfrazada podría apuntar a otros archivos.
"""

from __future__ import annotations

import json
import logging
import subprocess
import tempfile
import threading
from array import array
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from app.config import Settings
from app.hls import with_file_mark

log = logging.getLogger("app.converter")

INPUT_FORMATS = "mp3,mov,aac,flac,ogg,wav,aiff,matroska,avi"
# Estos ya se escuchan en cualquier navegador: se copian sin volver a comprimir.
COPY_CODECS = {"mp3": ("audio.mp3", "audio/mpeg"), "aac": ("audio.m4a", "audio/mp4")}


# Calidades de video por su lado más corto, así un video vertical también es "720".
# Cada una: lado corto y tope de bits por segundo.
QUALITIES = ((720, 2_500_000), (480, 1_000_000))
SEGMENT_SECONDS = 4
HLS_AUDIO_BITRATE = 160_000

Progress = Callable[[float], None]


class ConversionError(Exception):
    """El archivo no sirve. El mensaje lo lee el usuario."""


@dataclass(frozen=True)
class SourceInfo:
    duration: float
    audio_codec: str | None
    # Lado más corto del video; None si el archivo es solo audio.
    video_size: int | None
    has_cover: bool
    title: str | None
    artist: str | None
    album: str | None
    lyrics: str | None


@dataclass(frozen=True)
class HlsTrack:
    """Una pista HLS: un solo archivo más la lista que dice dónde empieza cada parte."""

    name: str
    path: Path
    playlist: str
    bandwidth: int
    width: int | None = None
    height: int | None = None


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
            command, capture_output=True, timeout=settings.audio_timeout_seconds, check=False
        )
    except subprocess.TimeoutExpired as error:
        raise ConversionError("La conversión tardó demasiado.") from error
    if result.returncode != 0:
        raise ConversionError("No pudimos leer el archivo. Puede estar dañado.")
    return result.stdout


def _run_with_progress(
    command: list[str], duration: float, on_progress: Progress, settings: Settings
) -> None:
    """Corre FFmpeg avisando el avance. Si `on_progress` falla, corta la conversión."""
    with (
        tempfile.TemporaryFile() as errors,
        subprocess.Popen(
            [*command, "-progress", "pipe:1", "-nostats"],
            stdout=subprocess.PIPE,
            stderr=errors,
            text=True,
        ) as process,
    ):
        timed_out = threading.Event()

        def stop() -> None:
            timed_out.set()
            process.kill()

        timer = threading.Timer(settings.video_timeout_seconds, stop)
        timer.start()
        try:
            assert process.stdout is not None  # noqa: S101
            for line in process.stdout:
                name, _, value = line.strip().partition("=")
                if name == "out_time_us" and value.isdigit():
                    on_progress(min(1.0, int(value) / 1_000_000 / duration))
            code = process.wait()
        except BaseException:
            process.kill()
            raise
        finally:
            timer.cancel()
        if timed_out.is_set():
            raise ConversionError("La conversión tardó demasiado. Probá con un video más corto.")
        if code != 0:
            errors.seek(0)
            log.warning("FFmpeg falló: %s", errors.read()[-2000:].decode(errors="replace"))
            raise ConversionError("No pudimos leer el archivo. Puede estar dañado.")


LYRICS_LIMIT = 20_000


def _lyrics(tags: dict[str, Any]) -> str | None:
    """La letra que traen algunos archivos. El nombre cambia según el formato y el idioma."""
    for name, value in sorted(tags.items()):
        if name.split("-")[0] in ("lyrics", "unsyncedlyrics", "syncedlyrics"):
            text = str(value).replace("\x00", "").replace("\r\n", "\n").replace("\r", "\n").strip()
            if text:
                return text[:LYRICS_LIMIT]
    return None


def _tag(tags: dict[str, Any], name: str) -> str | None:
    value = str(tags.get(name) or "").replace("\x00", "").strip()
    return value[:200] or None


def _probe_json(target: list[str], settings: Settings) -> dict[str, Any]:
    command = [settings.ffprobe_path, "-v", "error", "-show_format", "-show_streams"]
    data: dict[str, Any] = json.loads(_run([*command, "-of", "json", *target], settings))
    return data


def _is_cover(stream: dict[str, Any]) -> bool:
    return bool(stream.get("disposition", {}).get("attached_pic"))


def probe(source: Path, settings: Settings) -> SourceInfo:
    data = _probe_json(_safe_input(source), settings)
    streams: list[dict[str, Any]] = data.get("streams", [])
    audio = next((s for s in streams if s.get("codec_type") == "audio"), None)
    video = next((s for s in streams if s.get("codec_type") == "video" and not _is_cover(s)), None)
    main = video or audio
    if main is None:
        raise ConversionError("El archivo no tiene audio ni video.")
    duration = float(data["format"].get("duration") or main.get("duration") or 0)
    if duration <= 0:
        raise ConversionError("No pudimos leer la duración del archivo.")
    # Ogg guarda las etiquetas en la pista; el resto, en el archivo.
    raw_tags = {**((audio or {}).get("tags") or {}), **(data["format"].get("tags") or {})}
    tags = {str(k).lower(): v for k, v in raw_tags.items()}
    return SourceInfo(
        duration=duration,
        audio_codec=str(audio.get("codec_name")) if audio else None,
        video_size=min(int(video["width"]), int(video["height"])) if video else None,
        has_cover=any(_is_cover(s) for s in streams),
        title=_tag(tags, "title"),
        artist=_tag(tags, "artist"),
        album=_tag(tags, "album"),
        lyrics=_lyrics(tags),
    )


def convert_audio(
    source: Path, info: SourceInfo, folder: Path, settings: Settings
) -> ConvertedAudio:
    if info.audio_codec in COPY_CODECS:
        name, content_type = COPY_CODECS[info.audio_codec]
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


def _qualities(size: int) -> list[tuple[int, int]]:
    """Las calidades que no agrandan el video. Uno muy chico queda en su tamaño."""
    fitting = [(side, rate) for side, rate in QUALITIES if side <= size]
    return fitting or [(max(2, size // 2 * 2), QUALITIES[-1][1])]


def convert_video(
    source: Path, info: SourceInfo, folder: Path, settings: Settings, on_progress: Progress
) -> list[HlsTrack]:
    """Genera las calidades y el sonido por separado, leyendo el original una sola vez."""
    assert info.video_size is not None  # noqa: S101
    qualities = _qualities(info.video_size)
    splits = "".join(f"[in{side}]" for side, _ in qualities)
    filters = [f"[0:v:0]split={len(qualities)}{splits}"]
    for side, _ in qualities:
        scale = f"scale=w='if(gt(iw,ih),-2,{side})':h='if(gt(iw,ih),{side},-2)'"
        filters.append(f"[in{side}]{scale},setsar=1,format=yuv420p[out{side}]")

    hls = ["-f", "hls", "-hls_time", str(SEGMENT_SECONDS), "-hls_playlist_type", "vod"]
    hls += ["-hls_segment_type", "fmp4", "-hls_flags", "single_file"]
    command = [settings.ffmpeg_path, "-v", "error", "-nostdin", "-y", *_safe_input(source)]
    command += ["-filter_complex", ";".join(filters)]
    for side, rate in qualities:
        command += ["-map", f"[out{side}]", "-map_metadata", "-1", "-map_chapters", "-1"]
        command += ["-c:v", "libx264", "-preset", "veryfast", "-crf", "23"]
        command += ["-maxrate", str(rate), "-bufsize", str(rate * 2), "-fpsmax", "30"]
        command += ["-profile:v", "main", "-level:v", "4.0"]
        # Todas las calidades cortan en el mismo punto: se puede cambiar sin saltos.
        command += ["-force_key_frames", f"expr:gte(t,n_forced*{SEGMENT_SECONDS})"]
        command += [*hls, "-hls_segment_filename", str(folder / f"{side}.mp4")]
        command += [str(folder / f"{side}.m3u8")]
    if info.audio_codec:
        command += ["-map", "0:a:0", "-map_metadata", "-1", "-map_chapters", "-1"]
        command += ["-c:a", "aac", "-b:a", str(HLS_AUDIO_BITRATE), "-ac", "2", "-ar", "48000"]
        command += [*hls, "-hls_segment_filename", str(folder / "audio.mp4")]
        command += [str(folder / "audio.m3u8")]
    _run_with_progress(command, info.duration, on_progress, settings)

    tracks = [_track(folder, str(side), rate, settings) for side, rate in qualities]
    if info.audio_codec:
        tracks.append(_track(folder, "audio", HLS_AUDIO_BITRATE, settings))
    return tracks


def _track(folder: Path, name: str, rate: int, settings: Settings) -> HlsTrack:
    path = folder / f"{name}.mp4"
    playlist = with_file_mark((folder / f"{name}.m3u8").read_text(), path.name)
    stream = _probe_json([str(path)], settings)["streams"][0]
    # Los topes son promedios: se deja un margen para los picos.
    return HlsTrack(name, path, playlist, rate * 5 // 4, stream.get("width"), stream.get("height"))


def extract_cover(source: Path, folder: Path, settings: Settings, *, at: float = 0) -> Path | None:
    """La tapa incluida en el archivo o, si es un video, el cuadro del segundo `at`."""
    target = folder / "cover.jpg"
    seek = ["-ss", str(at)] if at else []
    scale = "scale='min(640,iw)':'min(640,ih)':force_original_aspect_ratio=decrease"
    try:
        _run(
            [settings.ffmpeg_path, "-v", "error", "-nostdin", "-y", *seek]
            + [
                *_safe_input(source),
                "-map",
                "0:v:0",
                "-frames:v",
                "1",
                "-vf",
                scale,
                "-q:v",
                "3",
                str(target),
            ],
            settings,
        )
    except ConversionError:
        return None  # Una tapa rota no tiene que frenar la conversión.
    return target if target.is_file() else None


# Cómo empieza cada formato de imagen que se acepta, y con qué lo lee FFmpeg.
_IMAGES = {b"\xff\xd8\xff": "jpeg_pipe", b"\x89PNG\r\n\x1a\n": "png_pipe", b"RIFF": "webp_pipe"}


def make_cover(image: bytes, folder: Path, settings: Settings) -> Path:
    """Una tapa a partir de la imagen que eligió la persona. Siempre queda en JPEG y chica."""
    kind = next((reader for start, reader in _IMAGES.items() if image.startswith(start)), None)
    if kind is None:
        raise ConversionError("Esa imagen no se puede usar. Probá con una JPG, PNG o WEBP.")
    source, target = folder / "imagen", folder / "cover.jpg"
    source.write_bytes(image)
    # Lo transparente queda sobre blanco, que en JPEG si no sale negro.
    scale = (
        "scale='min(640,iw)':'min(640,ih)':force_original_aspect_ratio=decrease,format=rgba,"
        "split[a][b];[a]drawbox=c=white:replace=1:t=fill[c];[c][b]overlay=format=auto"
    )
    quick = settings.model_copy(update={"audio_timeout_seconds": 30})
    try:
        _run(
            [settings.ffmpeg_path, "-v", "error", "-nostdin", "-y"]
            + ["-protocol_whitelist", "file", "-max_pixels", "60000000"]
            + ["-f", kind, "-i", f"file:{source}", "-frames:v", "1"]
            + ["-filter_complex", scale, "-q:v", "3", str(target)],
            quick,
        )
    except ConversionError as error:
        raise ConversionError("No pudimos leer la imagen. Puede estar dañada.") from error
    return target


def read_levels(source: Path, rate: int, settings: Settings) -> list[array[float]]:
    """Cuánto suenan los graves, los medios y los agudos, `rate` veces por segundo."""
    # Con el valor absoluto suavizado queda el volumen de cada parte.
    level = "aeval=abs(val(0)):c=same,lowpass=f=15"
    filters = [
        "[0:a:0]aformat=channel_layouts=mono,aresample=11025,asplit=3[a][b][c]",
        f"[a]lowpass=f=150,{level}[low]",
        f"[b]highpass=f=150,lowpass=f=2000,{level}[mid]",
        f"[c]highpass=f=2000,{level}[high]",
        "[low][mid][high]join=inputs=3:channel_layout=3.0:map=0.0-FL|1.0-FR|2.0-FC,aresample=1000[out]",
    ]
    data = _run(
        [settings.ffmpeg_path, "-v", "error", "-nostdin", *_safe_input(source)]
        + ["-filter_complex", ";".join(filters), "-map", "[out]", "-f", "f32le", "-"],
        settings,
    )
    samples = array("f")
    samples.frombytes(data[: len(data) // 12 * 12])
    # Al suavizar, FFmpeg puede pasarse apenas por debajo de cero.
    step = 3 * (1000 // rate)
    return [array("f", (max(0.0, value) for value in samples[band::step])) for band in range(3)]
