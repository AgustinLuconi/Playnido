"""Listas HLS. FFmpeg deja cada calidad en un solo archivo y la lista dice qué parte pedir.

Así, para una reproducción alcanza con firmar un enlace por calidad, y no uno por cada parte.
"""

from __future__ import annotations

from collections.abc import Sequence

from app.models import Rendition

PLAYLIST_TYPE = "application/vnd.apple.mpegurl"
FILE_MARK = "{archivo}"
# Coincide con el perfil "main" y nivel 4.0 que usa converter.py.
VIDEO_CODEC = "avc1.4d4028"
AUDIO_CODEC = "mp4a.40.2"


def with_file_mark(playlist: str, filename: str) -> str:
    """Cambia el nombre del archivo por una marca, para guardar la lista en la base."""
    lines = [
        FILE_MARK if line == filename else line.replace(f'URI="{filename}"', f'URI="{FILE_MARK}"')
        for line in playlist.splitlines()
    ]
    return "\n".join(lines) + "\n"


def media_playlist(rendition: Rendition, url: str) -> str:
    return (rendition.playlist or "").replace(FILE_MARK, url)


def master_playlist(videos: Sequence[Rendition], audios: Sequence[Rendition]) -> str:
    lines = ["#EXTM3U", "#EXT-X-VERSION:7", "#EXT-X-INDEPENDENT-SEGMENTS"]
    codecs, group, audio_bandwidth = VIDEO_CODEC, "", 0
    if audios:
        audio = audios[0]
        lines.append(
            '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio",NAME="Audio",DEFAULT=YES,AUTOSELECT=YES,'
            f'CHANNELS="2",URI="{audio.name}.m3u8"'
        )
        codecs, group = f"{VIDEO_CODEC},{AUDIO_CODEC}", ',AUDIO="audio"'
        audio_bandwidth = audio.bandwidth or 0
    for video in videos:
        bandwidth = (video.bandwidth or 0) + audio_bandwidth
        lines.append(
            f"#EXT-X-STREAM-INF:BANDWIDTH={bandwidth},RESOLUTION={video.width}x{video.height},"
            f'CODECS="{codecs}"{group}'
        )
        lines.append(f"{video.name}.m3u8")
    return "\n".join(lines) + "\n"
