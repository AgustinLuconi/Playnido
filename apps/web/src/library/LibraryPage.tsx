import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { LogOut, Search, Upload as UploadIcon, UserPlus, X } from 'lucide-react'
import { useRef, useState, type DragEvent } from 'react'
import { BRAND } from '../brand.ts'
import { api, type MediaItem, type User } from '../lib/api.ts'
import { formatSize } from '../lib/format.ts'
import { navigate, usePath } from '../lib/router.ts'
import { search } from '../lib/search.ts'
import { PlayerBar } from '../player/PlayerBar.tsx'
import { PlayerProvider } from '../player/PlayerContext.tsx'
import { VideoGrid } from './VideoGrid.tsx'
import { InviteDialog } from './InviteDialog.tsx'
import { ListPage, ListsPage } from './ListsPage.tsx'
import { TrackList } from './TrackList.tsx'
import { useUploads, type Upload } from './useUploads.ts'

const ACCEPT =
  'audio/*,video/*,.mp3,.m4a,.aac,.flac,.ogg,.opus,.wav,.aif,.aiff,.mp4,.m4v,.mov,.mkv,.webm,.avi'
const VIDEO_NAME = /\.(mp4|m4v|mov|mkv|webm|avi)$/i
const NO_ITEMS: MediaItem[] = []
const TABS = [
  { path: '/', label: 'Música' },
  { path: '/videos', label: 'Videos' },
  { path: '/listas', label: 'Listas' },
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
      for (const key of ['library', 'playlists', 'history']) {
        queryClient.removeQueries({ queryKey: [key] })
      }
      navigate('/')
    },
  })
  const { uploads, add, dismiss } = useUploads()
  const fileInput = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [inviting, setInviting] = useState(false)
  const [query, setQuery] = useState('')
  const path = usePath()
  const listId = path.startsWith('/listas/') ? path.slice('/listas/'.length) : null
  const inLists = path.startsWith('/listas')
  const kind = path === '/videos' ? 'video' : 'audio'

  const items = library.data?.items ?? NO_ITEMS
  const searching = query.trim() !== ''
  const shown = items.filter((item) => item.kind === kind)
  const empty =
    library.isSuccess && !searching && !inLists && shown.length === 0 && uploads.length === 0

  const upload = (files: File[]) => {
    const last = files.at(-1)
    if (!last) return
    // Se muestra la sección donde va a aparecer lo que se sube.
    navigate(VIDEO_NAME.test(last.name) ? '/videos' : '/')
    setQuery('')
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

        <main className="mx-auto max-w-5xl px-4 pt-4">
          {items.length > 0 && (
            <label className="relative mb-6 block max-w-md">
              <span className="sr-only">Buscar en tu biblioteca</span>
              <Search
                className="absolute top-1/2 left-4 size-5 -translate-y-1/2 text-soft"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Buscar título, artista o álbum"
                className="min-h-12 w-full rounded-full bg-lift pr-4 pl-12 placeholder:text-soft"
              />
            </label>
          )}
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="sr-only">Tu biblioteca</h1>
              <nav aria-label="Secciones" className="flex gap-4 md:gap-5">
                {TABS.map((tab) => {
                  const active =
                    !searching && (tab.path === '/listas' ? inLists : path === tab.path)
                  return (
                    <a
                      key={tab.path}
                      href={tab.path}
                      aria-current={active ? 'page' : undefined}
                      onClick={(event) => {
                        if (event.metaKey || event.ctrlKey || event.shiftKey) return
                        event.preventDefault()
                        setQuery('')
                        navigate(tab.path)
                      }}
                      className={`text-3xl leading-none font-bold tracking-tight md:text-5xl ${active ? '' : 'text-soft/70 hover:text-soft'}`}
                    >
                      {tab.label}
                    </a>
                  )
                })}
              </nav>
              {library.data && (
                <p className="mt-2 text-soft">
                  Usás {formatSize(library.data.used_bytes)} de{' '}
                  {formatSize(library.data.quota_bytes)}
                </p>
              )}
            </div>
            {!empty && !inLists && pickButton}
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
              <button
                type="button"
                className="btn-quiet -ml-5"
                onClick={() => void library.refetch()}
              >
                Reintentar
              </button>
            </div>
          )}

          {empty && (
            <div className="mt-10 flex flex-col items-start gap-5 rounded-3xl border-2 border-dashed border-soft px-6 py-12 md:px-12">
              <p className="max-w-[36ch] text-2xl font-semibold">
                {kind === 'audio' ? 'Todavía no subiste música.' : 'Todavía no subiste videos.'}
              </p>
              <p className="max-w-[48ch] text-soft">
                Subí archivos{' '}
                {kind === 'audio' ? 'MP3, M4A, FLAC, OGG o WAV' : 'MP4, MOV, MKV o WEBM'} que sean
                tuyos. Quedan privados: solo los ves vos.
              </p>
              {pickButton}
            </div>
          )}

          {uploads.length > 0 && (
            <ul className="mt-8" aria-label="Subidas">
              {uploads.map((upload) => (
                <UploadRow key={upload.id} upload={upload} onDismiss={() => dismiss(upload.id)} />
              ))}
            </ul>
          )}
          {searching ? (
            <Results items={search(items, query)} query={query} />
          ) : listId ? (
            <ListPage id={listId} items={items} />
          ) : inLists ? (
            <ListsPage items={items} />
          ) : (
            <div className="mt-8">
              {kind === 'video' ? (
                <VideoGrid items={shown} />
              ) : (
                <TrackList items={shown} label="Música" />
              )}
            </div>
          )}
        </main>
      </div>

      {dragging && (
        <div className="pointer-events-none fixed inset-3 z-20 grid place-items-center rounded-3xl border-4 border-dashed border-teal bg-shell/90 text-3xl font-bold">
          Soltá los archivos para subirlos
        </div>
      )}
      <PlayerBar />
      {inviting && <InviteDialog onClose={() => setInviting(false)} />}
    </PlayerProvider>
  )
}

function Results({ items, query }: { items: MediaItem[]; query: string }) {
  const videos = items.filter((item) => item.kind === 'video')
  const music = items.filter((item) => item.kind === 'audio')
  if (!items.length) {
    return <p className="mt-8 text-soft">No hay nada con “{query.trim()}” en tu biblioteca.</p>
  }
  return (
    <div className="mt-8 space-y-10">
      {music.length > 0 && (
        <section>
          <h2 className="text-xl font-semibold">Música</h2>
          <TrackList items={music} label="Música encontrada" />
        </section>
      )}
      {videos.length > 0 && (
        <section>
          <h2 className="mb-3 text-xl font-semibold">Videos</h2>
          <VideoGrid items={videos} />
        </section>
      )}
    </div>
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
