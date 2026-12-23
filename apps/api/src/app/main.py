from __future__ import annotations

import uuid
from typing import Annotated
from urllib.parse import urlsplit

from fastapi import Depends, FastAPI, HTTPException, Request, Response, status
from fastapi.responses import FileResponse, JSONResponse
from sqlalchemy import text
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool
from starlette.middleware.base import RequestResponseEndpoint

from app import accounts, library
from app.config import Settings, get_settings
from app.db import get_db
from app.hls import PLAYLIST_TYPE, master_playlist, media_playlist
from app.models import MediaItem, RenditionKind, Role, User
from app.schemas import (
    InviteOut,
    LibraryOut,
    LoginIn,
    MediaOut,
    MediaPatch,
    PlayOut,
    PositionIn,
    RegisterIn,
    UploadIn,
    UploadOut,
    UserOut,
)
from app.storage import LocalStorage, Storage, get_storage

COOKIE = "session"

settings = get_settings()
app = FastAPI(
    title="API de video y música",
    docs_url=None if settings.environment == "production" else "/docs",
    redoc_url=None,
    openapi_url=None if settings.environment == "production" else "/openapi.json",
)

Db = Annotated[Session, Depends(get_db)]
Config = Annotated[Settings, Depends(get_settings)]
Files = Annotated[Storage, Depends(get_storage)]


@app.middleware("http")
async def protect(request: Request, call_next: RequestResponseEndpoint) -> Response:
    """Corta pedidos que otro sitio quiera hacer con la cookie del usuario."""
    origin = request.headers.get("origin")
    if request.method not in ("GET", "HEAD", "OPTIONS") and origin:
        allowed = {settings.web_url.rstrip("/"), *settings.allowed_origins}
        if origin not in allowed and urlsplit(origin).netloc != request.headers.get("host"):
            return JSONResponse({"detail": "Origen no permitido."}, status_code=403)
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    if request.url.path.startswith("/api/") and "cache-control" not in response.headers:
        response.headers["Cache-Control"] = "no-store"
    return response


def current_user(request: Request, db: Db) -> User:
    token = request.cookies.get(COOKIE)
    user = accounts.user_for_token(db, token) if token else None
    if user is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Iniciá sesión para seguir.")
    return user


CurrentUser = Annotated[User, Depends(current_user)]


def admin_user(user: CurrentUser) -> User:
    if user.role != Role.ADMIN:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Solo para administradores.")
    return user


def owned_item(item_id: uuid.UUID, db: Db, user: CurrentUser) -> MediaItem:
    item = library.get_owned(db, user, item_id)
    if item is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No lo encontramos. Puede que ya no exista.")
    return item


OwnedItem = Annotated[MediaItem, Depends(owned_item)]


def _set_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        COOKIE,
        token,
        max_age=settings.session_days * 86400,
        httponly=True,
        secure=settings.secure_cookies,
        samesite="lax",
        path="/",
    )


def _media_out(item: MediaItem, storage: Storage, position: float = 0) -> MediaOut:
    return MediaOut(
        id=item.id,
        kind=item.kind,
        title=item.title,
        artist=item.artist,
        album=item.album,
        duration_seconds=item.duration_seconds,
        status=item.status,
        progress=item.progress,
        position_seconds=position,
        visibility=item.visibility,
        error=item.error,
        cover_url=storage.play_url(item.cover_key, "image/jpeg") if item.cover_key else None,
        created_at=item.created_at,
    )


@app.get("/health")
def health(db: Db) -> dict[str, str]:
    db.execute(text("SELECT 1"))
    return {"status": "ok"}


# --- Cuentas ---


@app.post("/api/auth/register", status_code=201)
def register(body: RegisterIn, response: Response, db: Db, config: Config) -> UserOut:
    try:
        user = accounts.register(
            db, code=body.invite, email=body.email, name=body.name, password=body.password
        )
    except accounts.AccountError as error:
        raise HTTPException(400, str(error)) from error
    _set_cookie(response, accounts.start_session(db, config, user))
    return UserOut.model_validate(user)


@app.post("/api/auth/login")
def login(body: LoginIn, request: Request, response: Response, db: Db, config: Config) -> UserOut:
    ip = request.client.host if request.client else "desconocida"
    try:
        user = accounts.login(db, config, email=body.email, password=body.password, ip=ip)
    except accounts.TooManyAttemptsError as error:
        raise HTTPException(429, str(error)) from error
    if user is None:
        raise HTTPException(401, "El email o la contraseña no coinciden.")
    _set_cookie(response, accounts.start_session(db, config, user))
    return UserOut.model_validate(user)


@app.post("/api/auth/logout", status_code=204)
def logout(request: Request, response: Response, db: Db) -> None:
    if token := request.cookies.get(COOKIE):
        accounts.end_session(db, token)
    response.delete_cookie(COOKIE, path="/")


@app.get("/api/auth/me")
def me(user: CurrentUser) -> UserOut:
    return UserOut.model_validate(user)


@app.post("/api/invites", status_code=201)
def create_invite(db: Db, config: Config, admin: Annotated[User, Depends(admin_user)]) -> InviteOut:
    url, invite = accounts.create_invite(db, config, admin.id)
    return InviteOut(url=url, expires_at=invite.expires_at)


