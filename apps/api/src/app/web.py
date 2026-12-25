"""Sirve la web ya armada desde la API, para tener todo en un solo servicio gratuito."""

from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from starlette.middleware.gzip import GZipMiddleware


def serve_web(app: FastAPI, folder: str) -> None:
    root = Path(folder).resolve()
    index = root / "index.html"
    if not index.is_file():
        raise RuntimeError(f"No está la web en {root}")
    app.add_middleware(GZipMiddleware, minimum_size=1000)

    @app.api_route("/{path:path}", methods=["GET", "HEAD"], include_in_schema=False)
    def web(path: str) -> FileResponse:
        if path == "api" or path.startswith("api/"):
            raise HTTPException(404)
        file = (root / path).resolve()
        if file.is_file() and file.is_relative_to(root):
            # Vite le pone al nombre una marca del contenido: si cambia, cambia el nombre.
            forever = path.startswith("assets/")
            cache = "public, max-age=31536000, immutable" if forever else "no-cache"
            return FileResponse(file, headers={"Cache-Control": cache})
        return FileResponse(index, headers={"Cache-Control": "no-cache"})
