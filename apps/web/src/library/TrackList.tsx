import { EllipsisVertical } from 'lucide-react'
import { useState } from 'react'
import type { MediaItem, Playlist } from '../lib/api.ts'
import { formatTime } from '../lib/format.ts'
import { usePlayer } from '../player/PlayerContext.tsx'
import { Cover } from './Cover.tsx'
import { FavoriteButton } from './FavoriteButton.tsx'
import { ItemMenu } from './ItemMenu.tsx'

/** Filas de temas (o de temas y videos mezclados). Tocar uno reproduce la lista desde ahí. */
export function TrackList({
  items,
  playlist,
  label,
}: {
  items: MediaItem[]
  playlist?: Playlist
  label: string
}) {
  const [menuId, setMenuId] = useState<string | null>(null)
  const menuItem = items.find((item) => item.id === menuId)
  return (
    <>
      <ul aria-label={label}>
        {items.map((item) => (
          <Track key={item.id} item={item} list={items} onMenu={() => setMenuId(item.id)} />
        ))}
      </ul>
      {menuItem && <ItemMenu item={menuItem} playlist={playlist} onClose={() => setMenuId(null)} />}
    </>
  )
}

function Track({ item, list, onMenu }: { item: MediaItem; list: MediaItem[]; onMenu: () => void }) {
  const player = usePlayer()
  const isCurrent = player.current?.id === item.id
  const isReady = item.status === 'ready'
  const by = item.mine ? null : item.channel?.name
  const detail = [...new Set([item.artist, item.album, by])].filter(Boolean).join(', ')

  return (
    <li className="flex items-center border-b border-line">
      <button
        type="button"
        disabled={!isReady}
        aria-label={`${isCurrent && player.playing ? 'Pausar' : 'Reproducir'} ${item.title}`}
        aria-current={isCurrent || undefined}
        onClick={() => (isCurrent ? player.toggle() : player.play(list, item))}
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
          {item.status === 'removed' && (
            <span className="block text-sm text-alert">Dado de baja</span>
          )}
          {isReady && detail && <span className="block truncate text-sm text-soft">{detail}</span>}
        </span>
        {isReady && (
          <span className="mr-1 text-sm text-soft tabular-nums">
            {formatTime(item.duration_seconds)}
          </span>
        )}
      </button>
      {isReady && <FavoriteButton item={item} />}
      <button
        type="button"
        className="btn-icon -ml-1"
        aria-label={`Opciones de ${item.title}`}
        onClick={onMenu}
      >
        <EllipsisVertical className="size-5" />
      </button>
    </li>
  )
}