# --- Biblioteca ---


@app.get("/api/media")
def list_media(db: Db, storage: Files, config: Config, user: CurrentUser) -> LibraryOut:
    positions = library.positions(db, user)
    return LibraryOut(
        items=[
            _media_out(item, storage, positions.get(item.id, 0))
            for item in library.list_items(db, user)
        ],
        used_bytes=library.used_bytes(db, user.id),
        quota_bytes=config.user_quota_mb * library.MB,
    )


@app.post("/api/media", status_code=201)
def start_upload(
    body: UploadIn, db: Db, storage: Files, config: Config, user: CurrentUser
) -> UploadOut:
    try:
        item, target = library.start_upload(
            db, storage, config, user, filename=body.filename, size=body.size
        )
    except library.LibraryError as error:
        raise HTTPException(400, str(error)) from error
    return UploadOut(id=item.id, url=target.url, headers=target.headers)


@app.post("/api/media/{item_id}/complete", status_code=202)
def finish_upload(item: OwnedItem, db: Db, storage: Files) -> MediaOut:
    try:
        library.finish_upload(db, storage, item)
    except library.LibraryError as error:
        raise HTTPException(409, str(error)) from error
    return _media_out(item, storage)


@app.get("/api/media/{item_id}/play")
def play(item: OwnedItem, storage: Files) -> PlayOut:
    if files := library.renditions(item, RenditionKind.AUDIO):
        return PlayOut(type="file", url=storage.play_url(files[0].key, files[0].content_type))
    if library.renditions(item, RenditionKind.HLS_VIDEO):
        folder = f"/api/media/{item.id}/hls"
        has_audio = library.renditions(item, RenditionKind.HLS_AUDIO)
        return PlayOut(
            type="hls",
            url=f"{folder}/master.m3u8",
            audio_url=f"{folder}/audio.m3u8" if has_audio else None,
        )
    raise HTTPException(409, "Todavía no está listo.")


@app.get("/api/media/{item_id}/hls/{name}.m3u8")
def hls_playlist(name: str, item: OwnedItem, storage: Files) -> Response:
    videos = library.renditions(item, RenditionKind.HLS_VIDEO)
    audios = library.renditions(item, RenditionKind.HLS_AUDIO)
    if name == "master" and videos:
        content = master_playlist(videos, audios)
    else:
        found = next((r for r in videos + audios if r.name == name), None)
        if found is None:
            raise HTTPException(404)
        content = media_playlist(found, storage.play_url(found.key, found.content_type))
    return Response(content, media_type=PLAYLIST_TYPE)


@app.put("/api/media/{item_id}/position", status_code=204)
def save_position(body: PositionIn, item: OwnedItem, db: Db, user: CurrentUser) -> None:
    library.save_position(db, user, item, body.seconds)


@app.patch("/api/media/{item_id}")
def edit_media(body: MediaPatch, item: OwnedItem, db: Db, storage: Files) -> MediaOut:
    changes = body.model_dump(exclude_unset=True)
    if changes.get("title"):
        item.title = changes["title"]
    if "artist" in changes:
        item.artist = changes["artist"] or None
    if "album" in changes:
        item.album = changes["album"] or None
    db.commit()
    return _media_out(item, storage)


@app.delete("/api/media/{item_id}", status_code=204)
def delete_media(item: OwnedItem, db: Db, storage: Files) -> None:
    library.delete_item(db, storage, item)


# --- Archivos del almacenamiento local (con R2 estas rutas no se usan) ---


def _local_file(storage: Storage, method: str, key: str, d: str, e: int, s: str) -> LocalStorage:
    if not isinstance(storage, LocalStorage):
        raise HTTPException(404)
    if not storage.check(method, key, d, e, s):
        raise HTTPException(403, "El enlace venció o no es válido.")
    return storage


@app.put("/api/files/{key:path}", status_code=204)
async def put_file(key: str, d: str, e: int, s: str, request: Request, storage: Files) -> Response:
    local = _local_file(storage, "PUT", key, d, e, s)
    limit = int(d)
    path = local.path(key)
    path.parent.mkdir(parents=True, exist_ok=True)
    partial = path.with_name(f"{path.name}.{uuid.uuid4().hex}.part")
    received = 0
    try:
        with partial.open("wb") as file:
            async for chunk in request.stream():
                received += len(chunk)
                if received > limit:
                    raise HTTPException(413, "El archivo es más grande que lo declarado.")
                await run_in_threadpool(file.write, chunk)
        partial.replace(path)
    finally:
        partial.unlink(missing_ok=True)
    return Response(status_code=204)


@app.get("/api/files/{key:path}")
def get_file(key: str, d: str, e: int, s: str, storage: Files) -> FileResponse:
    local = _local_file(storage, "GET", key, d, e, s)
    path = local.path(key)
    if not path.is_file():
        raise HTTPException(404)
    # FileResponse ya responde pedidos por partes (Range), que es lo que usa el reproductor.
    return FileResponse(path, media_type=d, headers={"Cache-Control": "private, max-age=3600"})
