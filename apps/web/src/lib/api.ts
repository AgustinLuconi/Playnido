import type { Rhythm } from './rhythm.ts'
export interface User {
  id: string
  email: string
  name: string
  role: 'user' | 'admin'
  handle: string | null
  bio: string | null
}

export interface Config {
  open_registration: boolean
  contact_email: string
}

export type MediaStatus = 'uploading' | 'processing' | 'ready' | 'failed' | 'removed'

export type MediaKind = 'audio' | 'video'

export type Visibility = 'private' | 'unlisted' | 'public'

export type License = 'own' | 'cc0' | 'cc_by' | 'cc_by_sa' | 'other'

export interface ChannelRef {
  handle: string
  name: string
}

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
  visibility: Visibility
  mine: boolean
  /** null si quien lo subió todavía no creó su canal. */
  channel: ChannelRef | null
  published_at: string | null
  description: string | null
  license: License | null
  license_author: string | null
  license_source_url: string | null
  has_lyrics: boolean
  has_rhythm: boolean
  /** Por qué se dio de baja, si se dio de baja. */
  removal_reason: string | null
  claim: { id: string; work: string; can_answer: boolean } | null
}

export interface Channel extends ChannelRef {
  bio: string | null
  followers: number
  following: boolean
  mine: boolean
}

export interface Page {
  items: MediaItem[]
  next: string | null
}

export interface Publication {
  visibility: Visibility
  description?: string
  license?: License
  license_author?: string
  license_source_url?: string
  has_rights?: boolean
}

export type ReportReason = 'sexual' | 'violence' | 'hate' | 'minors' | 'spam' | 'other'

export interface Report {
  id: string
  reason: ReportReason
  details: string | null
  created_at: string
  item: MediaItem
  count: number
}

export interface Claim {
  id: string
  status: 'open' | 'answered'
  claimant_name: string
  claimant_email: string
  work: string
  work_url: string | null
  answer: string | null
  created_at: string
  item_title: string
  item: MediaItem | null
  strikes: number
}

export interface Account {
  id: string
  email: string
  name: string
  handle: string | null
  role: 'user' | 'admin'
  is_active: boolean
  used_bytes: number
  quota_mb: number
  strikes: number
}

export interface Decision {
  action: 'keep' | 'remove'
  reason?: string
}

/** Qué cargar para reproducir. En un video, `audio_url` es la versión de solo audio. */
export interface PlaySource {
  type: 'file' | 'hls'
  url: string
  audio_url: string | null
}

export interface Library {
  items: MediaItem[]
  /** Lo de otras personas que está en favoritos, listas o historial. */
  saved: MediaItem[]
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
  const isFile = body instanceof Blob
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers:
        body === undefined
          ? {}
          : { 'Content-Type': isFile ? body.type : 'application/json' },
      body: body === undefined || isFile ? body : JSON.stringify(body),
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

function query(params: Record<string, string | boolean | null | undefined>): string {
  const search = new URLSearchParams()
  for (const [name, value] of Object.entries(params)) if (value) search.set(name, String(value))
  return search.size ? `?${search}` : ''
}

export const api = {
  config: () => request<Config>('GET', '/config'),
  me: () => request<User>('GET', '/auth/me'),
  login: (email: string, password: string) =>
    request<User>('POST', '/auth/login', { email, password }),
  register: (data: {
    invite: string | null
    accepts_terms: boolean
    name: string
    email: string
    password: string
  }) =>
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
  /** Con `null` la saca. */
  setCover: (id: string, image: Blob | null) =>
    image
      ? request<void>('PUT', `/media/${id}/cover`, image)
      : request<void>('DELETE', `/media/${id}/cover`),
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

  item: (id: string) => request<MediaItem>('GET', `/media/${id}`),
  publish: (id: string, data: Publication) =>
    request<void>('PUT', `/media/${id}/publication`, data),
  setChannel: (data: { handle: string; name: string; bio: string }) =>
    request<void>('PUT', '/channel', data),
  channel: (handle: string) => request<Channel>('GET', `/channels/${encodeURIComponent(handle)}`),
  channelMedia: (handle: string, before: string | null) =>
    request<Page>('GET', `/channels/${encodeURIComponent(handle)}/media${query({ before })}`),
  setFollow: (handle: string, follow: boolean) =>
    request<void>(follow ? 'PUT' : 'DELETE', `/channels/${encodeURIComponent(handle)}/follow`),
  following: () => request<ChannelRef[]>('GET', '/following'),
  explore: (filter: {
    q: string
    kind: MediaKind | null
    following: boolean
    before: string | null
  }) => request<Page>('GET', `/explore${query(filter)}`),
  recommendations: () => request<MediaItem[]>('GET', '/recommendations'),
  related: (id: string) => request<MediaItem[]>('GET', `/media/${id}/related`),
  rhythm: (id: string) => request<Rhythm>('GET', `/media/${id}/rhythm`),
  lyrics: (id: string) => request<{ text: string }>('GET', `/media/${id}/lyrics`),
  setLyrics: (id: string, text: string) => request<void>('PUT', `/media/${id}/lyrics`, { text }),
  report: (id: string, reason: ReportReason, details: string) =>
    request<void>('POST', `/media/${id}/reports`, { reason, details }),
  claim: (data: {
    item_id: string
    name: string
    email: string
    work: string
    work_url: string | null
    declares: boolean
  }) => request<void>('POST', '/claims', data),
  answerClaim: (id: string, answer: string) =>
    request<void>('POST', `/claims/${id}/answer`, { answer }),

  queue: () => request<{ reports: Report[]; claims: Claim[] }>('GET', '/admin/queue'),
  decideReports: (itemId: string, decision: Decision) =>
    request<void>('POST', `/admin/media/${itemId}/decision`, decision),
  decideClaim: (id: string, decision: Decision) =>
    request<void>('POST', `/admin/claims/${id}/decision`, decision),
  accounts: () => request<Account[]>('GET', '/admin/accounts'),
  changeAccount: (id: string, data: { is_active?: boolean; quota_mb?: number }) =>
    request<void>('PATCH', `/admin/accounts/${id}`, data),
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
