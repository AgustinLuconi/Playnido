import {
  ListMusic,
  LoaderCircle,
  MicVocal,
  MonitorPlay,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
} from 'lucide-react'
import { useCallback, useState, type CSSProperties } from 'react'
import { Cover } from '../library/Cover.tsx'
import { formatTime } from '../lib/format.ts'
import { Link } from '../lib/Link.tsx'
import { LyricsPanel } from './LyricsPanel.tsx'
import { usePlayer } from './PlayerContext.tsx'
import { QueueDialog } from './QueueDialog.tsx'

const fill = (value: number, max: number) =>
  ({ '--fill': `${max ? Math.min(100, (value / max) * 100) : 0}%` }) as CSSProperties

export function PlayerBar() {
  const player = usePlayer()
  const [showQueue, setShowQueue] = useState(false)
  const [showLyrics, setShowLyrics] = useState(false)
  const closeLyrics = useCallback(() => setShowLyrics(false), [])
  const { current, duration, time } = player
  if (!current) return null
  const position = Math.min(time, duration)
  const watch = (
    <button
      type="button"
      className="btn-icon"
      aria-label="Ver video"
      title="Ver video"
      onClick={() => player.setAudioOnly(false)}
    >
      <MonitorPlay className="size-5" />
    </button>
  )

  return (
    <>
      {showLyrics && current.has_lyrics && <LyricsPanel item={current} onClose={closeLyrics} />}
    <section
      aria-label="Reproductor"
      className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-lift pb-[env(safe-area-inset-bottom)]"
    >
      <div className="mx-auto grid max-w-5xl grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 px-4 pt-3 pb-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 items-center gap-3">
          <Cover item={current} className="size-12 shrink-0" />
          <div className="min-w-0">
            <Link
              to={`/ver/${current.id}`}
              onNavigate={() => {
                player.setExpanded(false)
                closeLyrics()
              }}
              className="block truncate leading-tight font-semibold hover:underline"
            >
              {current.title}
            </Link>
            {player.audioOnly && player.canAudioOnly && !player.error ? (
              <p className="text-sm leading-tight text-soft">Solo audio</p>
            ) : player.error ? (
              <p role="alert" className="text-sm leading-tight text-alert">
                {player.error}
              </p>
            ) : (
              current.artist && (
                <p className="truncate text-sm leading-tight text-soft">{current.artist}</p>
              )
            )}
          </div>
        </div>

        <div className="flex items-center justify-center md:gap-2">
          {player.audioOnly && player.canAudioOnly && <span className="md:hidden">{watch}</span>}
          <button
            type="button"
            className="btn-icon"
            onClick={player.previous}
            disabled={!player.hasPrevious}
            aria-label="Anterior"
          >
            <SkipBack className="size-5 fill-current" />
          </button>
          <button
            type="button"
            className="inline-flex size-12 items-center justify-center rounded-full bg-teal text-on-teal transition-colors hover:bg-ink hover:text-shell"
            onClick={player.toggle}
            aria-label={player.playing ? 'Pausar' : 'Reproducir'}
          >
            {player.loading ? (
              <LoaderCircle className="size-6 animate-spin" />
            ) : player.playing ? (
              <Pause className="size-6 fill-current" />
            ) : (
              <Play className="size-6 translate-x-px fill-current" />
            )}
          </button>
          <button
            type="button"
            className="btn-icon"
            onClick={player.next}
            disabled={!player.hasNext}
            aria-label="Siguiente"
          >
            <SkipForward className="size-5 fill-current" />
          </button>
        </div>

        <div className="hidden items-center justify-end gap-2 md:flex">
          {player.audioOnly && player.canAudioOnly && watch}
          <label className="flex items-center gap-2 text-soft">
            <Volume2 className="size-5" aria-hidden="true" />
            <span className="sr-only">Volumen</span>
            <input
              type="range"
              className="range max-w-28"
              min={0}
              max={1}
              step={0.01}
              value={player.volume}
              style={fill(player.volume, 1)}
              onChange={(event) => player.setVolume(Number(event.target.value))}
            />
          </label>
        </div>

        <div className="col-span-full flex items-center gap-3 text-sm text-soft tabular-nums">
          <span>{formatTime(position)}</span>
          <input
            type="range"
            aria-label="Posición"
            aria-valuetext={`${formatTime(position)} de ${formatTime(duration)}`}
            className="range"
            min={0}
            max={duration || 1}
            step={0.1}
            value={position}
            style={fill(position, duration)}
            onChange={(event) => player.seek(Number(event.target.value))}
          />
          <span>{formatTime(duration)}</span>
          {current.has_lyrics && (
            <button
              type="button"
              className="btn-icon -my-2 -mr-3"
              aria-label="Letra"
              aria-pressed={showLyrics}
              title="Letra"
              onClick={() => setShowLyrics(!showLyrics)}
            >
              <MicVocal className={`size-5 ${showLyrics ? 'text-teal' : ''}`} />
            </button>
          )}
          <button
            type="button"
            className="btn-icon -my-2 -mr-3"
            aria-label="Cola"
            title="Cola"
            onClick={() => setShowQueue(true)}
          >
            <ListMusic className="size-5" />
          </button>
        </div>
      </div>
      {showQueue && <QueueDialog onClose={() => setShowQueue(false)} />}
    </section>
    </>
  )
}
