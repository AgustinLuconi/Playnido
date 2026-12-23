import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { LogOut, Pencil, Upload as UploadIcon, UserPlus, X } from 'lucide-react'
import { useRef, useState, type DragEvent } from 'react'
import { BRAND } from '../brand.ts'
import { api, type MediaItem, type MediaKind, type User } from '../lib/api.ts'
import { formatSize, formatTime } from '../lib/format.ts'
import { PlayerBar } from '../player/PlayerBar.tsx'
import { PlayerProvider, usePlayer } from '../player/PlayerContext.tsx'
import { Cover } from './Cover.tsx'
import { EditDialog } from './EditDialog.tsx'
import { VideoGrid } from './VideoGrid.tsx'
import { InviteDialog } from './InviteDialog.tsx'
import { useUploads, type Upload } from './useUploads.ts'

const ACCEPT =
  'audio/*,video/*,.mp3,.m4a,.aac,.flac,.ogg,.opus,.wav,.aif,.aiff,.mp4,.m4v,.mov,.mkv,.webm,.avi'
const VIDEO_NAME = /\.(mp4|m4v|mov|mkv|webm|avi)$/i
const NO_ITEMS: MediaItem[] = []
const TABS: { kind: MediaKind; label: string }[] = [
  { kind: 'audio', label: 'Música' },
  { kind: 'video', label: 'Videos' },
]

