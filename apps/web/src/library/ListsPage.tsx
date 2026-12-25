import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Heart, History, ListPlus, Pencil, Play, Plus, Shuffle } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { api, type MediaItem, type Playlist } from '../lib/api.ts'
import { Link } from '../lib/Link.tsx'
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
    <div className="mt-4">
      <button type="button" className="btn bg-line" onClick={() => setCreating(true)}>
        <Plus className="size-5" aria-hidden="true" />
        Crear lista
      </button>
      <ul className="mt-5 grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-4">
        <Card
          path="/listas/favoritos"
          name="Favoritos"
          detail={countLabel(favorites)}
          art={<FavoritesArt />}
        />
        <Card
          path="/listas/historial"
          name="Historial"
          detail="Lo último que pusiste"
          art={<HistoryArt />}
        />
        {playlists.data?.map((playlist) => (
          <Card
            key={playlist.id}
            path={`/listas/${playlist.id}`}
            name={playlist.name}
            detail={countLabel(playlist.item_ids.length)}
            art={<Collage items={pick(items, playlist.item_ids)} />}
          />
        ))}
      </ul>
      {playlists.error && (
        <p role="alert" className="mt-4 text-alert">
          {playlists.error.message}
        </p>
      )}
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

const ART = 'grid h-full w-full place-items-center'
const FavoritesArt = () => (
  <span className={`${ART} bg-yolk text-[#12302c]`}>
    <Heart className="size-2/5 fill-current" aria-hidden="true" />
  </span>
)
const HistoryArt = () => (
  <span className={`${ART} bg-teal text-on-teal`}>
    <History className="size-2/5" aria-hidden="true" />
  </span>
)

/** Las primeras cuatro tapas de una lista, juntas como en un nido. */
function Collage({ items }: { items: MediaItem[] }) {
  const [first] = items
  if (!first) {
    return (
      <span className={`${ART} bg-line text-soft`}>
        <ListPlus className="size-1/3" aria-hidden="true" />
      </span>
    )
  }
  if (items.length < 4) return <Cover item={first} className="h-full w-full" />
  return (
    <span className="grid h-full w-full grid-cols-2 grid-rows-2">
      {items.slice(0, 4).map((item) => (
        <Cover key={item.id} item={item} className="h-full min-h-0 w-full rounded-none!" />
      ))}
    </span>
  )
}

function Card({
  path,
  name,
  detail,
  art,
}: {
  path: string
  name: string
  detail: string
  art: ReactNode
}) {
  return (
    <li>
      <Link to={path} className="group block rounded-2xl">
        <span className="block aspect-square overflow-hidden rounded-2xl">{art}</span>
        <span className="mt-2 block truncate leading-tight font-semibold group-hover:underline">
          {name}
        </span>
        <span className="block truncate text-sm text-soft">{detail}</span>
      </Link>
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
        art={<FavoritesArt />}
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
        art={<HistoryArt />}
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
  art = <Collage items={items} />,
}: {
  name: string
  items: MediaItem[]
  empty: string
  playlist?: Playlist
  actions?: ReactNode
  art?: ReactNode
}) {
  const player = usePlayer()
  const playable = items.some((item) => item.status === 'ready')
  return (
    <div>
      <button type="button" className="btn-quiet -ml-3 px-3" onClick={() => navigate('/listas')}>
        <ArrowLeft className="size-5" aria-hidden="true" />
        Listas
      </button>
      <div className="mt-2 flex items-center gap-4 md:gap-6">
        <span className="block size-24 shrink-0 overflow-hidden rounded-2xl md:size-40">{art}</span>
        <div className="min-w-0">
          <h1 className="page-title wrap-anywhere">{name}</h1>
          {items.length > 0 && <p className="mt-1 text-soft">{countLabel(items.length)}</p>}
        </div>
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-2">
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
