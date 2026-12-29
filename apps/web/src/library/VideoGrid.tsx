import { EllipsisVertical } from 'lucide-react'
import { useState } from 'react'
import type { MediaItem } from '../lib/api.ts'
import { Link } from '../lib/Link.tsx'
import { formatTime } from '../lib/format.ts'
import { usePlayer } from '../player/PlayerContext.tsx'
import { startPosition } from '../player/resume.ts'
import { PlayingBars, WideCover } from './Cover.tsx'
import { FavoriteButton } from './FavoriteButton.tsx'
import { isWaiting } from './waiting.ts'
import { ItemMenu } from './ItemMenu.tsx'

/** Los videos propios, y todo lo que publicaron otras personas. En el celular la música va en
 * filas, para que entre más; los videos, a todo el ancho. */
export function VideoGrid({ items, label = 'Videos' }: { items: MediaItem[]; label?: string }) {
  const [menuId, setMenuId] = useState<string | null>(null)
  const menuItem = items.find((item) => item.id === menuId)
  return (
    <>
      <ul aria-label={label} className="mt-2 grid gap-x-5 gap-y-5 sm:grid-cols-2 sm:gap-y-8 xl:grid-cols-3 2xl:grid-cols-4">
        {items.map((item) => (
          <VideoCard key={item.id} item={item} list={items} onMenu={() => setMenuId(item.id)} />
        ))}
      </ul>
      {menuItem && <ItemMenu item={menuItem} onClose={() => setMenuId(null)} />}
    </>
  )
}

function VideoCard({
  item,
  list,
  onMenu,
}: {
  item: MediaItem
  list: MediaItem[]
  onMenu: () => void
}) {
  const player = usePlayer()
  const isReady = item.status === 'ready'
  const isCurrent = player.current?.id === item.id
  const onPlay = () => {
    if (!isCurrent) player.play(list, item)
    else if (item.kind === 'audio') player.toggle()
    else if (player.audioOnly) player.setAudioOnly(false)
    else player.setExpanded(true)
  }
  const watched = startPosition(item, isCurrent ? player.time : item.position_seconds)

  const isRow = item.kind === 'audio'

  return (
    <li className={isRow ? 'flex items-center gap-3 sm:block' : ''}>
      <button
        type="button"
        disabled={!isReady}
        aria-label={`Reproducir ${item.title}`}
        aria-current={isCurrent || undefined}
        onClick={onPlay}
        className={`relative block overflow-hidden bg-line ${isRow ? 'size-20 shrink-0 rounded-lg sm:aspect-video sm:h-auto sm:w-full sm:rounded-xl' : 'aspect-video w-full rounded-xl'}`}
      >
        <WideCover item={item} />
        {isCurrent && <PlayingBars item={item} playing={player.playing} />}
        {isReady && (
          <span className={`absolute rounded bg-black/80 px-1.5 text-white tabular-nums ${isRow ? 'right-1 bottom-1 text-xs sm:right-2 sm:bottom-2 sm:text-sm' : 'right-2 bottom-2 text-sm'}`}>
            {formatTime(item.duration_seconds)}
          </span>
        )}
        {watched > 0 && item.duration_seconds && (
          <span
            className="absolute bottom-0 left-0 h-1 bg-yolk"
            style={{ width: `${(watched / item.duration_seconds) * 100}%` }}
          />
        )}
      </button>
      <div className={`flex min-w-0 gap-1 ${isRow ? 'flex-1 items-center sm:mt-2 sm:items-start' : 'mt-2 items-start'}`}>
        <div className="min-w-0 flex-1 pt-1">
          <p className={`line-clamp-2 leading-tight font-semibold ${isCurrent ? 'text-teal' : ''}`}>
            {item.title}
          </p>
          {item.status === 'processing' && (
            <>
              <p className="mt-1 text-sm text-soft">
                {isWaiting(item)
                  ? 'En espera para convertirse'
                  : `Preparando, ${item.progress.toLocaleString('es-AR')} %`}
              </p>
              <progress
                className="mt-1 block h-1.5 w-full"
                max={100}
                value={item.progress}
                aria-label={`Preparando ${item.title}`}
              />
            </>
          )}
          {item.status === 'failed' && <p className="mt-1 text-sm text-alert">{item.error}</p>}
          {item.status === 'removed' && <p className="mt-1 text-sm text-alert">Dado de baja</p>}
          {isReady && (item.mine || !item.channel) && item.artist && (
            <p className="mt-0.5 truncate text-sm text-soft">{item.artist}</p>
          )}
          {!item.mine && item.channel && (
            <Link
              to={`/c/${item.channel.handle}`}
              className="mt-0.5 block truncate text-sm text-soft hover:underline"
            >
              {item.channel.name}
            </Link>
          )}
        </div>
        {isReady && player.signedIn && <FavoriteButton item={item} />}
        <button
          type="button"
          className="btn-icon -ml-2"
          aria-label={`Opciones de ${item.title}`}
          onClick={onMenu}
        >
          <EllipsisVertical className="size-5" />
        </button>
      </div>
    </li>
  )
}
