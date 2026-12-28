import { ArrowUp, Moon, Repeat, Repeat1, Shuffle, X } from 'lucide-react'
import { Cover } from '../library/Cover.tsx'
import { Dialog } from '../library/Dialog.tsx'
import { usePlayer } from './PlayerContext.tsx'
import { NEXT_MODE, REPEAT_LABEL } from './queue.ts'

export function QueueDialog({
  onClose,
  onSleep,
}: {
  onClose: () => void
  onSleep: () => void
}) {
  const player = usePlayer()
  const RepeatIcon = player.repeat === 'one' ? Repeat1 : Repeat
  const toggleStyle = (on: boolean) => `btn px-4 ${on ? 'bg-teal text-on-teal' : 'bg-line'}`

  return (
    <Dialog title="Cola" onClose={onClose}>
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          aria-pressed={player.shuffled}
          className={toggleStyle(player.shuffled)}
          onClick={() => player.setShuffled(!player.shuffled)}
        >
          <Shuffle className="size-4" aria-hidden="true" />
          Mezclar
        </button>
        <button
          type="button"
          className={toggleStyle(player.repeat !== 'off')}
          onClick={() => player.setRepeat(NEXT_MODE[player.repeat])}
        >
          <RepeatIcon className="size-4" aria-hidden="true" />
          {REPEAT_LABEL[player.repeat]}
        </button>
        <button type="button" className={toggleStyle(player.sleep !== null)} onClick={onSleep}>
          <Moon className="size-4" aria-hidden="true" />
          Temporizador
        </button>
      </div>

      <label className="mt-4 flex min-h-11 items-center gap-3">
        <input
          type="checkbox"
          checked={player.autoplay}
          onChange={(event) => player.setAutoplay(event.target.checked)}
          className="size-5 accent-teal"
        />
        Al terminar, seguir con cosas parecidas
      </label>

      <h3 className="mt-3 font-semibold">Sigue</h3>
      {player.upcoming.length === 0 && (
        <p className="mt-1 text-soft">
          No hay nada más. Agregá algo desde el menú de cada tema o video.
        </p>
      )}
      <ol aria-label="Sigue">
        {player.upcoming.map(({ key, item }, position) => (
          <li key={key} className="flex items-center border-b border-line last:border-0">
            <button
              type="button"
              className="flex min-w-0 flex-1 items-center gap-3 py-2 text-left"
              aria-label={`Reproducir ${item.title}`}
              onClick={() => player.playEntry(key)}
            >
              <Cover item={item} className="size-10 shrink-0" />
              <span className="min-w-0">
                <span className="block truncate font-medium">{item.title}</span>
                {item.artist && (
                  <span className="block truncate text-sm text-soft">{item.artist}</span>
                )}
              </span>
            </button>
            <button
              type="button"
              className="btn-icon"
              disabled={position === 0}
              aria-label={`Adelantar ${item.title}`}
              onClick={() => player.advance(key)}
            >
              <ArrowUp className="size-4" />
            </button>
            <button
              type="button"
              className="btn-icon"
              aria-label={`Quitar ${item.title} de la cola`}
              onClick={() => player.dequeue(key)}
            >
              <X className="size-4" />
            </button>
          </li>
        ))}
      </ol>
      <div className="mt-4 flex justify-end">
        <button type="button" className="btn-quiet" onClick={onClose}>
          Cerrar
        </button>
      </div>
    </Dialog>
  )
}
