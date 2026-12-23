import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Heart, History, Pencil, Play, Plus, Shuffle } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { api, type MediaItem, type Playlist } from '../lib/api.ts'
import { navigate } from '../lib/router.ts'
import { usePlayer } from '../player/PlayerContext.tsx'
import { Cover } from './Cover.tsx'
import { Dialog } from './Dialog.tsx'
import { TrackList } from './TrackList.tsx'

const usePlaylists = () => useQuery({ queryKey: ['playlists'], queryFn: api.playlists })

function pick(items: MediaItem[], ids: string[]): MediaItem[] {
  const byId = new Map(items.map((item) => [item.id, item]))
  return ids.flatMap((id) => byId.get(id) ?? [])
}

const countLabel = (count: number) => (count === 1 ? '1 elemento' : `${count} elementos`)

/** Favoritos, historial y las listas propias. */
export function ListsPage({ items }: { items: MediaItem[] }) {
  const queryClient = useQueryClient()
  const playlists = usePlaylists()
  const [creating, setCreating] = useState(false)
  const create = useMutation({
    mutationFn: api.createPlaylist,
    onSuccess: async (playlist) => {
      await queryClient.invalidateQueries({ queryKey: ['playlists'] })
      navigate(`/listas/${playlist.id}`)
    },
  })
  const favorites = items.filter((item) => item.favorite).length

  return (
    <div className="mt-8">
      <ul>
        <Row
          path="/listas/favoritos"
          name="Favoritos"
          detail={countLabel(favorites)}
          icon={<Heart className="size-6 text-yolk" />}
        />
        <Row
          path="/listas/historial"
          name="Historial"
          detail="Lo último que escuchaste y viste"
          icon={<History className="size-6 text-teal" />}
        />
        {playlists.data?.map((playlist) => {
          const first = pick(items, playlist.item_ids)[0]
          return (
            <Row
              key={playlist.id}
              path={`/listas/${playlist.id}`}
              name={playlist.name}
              detail={countLabel(playlist.item_ids.length)}
              icon={first && <Cover item={first} className="size-12" />}
            />
          )
        })}
      </ul>
      {playlists.error && (
        <p role="alert" className="mt-4 text-alert">
          {playlists.error.message}
        </p>
      )}
      <button type="button" className="btn mt-5 bg-line" onClick={() => setCreating(true)}>
        <Plus className="size-5" aria-hidden="true" />
        Crear lista
      </button>
      {creating && (
        <NameDialog
          title="Crear lista"
          action="Crear"
          error={create.error}
          onSubmit={(name) => create.mutate(name)}
          onClose={() => setCreating(false)}
        />
      )}
    </div>
  )
}

function Row({
  path,
  name,
  detail,
  icon,
}: {
  path: string
  name: string
  detail: string
  icon: ReactNode
}) {
  return (
    <li className="border-b border-line">
      <a
        href={path}
        onClick={(event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey) return
          event.preventDefault()
          navigate(path)
        }}
        className="flex min-h-16 items-center gap-4 rounded-lg py-2 pl-1"
      >
        <span className="grid size-12 shrink-0 place-items-center">{icon}</span>
        <span className="min-w-0">
          <span className="block truncate font-semibold">{name}</span>
          <span className="block text-sm text-soft">{detail}</span>
        </span>
      </a>
    </li>
  )
}

/** Una lista abierta. `id` es "favoritos", "historial" o el de una lista propia. */
export function ListPage({ id, items }: { id: string; items: MediaItem[] }) {
  const queryClient = useQueryClient()
  const playlists = usePlaylists()
  const history = useQuery({
    queryKey: ['history'],
    queryFn: api.history,
    enabled: id === 'historial',
  })
  const clear = useMutation({
    mutationFn: api.clearHistory,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['history'] }),
  })
  const [editing, setEditing] = useState(false)

  if (id === 'favoritos') {
    return (
      <OpenList
        name="Favoritos"
        items={items.filter((item) => item.favorite)}
        empty="Tocá el corazón de un tema o un video para guardarlo acá."
      />
    )
  }
  if (id === 'historial') {
    const ids = history.data?.map((entry) => entry.item_id) ?? []
    return (
      <OpenList
        name="Historial"
        items={pick(items, ids)}
        empty={history.error?.message ?? 'Lo que escuches y veas va a aparecer acá.'}
        actions={
          ids.length > 0 && (
            <button
              type="button"
              className="btn-quiet"
              disabled={clear.isPending}
              onClick={() => clear.mutate()}
            >
              Borrar historial
            </button>
          )
        }
      />
    )
  }
  const playlist = playlists.data?.find((other) => other.id === id)
  if (!playlist) {
    return (
      <OpenList
        name={playlists.isPending ? 'Cargando…' : 'Lista'}
        items={[]}
        empty={playlists.isPending ? '' : (playlists.error?.message ?? 'Esa lista ya no existe.')}
      />
    )
  }
  return (
    <>
      <OpenList
        name={playlist.name}
        items={pick(items, playlist.item_ids)}
        playlist={playlist}
        empty="Agregá temas o videos desde su menú, con “Agregar a una lista”."
        actions={
          <button
            type="button"
            className="btn-icon"
            aria-label="Editar lista"
            onClick={() => setEditing(true)}
          >
            <Pencil className="size-5" />
          </button>
        }
      />
      {editing && <EditPlaylist playlist={playlist} onClose={() => setEditing(false)} />}
    </>
  )
}

