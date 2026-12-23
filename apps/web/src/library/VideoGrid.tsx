import { Pencil } from 'lucide-react'
import type { MediaItem } from '../lib/api.ts'
import { formatTime } from '../lib/format.ts'
import { usePlayer } from '../player/PlayerContext.tsx'
import { startPosition } from '../player/resume.ts'
import { Cover } from './Cover.tsx'

export function VideoGrid({
  items,
  onEdit,
}: {
  items: MediaItem[]
  onEdit: (item: MediaItem) => void
}) {
  return (
    <ul className="mt-2 grid gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((item) => (
        <VideoCard key={item.id} item={item} onEdit={() => onEdit(item)} />
      ))}
    </ul>
  )
}

function VideoCard({ item, onEdit }: { item: MediaItem; onEdit: () => void }) {
  const player = usePlayer()
  const isReady = item.status === 'ready'
  const isCurrent = player.current?.id === item.id
  const watched = startPosition(item, isCurrent ? player.time : item.position_seconds)

  return (
    <li>
      <button
        type="button"
        disabled={!isReady}
        aria-label={`Reproducir ${item.title}`}
        aria-current={isCurrent || undefined}
        onClick={() =>
          isCurrent && !player.audioOnly ? player.setExpanded(true) : player.play(item)
        }
        className="relative block aspect-video w-full overflow-hidden rounded-xl bg-line"
      >
        {item.cover_url ? (
          <Cover item={item} className="absolute inset-0 h-full w-full bg-black object-contain!" />
        ) : (
          <Cover item={item} className="absolute inset-0 m-auto h-3/5 opacity-50" />
        )}
        {isReady && (
          <span className="absolute right-2 bottom-2 rounded bg-black/80 px-1.5 text-sm text-white tabular-nums">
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
      <div className="mt-2 flex items-start gap-1">
        <div className="min-w-0 flex-1 pt-1">
          <p className={`line-clamp-2 leading-tight font-semibold ${isCurrent ? 'text-teal' : ''}`}>
            {item.title}
          </p>
          {item.status === 'processing' && (
            <>
              <p className="mt-1 text-sm text-soft">
                Preparando, {item.progress.toLocaleString('es-AR')} %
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
          {isReady && item.artist && (
            <p className="mt-0.5 truncate text-sm text-soft">{item.artist}</p>
          )}
        </div>
        <button
          type="button"
          className="btn-icon"
          aria-label={`Editar ${item.title}`}
          onClick={onEdit}
        >
          <Pencil className="size-5" />
        </button>
      </div>
    </li>
  )
}
