from __future__ import annotations

import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Annotated
from urllib.parse import urlsplit

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse, JSONResponse
from sqlalchemy import text
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool
from starlette.middleware.base import RequestResponseEndpoint

from app import (
    accounts,
    channel_routes,
    channels,
    library,
    moderation,
    moderation_routes,
    playlists,
)
from app.config import Settings, get_settings
from app.db import session_factory
from app.deps import (
    COOKIE,
    Config,
    CurrentUser,
    Db,
    Files,
    OwnedItem,
    OwnedPlaylist,
    Viewable,
    admin_user,
    client_ip,
    limit,
    session_token,
    show,
)
from app.hls import PLAYLIST_TYPE, master_playlist, media_playlist
from app.models import Playlist, RenditionKind, User
from app.schemas import (
    ConfigOut,
    HistoryEntryOut,
    InviteOut,
    LibraryOut,
    LoginIn,
    LyricsIn,
    LyricsOut,
    MediaPatch,
    PlaylistIn,
    PlaylistItemIn,
    PlaylistOrderIn,
    PlaylistOut,
    PlayOut,
    PositionIn,
    RegisterIn,
    RhythmOut,
    TokenOut,
    UploadIn,
    UploadOut,
    UserOut,
)
from app.storage import LocalStorage, Storage, get_storage
from app.web import serve_web
from app.worker import AudioWorker

settings = get_settings()


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    app.state.audio_worker = None
    if settings.convert_audio_in_api:
        app.state.audio_worker = AudioWorker(session_factory(), get_storage(), settings)
        app.state.audio_worker.start()
    yield
    if app.state.audio_worker:
        app.state.audio_worker.stop()


app = FastAPI(
    lifespan=lifespan,
    title="API de video y música",
    docs_url=None if settings.environment == "production" else "/docs",
    redoc_url=None,
    openapi_url=None if settings.environment == "production" else "/openapi.json",
)

app.include_router(channel_routes.router)
app.include_router(moderation_routes.router)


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


def _playlist_out(playlist: Playlist) -> PlaylistOut:
    return PlaylistOut(
        id=playlist.id, name=playlist.name, item_ids=[e.item_id for e in playlist.entries]
    )


@app.get("/health")
def health(db: Db) -> dict[str, str]:
    db.execute(text("SELECT 1"))
    return {"status": "ok"}


@app.get("/api/config")
def public_config(config: Config) -> ConfigOut:
    return ConfigOut(open_registration=config.open_registration, contact_email=config.contact_email)


# --- Cuentas ---


@app.post("/api/auth/register", status_code=201)
def register(
    body: RegisterIn, request: Request, response: Response, db: Db, config: Config
) -> UserOut:
    limit(db, "registro", client_ip(request), config.max_registrations_per_hour)
    if body.invite is None and not config.open_registration:
        raise HTTPException(403, "Por ahora hace falta una invitación para crear una cuenta.")
    try:
        user = accounts.register(
            db, code=body.invite, email=body.email, name=body.name, password=body.password
        )
    except accounts.AccountError as error:
        raise HTTPException(400, str(error)) from error
    _set_cookie(response, accounts.start_session(db, config, user))
    return UserOut.model_validate(user)


def _login(body: LoginIn, request: Request, db: Session, config: Settings) -> User:
    try:
        user = accounts.login(
            db, config, email=body.email, password=body.password, ip=client_ip(request)
        )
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
    return LibraryOut(
        items=show(db, storage, user, library.list_items(db, user), moderation.notices(db, user)),
        saved=show(db, storage, user, channels.list_saved(db, user)),
        used_bytes=library.used_bytes(db, user.id),
        quota_bytes=library.quota_mb(user, config) * library.MB,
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
def finish_upload(request: Request, item: OwnedItem, db: Db, storage: Files) -> None:
    try:
        library.finish_upload(db, storage, item)
    except library.LibraryError as error:
        raise HTTPException(409, str(error)) from error
    if converter := getattr(request.app.state, "audio_worker", None):
        converter.notify()


@app.get("/api/media/{item_id}/play")
def play(item: Viewable, storage: Files) -> PlayOut:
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
def hls_playlist(name: str, item: Viewable, storage: Files) -> Response:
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
def save_position(body: PositionIn, item: Viewable, db: Db, user: CurrentUser) -> None:
    library.save_position(db, user, item, body.seconds)


@app.put("/api/media/{item_id}/favorite", status_code=204)
def add_favorite(item: Viewable, db: Db, user: CurrentUser) -> None:
    library.set_favorite(db, user, item, True)


@app.delete("/api/media/{item_id}/favorite", status_code=204)
def remove_favorite(item: Viewable, db: Db, user: CurrentUser) -> None:
    library.set_favorite(db, user, item, False)


@app.post("/api/media/{item_id}/plays", status_code=204)
def add_play(item: Viewable, db: Db, user: CurrentUser) -> None:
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


async def read_image(request: Request, config: Config) -> bytes:
    """El archivo tal cual, sin pasarse del límite aunque no diga cuánto pesa."""
    image = bytearray()
    async for part in request.stream():
        image += part
        if len(image) > config.max_cover_mb * library.MB:
            raise HTTPException(413, f"La imagen supera los {config.max_cover_mb} MB.")
    if not image:
        raise HTTPException(400, "No llegó ninguna imagen. Probá de nuevo.")
    return bytes(image)


@app.put("/api/media/{item_id}/cover", status_code=204)
def set_cover(
    image: Annotated[bytes, Depends(read_image)],
    item: OwnedItem,
    db: Db,
    storage: Files,
    config: Config,
    user: CurrentUser,
) -> None:
    limit(db, "tapa", str(user.id), config.max_covers_per_hour)
    try:
        library.set_cover(db, storage, config, item, image)
    except library.LibraryError as error:
        raise HTTPException(400, str(error)) from error


@app.delete("/api/media/{item_id}/cover", status_code=204)
def remove_cover(item: OwnedItem, db: Db, storage: Files, config: Config) -> None:
    library.set_cover(db, storage, config, item, b"")


@app.get("/api/media/{item_id}/lyrics")
def get_lyrics(item: Viewable) -> LyricsOut:
    if item.lyrics is None:
        raise HTTPException(404, "Todavía no tiene letra.")
    return LyricsOut(text=item.lyrics)


@app.get("/api/media/{item_id}/rhythm")
def get_rhythm(item: Viewable) -> RhythmOut:
    if not item.rhythm:
        raise HTTPException(404, "No tiene un ritmo marcado.")
    return RhythmOut.model_validate_json(item.rhythm)


@app.put("/api/media/{item_id}/lyrics", status_code=204)
def set_lyrics(body: LyricsIn, item: OwnedItem, db: Db) -> None:
    item.lyrics = body.text.replace("\x00", "").replace("\r\n", "\n") or None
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
    if channels.get_viewable(db, user, body.item_id) is None:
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


if settings.web_dir:  # Al final: atiende todo lo que no es de la API.
    serve_web(app, settings.web_dir)