function OpenList({
  name,
  items,
  empty,
  playlist,
  actions,
}: {
  name: string
  items: MediaItem[]
  empty: string
  playlist?: Playlist
  actions?: ReactNode
}) {
  const player = usePlayer()
  const playable = items.some((item) => item.status === 'ready')
  return (
    <div className="mt-6">
      <button type="button" className="btn-quiet -ml-3 px-3" onClick={() => navigate('/listas')}>
        <ArrowLeft className="size-5" aria-hidden="true" />
        Listas
      </button>
      <h2 className="mt-2 text-3xl font-bold tracking-tight wrap-anywhere">{name}</h2>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {playable && (
          <>
            <button type="button" className="btn-main" onClick={() => player.play(items)}>
              <Play className="size-5 fill-current" aria-hidden="true" />
              Reproducir
            </button>
            <button
              type="button"
              className="btn bg-line"
              onClick={() => player.play(items, undefined, true)}
            >
              <Shuffle className="size-5" aria-hidden="true" />
              Mezclar
            </button>
          </>
        )}
        {actions}
      </div>
      {items.length === 0 && <p className="mt-6 max-w-[48ch] text-soft">{empty}</p>}
      <div className="mt-4">
        <TrackList items={items} playlist={playlist} label={name} />
      </div>
    </div>
  )
}

function EditPlaylist({ playlist, onClose }: { playlist: Playlist; onClose: () => void }) {
  const queryClient = useQueryClient()
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['playlists'] })
  const rename = useMutation({
    mutationFn: (name: string) => api.renamePlaylist(playlist.id, name),
    onSuccess: async () => {
      await refresh()
      onClose()
    },
  })
  const remove = useMutation({
    mutationFn: () => api.removePlaylist(playlist.id),
    onSuccess: async () => {
      navigate('/listas')
      await refresh()
    },
  })
  return (
    <NameDialog
      title="Editar lista"
      action="Guardar"
      name={playlist.name}
      error={rename.error ?? remove.error}
      onSubmit={(name) => rename.mutate(name)}
      onRemove={() => remove.mutate()}
      onClose={onClose}
    />
  )
}

function NameDialog({
  title,
  action,
  name,
  error,
  onSubmit,
  onRemove,
  onClose,
}: {
  title: string
  action: string
  name?: string
  error: Error | null
  onSubmit: (name: string) => void
  onRemove?: () => void
  onClose: () => void
}) {
  const [confirming, setConfirming] = useState(false)
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    onSubmit(String(new FormData(event.currentTarget).get('name')))
  }
  return (
    <Dialog title={title} onClose={onClose}>
      <form onSubmit={submit}>
        <label className="mt-4 block font-medium">
          Nombre
          <input name="name" required maxLength={100} defaultValue={name} className="field" />
        </label>
        {confirming && (
          <p className="mt-3 text-soft">Se borra la lista. Los temas y videos quedan.</p>
        )}
        {error && (
          <p role="alert" className="mt-3 text-alert">
            {error.message}
          </p>
        )}
        <div className="mt-6 flex items-center justify-end gap-2">
          {onRemove && (
            <button
              type="button"
              className="btn-quiet -ml-3 mr-auto text-alert"
              onClick={() => (confirming ? onRemove() : setConfirming(true))}
            >
              {confirming ? 'Sí, borrar' : 'Borrar'}
            </button>
          )}
          <button type="button" className="btn-quiet" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn-main">{action}</button>
        </div>
      </form>
    </Dialog>
  )
}
