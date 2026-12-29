import {
  ChevronDown,
  ListMusic,
  MicVocal,
  MonitorPlay,
  Moon,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
} from 'lucide-react'
import { useEffect, useRef } from 'react'
import type { MediaItem } from '../lib/api.ts'
import { formatTime } from '../lib/format.ts'
import { Link } from '../lib/Link.tsx'
import { DancingCover, Scene } from '../library/Cover.tsx'
import { FavoriteButton } from '../library/FavoriteButton.tsx'
import { PlayButton, Seek } from './controls.tsx'
import { LyricsPanel } from './LyricsPanel.tsx'
import { usePlayer } from './PlayerContext.tsx'
import { NEXT_MODE, REPEAT_LABEL } from './queue.ts'
import { useRhythm } from './useRhythm.ts'
import { useMinutesLeft } from './useSleep.ts'

/** Lo que suena, a pantalla completa y con los colores de su tapa o de su ave. */
export function NowPlaying({
  item,
  showLyrics,
  onLyrics,
  onQueue,
  onSleep,
  onClose,
}: {
  item: MediaItem
  showLyrics: boolean
  onLyrics: (show: boolean) => void
  onQueue: () => void
  onSleep: () => void
  onClose: () => void
}) {
  const player = usePlayer()
  const ref = useRef<HTMLElement>(null)
  const pulse = useRhythm(ref, item)
  const minutesLeft = useMinutesLeft(player.sleep)
  const lyrics = showLyrics && item.has_lyrics
  const RepeatIcon = player.repeat === 'one' ? Repeat1 : Repeat
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // De a una cosa por vez: primero la cola, después la letra y al final esto.
      if (event.key !== 'Escape' || document.querySelector('dialog[open]')) return
      if (lyrics) onLyrics(false)
      else onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [lyrics, onLyrics, onClose])
  useEffect(() => {
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = ''
    }
  }, [])

  return (
    <section
      ref={ref}
      aria-label="Reproductor"
      className="fixed inset-0 z-20 flex flex-col overflow-hidden bg-shell on-tint"
    >
      <Scene item={item} playing={player.playing} />
      <div className="relative mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col px-6 pt-3 pb-[calc(1.25rem+var(--safe))] md:px-12 md:pt-6">
        <div className="flex items-center justify-between">
          <button
            type="button"
            className="btn-icon -ml-3"
            aria-label="Achicar reproductor"
            title="Achicar"
            onClick={onClose}
          >
            <ChevronDown className="size-7" />
          </button>
          {player.audioOnly && player.canAudioOnly && (
            <button
              type="button"
              className="btn-quiet -mr-3 px-3"
              onClick={() => {
                onClose()
                player.setAudioOnly(false)
              }}
            >
              <MonitorPlay className="size-5" aria-hidden="true" />
              Ver video
            </button>
          )}
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-6 md:grid md:grid-cols-2 md:items-center md:gap-16">
          {lyrics ? (
            <div className="flex min-h-0 flex-1 flex-col md:h-full">
              <LyricsPanel item={item} onClose={() => onLyrics(false)} />
            </div>
          ) : (
            <div className="grid min-h-0 flex-1 place-items-center md:h-full">
              <DancingCover item={item} playing={player.playing} pulse={pulse} />
            </div>
          )}

          <div>
            <div className="flex items-center gap-2">
              <div key={item.id} className="arrive min-w-0 flex-1">
                <Link
                  to={`/ver/${item.id}`}
                  onNavigate={onClose}
                  className="line-clamp-2 text-2xl leading-tight font-bold tracking-tight hover:underline md:text-4xl"
                >
                  {item.title}
                </Link>
                {player.error ? (
                  <p role="alert" className="mt-1 text-alert">
                    {player.error}
                  </p>
                ) : (
                  item.artist && <p className="mt-1 truncate text-lg">{item.artist}</p>
                )}
              </div>
              {player.signedIn && <FavoriteButton item={item} />}
            </div>

            <Seek className="mt-4" />
            <div className="flex justify-between text-sm tabular-nums">
              <span>{formatTime(Math.min(player.time, player.duration))}</span>
              <span>{formatTime(player.duration)}</span>
            </div>

            <div className="mt-2 flex items-center justify-between">
              <button
                type="button"
                className={`btn-icon ${player.shuffled ? 'bg-ink text-shell hover:bg-ink' : ''}`}
                aria-label="Mezclar"
                aria-pressed={player.shuffled}
                title="Mezclar"
                onClick={() => player.setShuffled(!player.shuffled)}
              >
                <Shuffle className="size-5" />
              </button>
              <button
                type="button"
                className="btn-icon size-14"
                onClick={player.previous}
                disabled={!player.hasPrevious}
                aria-label="Anterior"
              >
                <SkipBack className="size-7 fill-current" />
              </button>
              <PlayButton large />
              <button
                type="button"
                className="btn-icon size-14"
                onClick={player.next}
                disabled={!player.hasNext}
                aria-label="Siguiente"
              >
                <SkipForward className="size-7 fill-current" />
              </button>
              <button
                type="button"
                className={`btn-icon ${player.repeat === 'off' ? '' : 'bg-ink text-shell hover:bg-ink'}`}
                aria-label={REPEAT_LABEL[player.repeat]}
                title={REPEAT_LABEL[player.repeat]}
                onClick={() => player.setRepeat(NEXT_MODE[player.repeat])}
              >
                <RepeatIcon className="size-5" />
              </button>
            </div>

            <div className="mt-4 flex justify-center gap-2">
              {item.has_lyrics && (
                <button
                  type="button"
                  className="btn-quiet px-4"
                  aria-pressed={lyrics}
                  onClick={() => onLyrics(!lyrics)}
                >
                  <MicVocal className="size-5" aria-hidden="true" />
                  Letra
                </button>
              )}
              <button
                type="button"
                className="btn-quiet px-4"
                aria-label="Temporizador"
                aria-pressed={player.sleep !== null}
                onClick={onSleep}
              >
                <Moon className="size-5" aria-hidden="true" />
                {minutesLeft !== null
                  ? `${minutesLeft} min`
                  : player.sleep === 'end'
                    ? 'Al terminar'
                    : 'Dormir'}
              </button>
              <button type="button" className="btn-quiet px-4" onClick={onQueue}>
                <ListMusic className="size-5" aria-hidden="true" />
                Cola
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
