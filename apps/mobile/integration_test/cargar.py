"""Sube a un servidor de prueba temas y un video hechos con FFmpeg, y espera a que estén.

Los de la cuenta de prueba quedan privados. Otra cuenta, la de Eva, publica uno.
"""

import json
import os
import subprocess
import tempfile
import time
import urllib.request
from urllib.parse import parse_qs, urlsplit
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


def enter(email: str) -> None:
    login = {"email": email, "password": os.environ["E2E_PASSWORD"]}
    headers.clear()
    headers["Authorization"] = f"Bearer {request('POST', '/api/auth/token', login)['token']}"


def song(folder: str, name: str, tone: int, *cover: str) -> None:
    path = Path(folder, f"{name}.mp3")
    # Un golpe cada medio segundo, para que tenga ritmo.
    sound = f"aevalsrc='sin(2*PI*{tone}*t)*exp(-6*mod(t,0.5))':d=180"
    ffmpeg("-f", "lavfi", "-i", sound, *cover,
           "-metadata", f"title={name}", "-metadata", "artist=Prueba", str(path))
    upload(path)


def wait_until_ready() -> list[dict[str, str]]:
    for _ in range(120):
        items = request("GET", "/api/media")["items"]
        states = {item["title"]: item["status"] for item in items}
        if set(states.values()) == {"ready"}:
            songs = [item for item in items if item["kind"] == "audio"]
            if not all(item["has_rhythm"] for item in songs):
                raise SystemExit("No se encontró el ritmo de los temas.")
            print("Listo:", ", ".join(states))
            return items
        if "failed" in states.values():
            raise SystemExit(f"Algo no se pudo convertir: {states}")
        time.sleep(2)
    raise SystemExit(f"No terminó a tiempo: {states}")


enter(os.environ["E2E_EMAIL"])
invite = parse_qs(urlsplit(request("POST", "/api/invites")["url"]).query)["invitacion"][0]

with tempfile.TemporaryDirectory() as folder:
    # La biblioteca muestra primero lo más nuevo.
    picture = Path(folder, "tapa.jpg")
    ffmpeg("-f", "lavfi", "-i", "mandelbrot=size=600x600", "-frames:v", "1", str(picture))
    song(folder, "Segundo tema", 440, "-i", str(picture), "-map", "0:a", "-map", "1:v",
         "-c:v", "copy", "-disposition:v", "attached_pic")
    song(folder, "Primer tema", 330)
    video = Path(folder, "Un video.mp4")
    ffmpeg("-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=24:duration=180",
           "-f", "lavfi", "-i", "sine=frequency=220:duration=180",
           "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac",
           str(video))
    upload(video)

    wait_until_ready()

    request("POST", "/api/auth/register", {
        "invite": invite, "accepts_terms": True, "name": "Eva", "email": "eva@test.com",
        "password": os.environ["E2E_PASSWORD"],
    })
    enter("eva@test.com")
    request("PUT", "/api/channel", {"handle": "eva", "name": "Eva de Uco", "bio": "Valses."})
    song(folder, "Vals de Eva", 392)
    vals = wait_until_ready()[0]["id"]
    request("PUT", f"/api/media/{vals}/lyrics", {
        "text": "[00:00.00]El vals de Eva\n[01:00.00]da vueltas en el patio\n[02:00.00]y vuelve",
    })
    request("PUT", f"/api/media/{vals}/publication", {
        "visibility": "public", "license": "own", "has_rights": True,
    })
