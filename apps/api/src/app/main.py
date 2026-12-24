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

from app import accounts, library, playlists
from app.config import Settings, get_settings
from app.db import get_db
from app.hls import PLAYLIST_TYPE, master_playlist, media_playlist
from app.models import MediaItem, Playlist, RenditionKind, Role, User
from app.schemas import (
    HistoryEntryOut,
    InviteOut,
    LibraryOut,
    LoginIn,
    MediaOut,
    MediaPatch,
    PlaylistIn,
    PlaylistItemIn,
    PlaylistOrderIn,
    PlaylistOut,
    PlayOut,
    PositionIn,
    RegisterIn,
    TokenOut,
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


def session_token(request: Request) -> str | None:
    """La app manda la sesión en una cabecera; la web, en una cookie."""
    scheme, _, token = request.headers.get("authorization", "").partition(" ")
    if scheme.lower() == "bearer" and token:
        return token
    return request.cookies.get(COOKIE)


def current_user(request: Request, db: Db) -> User:
    token = session_token(request)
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


def owned_playlist(playlist_id: uuid.UUID, db: Db, user: CurrentUser) -> Playlist:
    playlist = playlists.get_owned(db, user, playlist_id)
    if playlist is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No encontramos esa lista.")
    return playlist


OwnedPlaylist = Annotated[Playlist, Depends(owned_playlist)]


def _playlist_out(playlist: Playlist) -> PlaylistOut:
    return PlaylistOut(
        id=playlist.id, name=playlist.name, item_ids=[e.item_id for e in playlist.entries]
    )


def _media_out(
    item: MediaItem, storage: Storage, position: float = 0, favorite: bool = False
) -> MediaOut:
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
        favorite=favorite,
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


def _login(body: LoginIn, request: Request, db: Session, config: Settings) -> User:
    ip = request.client.host if request.client else "desconocida"
    try:
        user = accounts.login(db, config, email=body.email, password=body.password, ip=ip)
    except accounts.TooManyAttemptsError as error:
        raise HTTPException(429, str(error)) from error
    if user is None:
        raise HTTPException(401, "El email o la contraseña no coinciden.")
    return user


@app.post("/api/auth/login")
def login(body: LoginIn, request: Request, response: Response, db: Db, config: Config) -> UserOut:
    user = _login(body, request, db, config)
    _set_cookie(response, accounts.start_session(db, config, user))
    return UserOut.model_validate(user)


@app.post("/api/auth/token")
def login_from_app(body: LoginIn, request: Request, db: Db, config: Config) -> TokenOut:
    """Para la app del teléfono, que guarda la sesión en el almacén seguro del sistema."""
    user = _login(body, request, db, config)
    return TokenOut(
        token=accounts.start_session(db, config, user), user=UserOut.model_validate(user)
    )


@app.post("/api/auth/logout", status_code=204)
def logout(request: Request, response: Response, db: Db) -> None:
    if token := session_token(request):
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
    favorites = library.favorites(db, user)
    return LibraryOut(
        items=[
            _media_out(item, storage, positions.get(item.id, 0), item.id in favorites)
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
def finish_upload(item: OwnedItem, db: Db, storage: Files) -> None:
    try:
        library.finish_upload(db, storage, item)
    except library.LibraryError as error:
        raise HTTPException(409, str(error)) from error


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


@app.put("/api/media/{item_id}/favorite", status_code=204)
def add_favorite(item: OwnedItem, db: Db, user: CurrentUser) -> None:
    library.set_favorite(db, user, item, True)


@app.delete("/api/media/{item_id}/favorite", status_code=204)
def remove_favorite(item: OwnedItem, db: Db, user: CurrentUser) -> None:
    library.set_favorite(db, user, item, False)


@app.post("/api/media/{item_id}/plays", status_code=204)
def add_play(item: OwnedItem, db: Db, user: CurrentUser) -> None:
    library.add_play(db, user, item)


@app.patch("/api/media/{item_id}", status_code=204)
def edit_media(body: MediaPatch, item: OwnedItem, db: Db) -> None:
    changes = body.model_dump(exclude_unset=True)
    if changes.get("title"):
        item.title = changes["title"]
    if "artist" in changes:
        item.artist = changes["artist"] or None
    if "album" in changes:
        item.album = changes["album"] or None
    db.commit()


@app.delete("/api/media/{item_id}", status_code=204)
def delete_media(item: OwnedItem, db: Db, storage: Files) -> None:
    library.delete_item(db, storage, item)


# --- Historial ---


@app.get("/api/history")
def history(db: Db, user: CurrentUser) -> list[HistoryEntryOut]:
    return [
        HistoryEntryOut(item_id=item_id, played_at=played_at)
        for item_id, played_at in library.history(db, user)
    ]


@app.delete("/api/history", status_code=204)
def clear_history(db: Db, user: CurrentUser) -> None:
    library.clear_history(db, user)


# --- Listas ---


@app.get("/api/playlists")
def list_playlists(db: Db, user: CurrentUser) -> list[PlaylistOut]:
    return [_playlist_out(playlist) for playlist in playlists.list_owned(db, user)]


@app.post("/api/playlists", status_code=201)
def create_playlist(body: PlaylistIn, db: Db, user: CurrentUser) -> PlaylistOut:
    try:
        return _playlist_out(playlists.create(db, user, body.name))
    except playlists.PlaylistError as error:
        raise HTTPException(409, str(error)) from error


@app.patch("/api/playlists/{playlist_id}", status_code=204)
def rename_playlist(body: PlaylistIn, playlist: OwnedPlaylist, db: Db) -> None:
    playlist.name = body.name
    db.commit()


@app.delete("/api/playlists/{playlist_id}", status_code=204)
def delete_playlist(playlist: OwnedPlaylist, db: Db) -> None:
    db.delete(playlist)
    db.commit()


@app.post("/api/playlists/{playlist_id}/items", status_code=204)
def add_to_playlist(
    body: PlaylistItemIn, playlist: OwnedPlaylist, db: Db, user: CurrentUser
) -> None:
    if library.get_owned(db, user, body.item_id) is None:
        raise HTTPException(404, "No lo encontramos. Puede que ya no exista.")
    try:
        playlists.add(db, playlist, body.item_id)
    except playlists.PlaylistError as error:
        raise HTTPException(409, str(error)) from error


@app.delete("/api/playlists/{playlist_id}/items/{item_id}", status_code=204)
def remove_from_playlist(item_id: uuid.UUID, playlist: OwnedPlaylist, db: Db) -> None:
    playlists.remove(db, playlist, item_id)


@app.put("/api/playlists/{playlist_id}/order", status_code=204)
def reorder_playlist(body: PlaylistOrderIn, playlist: OwnedPlaylist, db: Db) -> None:
    try:
        playlists.reorder(db, playlist, body.item_ids)
    except playlists.PlaylistError as error:
        raise HTTPException(409, str(error)) from error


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
