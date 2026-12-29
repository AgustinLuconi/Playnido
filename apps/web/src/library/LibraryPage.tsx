import type { UseQueryResult } from '@tanstack/react-query'
import { Play, Search, Shuffle, Upload as UploadIcon, X } from 'lucide-react'
import { useState } from 'react'
import type { Library, MediaItem } from '../lib/api.ts'
import { search } from '../lib/search.ts'
import { usePlayer } from '../player/PlayerContext.tsx'
import { ListPage, ListsPage } from './ListsPage.tsx'
import { TrackList } from './TrackList.tsx'
import type { Upload } from './useUploads.ts'
import { VideoGrid } from './VideoGrid.tsx'

/** Lo propio: música, videos y listas. */
export function LibraryPage({
  path,
  library,
  uploads,
  onDismiss,
  onPick,
}: {
  path: string
  library: UseQueryResult<Library>
  uploads: Upload[]
  onDismiss: (id: number) => void
  onPick: () => void
}) {
  const player = usePlayer()
  // La búsqueda se olvida al cambiar de sección.
  const [{ query, at }, setSearch] = useState({ query: '', at: path })
  const searching = at === path && query.trim() !== ''
  const listId = path.startsWith('/listas/') ? path.slice('/listas/'.length) : null
  const inLists = path.startsWith('/listas')
  const kind = path === '/videos' ? 'video' : 'audio'

  const items = library.data?.items ?? []
  // En las listas también está lo que publicaron otras personas.
  const known = [...items, ...(library.data?.saved ?? [])]
  const shown = items.filter((item) => item.kind === kind)
  const ready = shown.filter((item) => item.status === 'ready').length
  const empty =
    library.isSuccess && !searching && !inLists && shown.length === 0 && uploads.length === 0

  const pickButton = (
    <button type="button" className="btn-main" onClick={onPick}>
      <UploadIcon className="size-5" aria-hidden="true" />
      Subir
    </button>
  )

  return (
    <>
      {!listId && (
        <div className="flex min-h-11 items-center justify-between gap-4">
          <h1 className="page-title">{inLists ? 'Listas' : kind === 'video' ? 'Videos' : 'Música'}</h1>
          {!empty && !inLists && pickButton}
        </div>
      )}
      {known.length > 0 && !listId && (
        <label className="relative mt-4 block max-w-md">
          <span className="sr-only">Buscar en tu biblioteca</span>
          <Search
            className="absolute top-1/2 left-4 size-5 -translate-y-1/2 text-soft"
            aria-hidden="true"
          />
          <input
            type="search"
            value={at === path ? query : ''}
            onChange={(event) => setSearch({ query: event.target.value, at: path })}
            placeholder="Buscar título, artista o álbum"
            className="search"
          />
        </label>
      )}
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
            <UploadRow key={upload.id} upload={upload} onDismiss={() => onDismiss(upload.id)} />
          ))}
        </ul>
      )}
      {searching ? (
        <Results items={search(known, query)} query={query} />
      ) : listId ? (
        <ListPage id={listId} items={known} />
      ) : inLists ? (
        <ListsPage items={known} />
      ) : (
        <div className="mt-5">
          {kind === 'audio' && ready > 1 && (
            <div className="mb-2 flex items-center gap-1">
              <p className="mr-auto text-soft">{shown.length} temas</p>
              <button
                type="button"
                className="btn-quiet px-3"
                onClick={() => player.play(shown, undefined, true)}
              >
                <Shuffle className="size-5 text-teal" aria-hidden="true" />
                Mezclar
              </button>
              <button
                type="button"
                className="btn-quiet -mr-3 px-3"
                onClick={() => player.play(shown)}
              >
                <Play className="size-5 fill-current text-teal" aria-hidden="true" />
                Reproducir todo
              </button>
            </div>
          )}
          {kind === 'video' ? (
            <VideoGrid items={shown} />
          ) : (
            <TrackList items={shown} label="Música" />
          )}
        </div>
      )}
    </>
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