export function LibraryPage({ user }: { user: User }) {
  const queryClient = useQueryClient()
  const library = useQuery({
    queryKey: ['library'],
    queryFn: api.library,
    refetchInterval: ({ state }) =>
      state.data?.items.some((item) => item.status === 'processing') ? 2000 : false,
  })
  const logout = useMutation({
    mutationFn: api.logout,
    onSuccess: () => {
      queryClient.setQueryData(['me'], null)
      // Que la próxima persona que entre en este navegador no vea la lista anterior.
      queryClient.removeQueries({ queryKey: ['library'] })
    },
  })
  const { uploads, add, dismiss } = useUploads()
  const fileInput = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [editing, setEditing] = useState<MediaItem | null>(null)
  const [inviting, setInviting] = useState(false)
  const [tab, setTab] = useState<MediaKind>('audio')

  const items = library.data?.items ?? NO_ITEMS
  const shown = items.filter((item) => item.kind === tab)
  const empty = library.isSuccess && shown.length === 0 && uploads.length === 0

  const upload = (files: File[]) => {
    const last = files.at(-1)
    if (!last) return
    // Se muestra la sección donde va a aparecer lo que se sube.
    setTab(VIDEO_NAME.test(last.name) ? 'video' : 'audio')
    add(files)
  }

  const drag = {
    onDragOver: (event: DragEvent) => {
      if (!event.dataTransfer.types.includes('Files')) return
      event.preventDefault()
      setDragging(true)
    },
    onDragLeave: (event: DragEvent) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false)
    },
    onDrop: (event: DragEvent) => {
      event.preventDefault()
      setDragging(false)
      upload(Array.from(event.dataTransfer.files))
    },
  }

  const pickButton = (
    <button type="button" className="btn-main" onClick={() => fileInput.current?.click()}>
      <UploadIcon className="size-5" aria-hidden="true" />
      Subir
    </button>
  )

  return (
    <PlayerProvider items={items}>
      <div className="min-h-dvh pb-44" {...drag}>
        <header className="mx-auto flex max-w-5xl items-center gap-1 px-4 pt-4">
          <span className="mr-auto text-xl font-bold tracking-tight">{BRAND}</span>
          {user.role === 'admin' && (
            <button type="button" className="btn-quiet px-4" onClick={() => setInviting(true)}>
              <UserPlus className="size-5" aria-hidden="true" />
              Invitar
            </button>
          )}
          <button
            type="button"
            className="btn-icon"
            aria-label="Cerrar sesión"
            title="Cerrar sesión"
            onClick={() => logout.mutate()}
          >
            <LogOut className="size-5" />
          </button>
        </header>

        <main className="mx-auto max-w-5xl px-4 pt-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="sr-only">Tu biblioteca</h1>
              <div role="group" aria-label="Sección" className="flex gap-5">
                {TABS.map(({ kind, label }) => (
                  <button
                    key={kind}
                    type="button"
                    aria-pressed={tab === kind}
                    onClick={() => setTab(kind)}
                    className={`text-4xl leading-none font-bold tracking-tight md:text-5xl ${tab === kind ? '' : 'text-soft/60 hover:text-soft'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {library.data && (
                <p className="mt-2 text-soft">
                  Usás {formatSize(library.data.used_bytes)} de {formatSize(library.data.quota_bytes)}
                </p>
              )}
            </div>
            {!empty && pickButton}
          </div>
          <input
            ref={fileInput}
            type="file"
            accept={ACCEPT}
            multiple
            hidden
            data-testid="archivos"
            onChange={(event) => {
              upload(Array.from(event.target.files ?? []))
              event.target.value = ''
            }}
          />

          {library.isError && (
            <div role="alert" className="mt-8">
              <p className="text-alert">{library.error.message}</p>
              <button type="button" className="btn-quiet -ml-5" onClick={() => void library.refetch()}>
                Reintentar
              </button>
            </div>
          )}

          {empty && (
            <div className="mt-10 flex flex-col items-start gap-5 rounded-3xl border-2 border-dashed border-soft px-6 py-12 md:px-12">
              <p className="max-w-[36ch] text-2xl font-semibold">
                {tab === 'audio' ? 'Todavía no subiste música.' : 'Todavía no subiste videos.'}
              </p>
              <p className="max-w-[48ch] text-soft">
                Subí archivos {tab === 'audio' ? 'MP3, M4A, FLAC, OGG o WAV' : 'MP4, MOV, MKV o WEBM'}{' '}
                que sean tuyos. Quedan privados: solo los ves vos.
              </p>
              {pickButton}
            </div>
          )}

          <ul className="mt-8">
            {uploads.map((upload) => (
              <UploadRow key={upload.id} upload={upload} onDismiss={() => dismiss(upload.id)} />
            ))}
            {tab === 'audio' &&
              shown.map((item) => (
                <Track key={item.id} item={item} onEdit={() => setEditing(item)} />
              ))}
          </ul>
          {tab === 'video' && <VideoGrid items={shown} onEdit={setEditing} />}
        </main>
      </div>

      {dragging && (
        <div className="pointer-events-none fixed inset-3 z-20 grid place-items-center rounded-3xl border-4 border-dashed border-teal bg-shell/90 text-3xl font-bold">
          Soltá los archivos para subirlos
        </div>
      )}
      <PlayerBar />
      {editing && <EditDialog item={editing} onClose={() => setEditing(null)} />}
      {inviting && <InviteDialog onClose={() => setInviting(false)} />}
    </PlayerProvider>
  )
}

function UploadRow({ upload, onDismiss }: { upload: Upload; onDismiss: () => void }) {
  return (
    <li className="flex min-h-16 items-center gap-4 border-b border-line py-2 pl-1">
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{upload.name}</p>
        {upload.error ? (
          <p role="alert" className="text-sm text-alert">
            {upload.error}
          </p>
        ) : (
          <progress
            className="mt-1 block h-1.5 w-full accent-yolk"
            value={upload.progress}
            aria-label={`Subiendo ${upload.name}`}
          />
        )}
      </div>
      {upload.error && (
        <button type="button" className="btn-icon" aria-label="Quitar aviso" onClick={onDismiss}>
          <X className="size-5" />
        </button>
      )}
    </li>
  )
}

function Track({ item, onEdit }: { item: MediaItem; onEdit: () => void }) {
  const player = usePlayer()
  const isCurrent = player.current?.id === item.id
  const isReady = item.status === 'ready'
  const detail = [item.artist, item.album].filter(Boolean).join(', ')

  return (
    <li className="flex items-center gap-1 border-b border-line">
      <button
        type="button"
        disabled={!isReady}
        aria-label={`${isCurrent && player.playing ? 'Pausar' : 'Reproducir'} ${item.title}`}
        aria-current={isCurrent || undefined}
        onClick={() => (isCurrent ? player.toggle() : player.play(item))}
        className="flex min-h-16 min-w-0 flex-1 items-center gap-4 rounded-lg py-2 pl-1 text-left disabled:cursor-default"
      >
        <Cover item={item} className={`size-12 shrink-0 ${isReady ? '' : 'opacity-50'}`} />
        <span className="min-w-0 flex-1">
          <span
            className={`block truncate font-semibold ${isCurrent ? 'text-teal underline decoration-yolk decoration-3 underline-offset-4' : ''}`}
          >
            {item.title}
          </span>
          {item.status === 'processing' && (
            <span className="block text-sm text-soft">Preparando para escuchar…</span>
          )}
          {item.status === 'failed' && (
            <span className="block text-sm text-alert">{item.error}</span>
          )}
          {isReady && detail && <span className="block truncate text-sm text-soft">{detail}</span>}
        </span>
        {isReady && (
          <span className="text-sm text-soft tabular-nums">{formatTime(item.duration_seconds)}</span>
        )}
      </button>
      <button type="button" className="btn-icon" aria-label={`Editar ${item.title}`} onClick={onEdit}>
        <Pencil className="size-5" />
      </button>
    </li>
  )
}
