"""Sube a un servidor de prueba dos temas y un video hechos con FFmpeg, y espera a que estén."""

import json
import os
import subprocess
import tempfile
import time
import urllib.request
from pathlib import Path

SERVER = os.environ.get("E2E_BASE_URL", "http://localhost:8080")
headers: dict[str, str] = {}


def request(method: str, path: str, body: object = None) -> object:
    data = body if isinstance(body, bytes) else None if body is None else json.dumps(body).encode()
    call = urllib.request.Request(SERVER + path, data, headers, method=method)  # noqa: S310
    if body is not None:
        call.add_header("Content-Type", "application/json")
    with urllib.request.urlopen(call, timeout=60) as response:  # noqa: S310
        text = response.read()
    return json.loads(text) if text else None


def upload(path: Path) -> None:
    target = request("POST", "/api/media", {"filename": path.name, "size": path.stat().st_size})
    call = urllib.request.Request(  # noqa: S310
        SERVER + target["url"], path.read_bytes(), target["headers"], method="PUT"
    )
    urllib.request.urlopen(call, timeout=120).close()  # noqa: S310
    request("POST", f"/api/media/{target['id']}/complete")


def ffmpeg(*arguments: str) -> None:
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", *arguments], check=True)


login = {"email": os.environ["E2E_EMAIL"], "password": os.environ["E2E_PASSWORD"]}
headers["Authorization"] = f"Bearer {request('POST', '/api/auth/token', login)['token']}"

with tempfile.TemporaryDirectory() as folder:
    # La biblioteca muestra primero lo más nuevo.
    for name, tone in (("Segundo tema", 440), ("Primer tema", 330)):
        path = Path(folder, f"{name}.mp3")
        ffmpeg("-f", "lavfi", "-i", f"sine=frequency={tone}:duration=180",
               "-metadata", f"title={name}", "-metadata", "artist=Prueba", str(path))
        upload(path)
    video = Path(folder, "Un video.mp4")
    ffmpeg("-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=24:duration=180",
           "-f", "lavfi", "-i", "sine=frequency=220:duration=180",
           "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac",
           str(video))
    upload(video)

for _ in range(120):
    states = {item["title"]: item["status"] for item in request("GET", "/api/media")["items"]}
    if set(states.values()) == {"ready"}:
        print("Listo:", ", ".join(states))
        break
    if "failed" in states.values():
        raise SystemExit(f"Algo no se pudo convertir: {states}")
    time.sleep(2)
else:
    raise SystemExit(f"No terminó a tiempo: {states}")
