export interface User {
  id: string
  email: string
  name: string
  role: 'user' | 'admin'
}

export type MediaStatus = 'uploading' | 'processing' | 'ready' | 'failed' | 'removed'

export type MediaKind = 'audio' | 'video'

export interface MediaItem {
  id: string
  kind: MediaKind
  title: string
  artist: string | null
  album: string | null
  duration_seconds: number | null
  status: MediaStatus
  progress: number
  position_seconds: number
  favorite: boolean
  error: string | null
  cover_url: string | null
}

/** Qué cargar para reproducir. En un video, `audio_url` es la versión de solo audio. */
export interface PlaySource {
  type: 'file' | 'hls'
  url: string
  audio_url: string | null
}

export interface Library {
  items: MediaItem[]
  used_bytes: number
  quota_bytes: number
}

export interface Playlist {
  id: string
  name: string
  item_ids: string[]
}

export interface HistoryEntry {
  item_id: string
  played_at: string
}

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const OFFLINE = 'No hay conexión con el servidor. Revisá internet y probá de nuevo.'
const UNKNOWN = 'Algo falló de nuestro lado. Probá de nuevo en un rato.'

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, OFFLINE)
  }
  if (!response.ok) {
    const data: unknown = await response.json().catch(() => null)
    const detail = (data as { detail?: unknown } | null)?.detail
    if (response.status === 422) throw new ApiError(422, 'Revisá los datos: hay algo mal escrito.')
    throw new ApiError(response.status, typeof detail === 'string' ? detail : UNKNOWN)
  }
  return (
    response.status === 202 || response.status === 204 ? undefined : await response.json()
  ) as T
}

export const api = {
  me: () => request<User>('GET', '/auth/me'),
  login: (email: string, password: string) =>
    request<User>('POST', '/auth/login', { email, password }),
  register: (data: { invite: string; name: string; email: string; password: string }) =>
    request<User>('POST', '/auth/register', data),
  logout: () => request<void>('POST', '/auth/logout'),
  invite: () => request<{ url: string; expires_at: string }>('POST', '/invites'),
  library: () => request<Library>('GET', '/media'),
  play: (id: string) => request<PlaySource>('GET', `/media/${id}/play`),
  /** `keepalive` deja que el pedido termine aunque se esté cerrando la página. */
  savePosition: (id: string, seconds: number) =>
    fetch(`/api/media/${id}/position`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ seconds }),
      keepalive: true,
    }).then(
      () => undefined,
      () => undefined, // Si falla no se avisa: se vuelve a intentar en unos segundos.
    ),
  edit: (id: string, data: { title: string; artist: string; album: string }) =>
    request<void>('PATCH', `/media/${id}`, data),
  remove: (id: string) => request<void>('DELETE', `/media/${id}`),
  setFavorite: (id: string, favorite: boolean) =>
    request<void>(favorite ? 'PUT' : 'DELETE', `/media/${id}/favorite`),
  addPlay: (id: string) => request<void>('POST', `/media/${id}/plays`),
  history: () => request<HistoryEntry[]>('GET', '/history'),
  clearHistory: () => request<void>('DELETE', '/history'),
  playlists: () => request<Playlist[]>('GET', '/playlists'),
  createPlaylist: (name: string) => request<Playlist>('POST', '/playlists', { name }),
  renamePlaylist: (id: string, name: string) =>
    request<void>('PATCH', `/playlists/${id}`, { name }),
  removePlaylist: (id: string) => request<void>('DELETE', `/playlists/${id}`),
  addToPlaylist: (id: string, item_id: string) =>
    request<void>('POST', `/playlists/${id}/items`, { item_id }),
  removeFromPlaylist: (id: string, itemId: string) =>
    request<void>('DELETE', `/playlists/${id}/items/${itemId}`),
  reorderPlaylist: (id: string, item_ids: string[]) =>
    request<void>('PUT', `/playlists/${id}/order`, { item_ids }),
}

/** Sube directo al almacenamiento con el enlace firmado. Usa XHR porque fetch no da el avance. */
function put(
  url: string,
  headers: Record<string, string>,
  file: File,
  onProgress: (fraction: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', url)
    for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value)
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total)
    }
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new ApiError(xhr.status, 'La subida se cortó. Probá de nuevo.'))
    xhr.onerror = () => reject(new ApiError(0, OFFLINE))
    xhr.send(file)
  })
}

export async function uploadFile(
  file: File,
  onProgress: (fraction: number) => void,
): Promise<void> {
  const target = await request<{ id: string; url: string; headers: Record<string, string> }>(
    'POST',
    '/media',
    { filename: file.name, size: file.size },
  )
  try {
    await put(target.url, target.headers, file, onProgress)
    await request('POST', `/media/${target.id}/complete`)
  } catch (error) {
    await api.remove(target.id).catch(() => undefined) // No dejar la subida a medias ocupando lugar.
    throw error
  }
}
