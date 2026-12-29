import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowDown,
  ArrowUp,
  ListEnd,
  ListMinus,
  ListPlus,
  ListStart,
  Flag,
  Globe,
  Image,
  Info,
  MicVocal,
  Pencil,
  Plus,
  type LucideIcon,
} from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { api, type MediaItem, type Playlist } from '../lib/api.ts'
import { navigate } from '../lib/router.ts'
import { usePlayer } from '../player/PlayerContext.tsx'
import { PublishDialog } from '../publish/PublishDialog.tsx'
import { Removed } from '../publish/Removed.tsx'
import { ReportDialog } from '../publish/ReportDialog.tsx'
import { CoverDialog } from './CoverDialog.tsx'
import { Dialog } from './Dialog.tsx'
import { LyricsDialog } from './LyricsDialog.tsx'
import { EditDialog } from './EditDialog.tsx'

/** Todo lo que se puede hacer con un tema o un video. `playlist` es la lista abierta, si hay. */
export function ItemMenu({
  item,
  playlist,
  onClose,
}: {
  item: MediaItem
  playlist?: Playlist
  onClose: () => void
}) {
  const player = usePlayer()
  const queryClient = useQueryClient()
  const [view, setView] = useState<
    'menu' | 'lists' | 'edit' | 'cover' | 'publish' | 'report' | 'lyrics'
  >('menu')
  const change = useMutation({
    mutationFn: (action: () => Promise<void>) => action(),
    onSuccess: onClose,
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['playlists'] }),
  })

  if (view === 'edit') return <EditDialog item={item} onClose={onClose} />
  if (view === 'cover') return <CoverDialog item={item} onClose={onClose} />
  if (view === 'lyrics') return <LyricsDialog item={item} onClose={onClose} />
  if (view === 'publish') return <PublishDialog item={item} onClose={onClose} />
  if (view === 'report') return <ReportDialog item={item} onClose={onClose} />
  if (view === 'lists') return <PickPlaylist item={item} onClose={onClose} />

  const index = playlist?.item_ids.indexOf(item.id) ?? -1
  const move = (step: 1 | -1) => () => {
    if (!playlist) return
    const order = playlist.item_ids.toSpliced(index, 1).toSpliced(index + step, 0, item.id)
    change.mutate(() => api.reorderPlaylist(playlist.id, order))
  }
  const enqueue = (where: 'next' | 'last') => () => {
    player.enqueue([item], where)
    onClose()
  }

  return (
    <Dialog title={item.title} onClose={onClose} key="menu">
      {item.status === 'removed' && <Removed item={item} />}
      <div className="-mx-3 mt-3 flex flex-col">
        {item.status === 'ready' && (
          <>
            <Option icon={ListStart} label="Reproducir a continuación" onClick={enqueue('next')} />
            <Option icon={ListEnd} label="Agregar a la cola" onClick={enqueue('last')} />
            {player.signedIn && (
              <Option
                icon={ListPlus}
                label="Agregar a una lista"
                onClick={() => setView('lists')}
              />
            )}
          </>
        )}
        {playlist && index > 0 && (
          <Option icon={ArrowUp} label="Subir en la lista" onClick={move(-1)} />
        )}
        {playlist && index < playlist.item_ids.length - 1 && (
          <Option icon={ArrowDown} label="Bajar en la lista" onClick={move(1)} />
        )}
        {playlist && (
          <Option
            icon={ListMinus}
            label="Quitar de la lista"
            onClick={() => change.mutate(() => api.removeFromPlaylist(playlist.id, item.id))}
          />
        )}
        {item.status === 'ready' && (
          <Option
            icon={Info}
            label="Ver detalles"
            onClick={() => {
              onClose()
              navigate(`/ver/${item.id}`)
            }}
          />
        )}
        {item.mine && item.status === 'ready' && (
          <Option
            icon={Globe}
            label={item.visibility === 'private' ? 'Publicar' : 'Cambiar quién lo ve'}
            onClick={() => setView('publish')}
          />
        )}
        {item.mine && item.status === 'ready' && (
          <Option
            icon={MicVocal}
            label={item.has_lyrics ? 'Editar la letra' : 'Agregar la letra'}
            onClick={() => setView('lyrics')}
          />
        )}
        {item.mine && item.status === 'ready' && (
          <Option icon={Image} label="Cambiar imagen" onClick={() => setView('cover')} />
        )}
        {item.mine && (
          <Option icon={Pencil} label="Editar o borrar" onClick={() => setView('edit')} />
        )}
        {!item.mine && player.signedIn && (
          <Option icon={Flag} label="Denunciar" onClick={() => setView('report')} />
        )}
      </div>
      {change.error && (
        <p role="alert" className="mt-3 text-alert">
          {change.error.message}
        </p>
      )}
    </Dialog>
  )
}

function Option({
  icon: Icon,
  label,
  onClick,
}: {
  icon: LucideIcon
  label: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-12 items-center gap-3 rounded-lg px-3 text-left font-medium hover:bg-line"
    >
      <Icon className="size-5 text-soft" aria-hidden="true" />
      {label}
    </button>
  )
}

function PickPlaylist({ item, onClose }: { item: MediaItem; onClose: () => void }) {
  const queryClient = useQueryClient()
  const playlists = useQuery({ queryKey: ['playlists'], queryFn: api.playlists })
  const add = useMutation({
    mutationFn: async (target: { id: string } | { name: string }) => {
      const id = 'id' in target ? target.id : (await api.createPlaylist(target.name)).id
      await api.addToPlaylist(id, item.id)
    },
    onSuccess: onClose,
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['playlists'] }),
  })
  const create = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    add.mutate({ name: String(new FormData(event.currentTarget).get('name')) })
  }
  const error = add.error ?? playlists.error

  return (
    <Dialog title="Agregar a una lista" onClose={onClose} key="listas">
      <div className="-mx-3 mt-3 flex flex-col">
        {playlists.data?.map((playlist) => (
          <Option
            key={playlist.id}
            icon={ListPlus}
            label={
              playlist.item_ids.includes(item.id) ? `${playlist.name} (ya está)` : playlist.name
            }
            onClick={() => add.mutate({ id: playlist.id })}
          />
        ))}
      </div>
      <form onSubmit={create} className="mt-3 flex items-end gap-2">
        <label className="flex-1 font-medium">
          Lista nueva
          <input name="name" required maxLength={100} className="field" />
        </label>
        <button className="btn-main px-4" disabled={add.isPending} aria-label="Crear y agregar">
          <Plus className="size-5" />
        </button>
      </form>
      {error && (
        <p role="alert" className="mt-3 text-alert">
          {error.message}
        </p>
      )}
    </Dialog>
  )
}
