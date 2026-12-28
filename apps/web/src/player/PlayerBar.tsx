import { ListMusic, MicVocal, MonitorPlay, SkipBack, SkipForward, Volume2 } from 'lucide-react'
import { useCallback, useState } from 'react'
import { Cover } from '../library/Cover.tsx'
import { FavoriteButton } from '../library/FavoriteButton.tsx'
import { formatTime } from '../lib/format.ts'
import { Link } from '../lib/Link.tsx'
import { useBackToClose } from '../lib/useBackToClose.ts'
import { fill, PlayButton, Seek } from './controls.tsx'
import { NowPlaying } from './NowPlaying.tsx'
import { usePlayer } from './PlayerContext.tsx'
import { QueueDialog } from './QueueDialog.tsx'
import { SleepDialog } from './SleepDialog.tsx'

/** La barra de abajo. Al tocar lo que suena se abre grande: la música acá, el video en su lugar. */
export function PlayerBar() {
  const player = usePlayer()
  const [showQueue, setShowQueue] = useState(false)
  const [showSleep, setShowSleep] = useState(false)
  const [large, setLarge] = useState(false)
  const [showLyrics, setShowLyrics] = useState(false)
  const shrink = useCallback(() => setLarge(false), [])
  const { current, duration, time } = player
  const listening = player.audioOnly && player.canAudioOnly
  const isVideo = current?.kind === 'video' && !listening
  const isLarge = large && current !== null && !isVideo
  useBackToClose('sonando', isLarge, shrink)
  if (!current) return null

  const queue = showQueue ? (
    <QueueDialog
      onClose={() => setShowQueue(false)}
      onSleep={() => {
        setShowQueue(false)
        setShowSleep(true)
      }}
    />
  ) : (
    showSleep && <SleepDialog onClose={() => setShowSleep(false)} />
  )
  if (isLarge) {
    return (
      <>
        <NowPlaying
          item={current}
          showLyrics={showLyrics}
          onLyrics={setShowLyrics}
          onQueue={() => setShowQueue(true)}
          onSleep={() => setShowSleep(true)}
          onClose={shrink}
        />
        {queue}
      </>
    )
  }

  const info = (
    <>
      <Cover item={current} className="size-12 shrink-0" />
      <span className="min-w-0">
        <span className="block truncate leading-tight font-semibold">{current.title}</span>
        {player.error ? (
          <span role="alert" className="block text-sm leading-tight text-alert">
            {player.error}
          </span>
        ) : (
          (listening || current.artist) && (
            <span className="block truncate text-sm leading-tight text-soft">
              {listening ? 'Solo audio' : current.artist}
            </span>
          )
        )}
      </span>
    </>
  )
  const infoStyle = 'flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left'

  return (
    <>
      <section
        aria-label="Reproductor"
        data-bar
        className="fixed inset-x-0 bottom-[calc(var(--nav-h)+var(--safe))] z-10 h-(--bar-h) border-line bg-lift max-md:shadow-[0_2.5rem_0_var(--c-lift)] md:bottom-0 md:h-[calc(var(--bar-h)+var(--safe))] md:border-t"
      >
        <div className="grid h-(--bar-h) grid-cols-[minmax(0,1fr)_auto_auto] items-center px-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_minmax(0,1fr)] md:content-center md:gap-x-8 md:px-6">
          <div className="flex min-w-0 items-center gap-1 md:row-span-2">
            {isVideo && player.expanded ? (
              <Link
                to={`/ver/${current.id}`}
                onNavigate={() => player.setExpanded(false)}
                className={infoStyle}
              >
                {info}
              </Link>
            ) : (
              <button
                type="button"
                aria-label="Agrandar reproductor"
                onClick={() => (isVideo ? player.setExpanded(true) : setLarge(true))}
                className={infoStyle}
              >
                {info}
              </button>
            )}
            {player.signedIn && (
              <span className="hidden md:block">
                <FavoriteButton item={current} />
              </span>
            )}
          </div>

          <div className="ml-2 flex items-center justify-center md:ml-0 md:gap-3">
            <button
              type="button"
              className="btn-icon max-md:hidden"
              onClick={player.previous}
              disabled={!player.hasPrevious}
              aria-label="Anterior"
            >
              <SkipBack className="size-5 fill-current" />
            </button>
            <PlayButton />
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

          <div className="-mr-2 flex items-center justify-end md:row-span-2">
            {listening && (
              <button
                type="button"
                className="btn-icon"
                aria-label="Ver video"
                title="Ver video"
                onClick={() => player.setAudioOnly(false)}
              >
                <MonitorPlay className="size-5" />
              </button>
            )}
            {current.has_lyrics && !isVideo && (
              <button
                type="button"
                className="btn-icon max-md:hidden"
                aria-label="Letra"
                title="Letra"
                onClick={() => {
                  setShowLyrics(true)
                  setLarge(true)
                }}
              >
                <MicVocal className="size-5" />
              </button>
            )}
            <button
              type="button"
              className="btn-icon"
              aria-label="Cola"
              title="Cola"
              onClick={() => setShowQueue(true)}
            >
              <ListMusic className="size-5" />
            </button>
            <label className="hidden items-center gap-2 pl-2 text-soft md:flex">
              <Volume2 className="size-5 shrink-0" aria-hidden="true" />
              <span className="sr-only">Volumen</span>
              <input
                type="range"
                className="range max-w-24"
                min={0}
                max={1}
                step={0.01}
                value={player.volume}
                style={fill(player.volume, 1)}
                onChange={(event) => player.setVolume(Number(event.target.value))}
              />
            </label>
          </div>

          <div className="flex items-center gap-3 text-sm text-soft tabular-nums max-md:absolute max-md:inset-x-0 max-md:-top-2.5 md:col-start-2">
            <span className="max-md:hidden">{formatTime(Math.min(time, duration))}</span>
            <Seek className="range-edge" />
            <span className="max-md:hidden">{formatTime(duration)}</span>
          </div>
        </div>
      </section>
      {queue}
    </>
  )
}
