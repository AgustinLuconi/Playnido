import { useQueryClient } from '@tanstack/react-query'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { api, type MediaItem } from '../lib/api.ts'
import { Ahead } from './ahead.ts'
import { VideoStage } from './VideoStage.tsx'
import {
  createQueue,
  currentEntry,
  EMPTY,
  insert,
  keepOnly,
  moveUp,
  neighbor,
  remove,
  setShuffled,
  type Queue,
  type Repeat,
} from './queue.ts'
import { remembersPosition, startPosition } from './resume.ts'
import { AUTO, MediaSource, type Quality } from './source.ts'
import { useSleep, type Sleep } from './useSleep.ts'

interface Player {
  signedIn: boolean
  current: MediaItem | null
  playing: boolean
  loading: boolean
  time: number
  /** El momento exacto, para dibujar: `time` cambia pocas veces por segundo. */
  now: () => number
  duration: number
  volume: number
  error: string | null
  hasPrevious: boolean
  hasNext: boolean
  /** En un video, si se escucha sin la imagen. */
  audioOnly: boolean
  /** Si el video se puede pasar a solo audio. */
  canAudioOnly: boolean
  expanded: boolean
  qualities: Quality[]
  quality: number
  /** Lo que viene, ya sin lo que no se puede reproducir. */
  upcoming: { key: number; item: MediaItem }[]
  shuffled: boolean
  repeat: Repeat
  /** Si al terminar la cola sigue con cosas parecidas. */
  autoplay: boolean
  setAutoplay: (autoplay: boolean) => void
  /** Cuándo se apaga sola. */
  sleep: Sleep
  /** En cuántos minutos, o al terminar lo que suena. */
  setSleep: (minutes: number | 'end' | null) => void
  /** Reproduce `list` empezando por `item`. Sin `item`, desde el principio (o al azar). */
  play: (list: MediaItem[], item?: MediaItem, shuffled?: boolean) => void
  playEntry: (key: number) => void
  enqueue: (items: MediaItem[], where: 'next' | 'last') => void
  dequeue: (key: number) => void
  advance: (key: number) => void
  setShuffled: (shuffled: boolean) => void
  setRepeat: (repeat: Repeat) => void
  toggle: () => void
  next: () => void
  previous: () => void
  seek: (seconds: number) => void
  setVolume: (volume: number) => void
  setAudioOnly: (audioOnly: boolean) => void
  setExpanded: (expanded: boolean) => void
  setQuality: (level: number) => void
}

const PlayerContext = createContext<Player | null>(null)

// oxlint-disable-next-line react/only-export-components
export function usePlayer(): Player {
  const player = useContext(PlayerContext)
  if (!player) throw new Error('Falta PlayerProvider')
  return player
}

const VOLUME_KEY = 'volumen'
const AUTOPLAY_KEY = 'seguir'
const SAVE_EVERY_MS = 10_000
/** Cuánto hay que escuchar para que quede en el historial. */
const COUNTS_AFTER_SECONDS = 10
/** Cuánto antes del final se prepara lo que sigue. */
const AHEAD_SECONDS = 30

function savedVolume(): number {
  const value = Number(localStorage.getItem(VOLUME_KEY) ?? 1)
  return value >= 0 && value <= 1 ? value : 1
}

/**
 * Reproduce la biblioteca. Hay un solo elemento <video> para toda la app: también suena la música
 * ahí, y nunca se mueve de lugar en la página porque eso cortaría la reproducción.
 */
export function PlayerProvider({
  items,
  saved,
  signedIn = true,
  children,
}: {
  items: MediaItem[]
  /** Lo de otras personas que está en favoritos, listas o historial. */
  saved?: MediaItem[]
  /** Sin cuenta no se guarda dónde quedó ni el historial. */
  signedIn?: boolean
  children: ReactNode
}) {
  const queryClient = useQueryClient()
  const mediaRef = useRef<HTMLVideoElement>(null)
  const sourceRef = useRef<MediaSource>(null)
  const [ahead] = useState(() => new Ahead())
  const requestRef = useRef(0)
  const retriedRef = useRef(false)
  const failRef = useRef<() => void>(() => undefined)
  // Lo que se guardó en esta visita es más nuevo que lo que vino con la lista.
  const positionsRef = useRef(new Map<string, number>())
  const lastSaveRef = useRef(0)
  const listenedRef = useRef({ seconds: 0, last: 0, counted: false })
  const [queue, setQueue] = useState<Queue>(EMPTY)
  const [repeat, setRepeat] = useState<Repeat>('off')
  const [autoplay, setAutoplayState] = useState(() => localStorage.getItem(AUTOPLAY_KEY) !== 'no')
  const extendedRef = useRef<number | null>(null)
  const [playing, setPlaying] = useState(false)
  const [loading, setLoading] = useState(false)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [volume, setVolumeState] = useState(savedVolume)
  const { sleep, setSleep } = useSleep(mediaRef, volume)
  const [error, setError] = useState<string | null>(null)
  const [audioOnly, setAudioOnlyState] = useState(false)
  const [canAudioOnly, setCanAudioOnly] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [qualities, setQualities] = useState<Quality[]>([])
  const [quality, setQualityState] = useState(AUTO)

  // Lo publicado por otras personas que se puso a sonar y no está entre `items`.
  const [others, setOthers] = useState<MediaItem[]>([])

  const byId = useMemo(
    () =>
      new Map(
        [...others, ...(saved ?? []), ...items]
          .filter((item) => item.status === 'ready')
          .map((item) => [item.id, item]),
      ),
    [items, saved, others],
  )
  const currentId = currentEntry(queue)?.id ?? null
  const current = (currentId && byId.get(currentId)) || null
  const upcoming = useMemo(
    () =>
      queue.entries.slice(queue.index + 1).flatMap(({ key, id }) => {
        const item = byId.get(id)
        return item ? [{ key, item }] : []
      }),
    [queue, byId],
  )

  const savePosition = useCallback(() => {
    const seconds = mediaRef.current?.currentTime ?? 0
    // Mientras carga, currentTime vale 0 y pisaría lo guardado.
    if (!signedIn || !current || !remembersPosition(current) || (mediaRef.current?.readyState ?? 0) < 1) return
    lastSaveRef.current = Date.now()
    if (positionsRef.current.get(current.id) === seconds) return
    positionsRef.current.set(current.id, seconds)
    void api.savePosition(current.id, seconds)
  }, [current, signedIn])

  const load = useCallback(async (item: MediaItem, from: number, withoutImage: boolean) => {
    const media = mediaRef.current
    if (!media) return
    sourceRef.current ??= new MediaSource(media, setQualities, () => failRef.current())
    const source = sourceRef.current
    const request = ++requestRef.current
    const isCurrent = () => request === requestRef.current
    media.pause()
    setTime(from)
    setError(null)
    setLoading(true)
    setQualityState(AUTO)
    lastSaveRef.current = Date.now()
    try {
      const { type, url, audio_url } = await ahead.take(item.id)
      if (!isCurrent()) return // Mientras tanto se eligió otra cosa.
      setCanAudioOnly(item.kind === 'video' && Boolean(audio_url))
      await source.load(type, withoutImage && audio_url ? audio_url : url, from, isCurrent)
      if (!isCurrent()) return
      await media.play()
    } catch (reason) {
      if (!isCurrent()) return
      if (reason instanceof DOMException && reason.name === 'AbortError') return
      setError(
        reason instanceof DOMException && reason.name === 'NotAllowedError'
          ? 'Tocá reproducir para empezar.'
          : 'No pudimos reproducirlo. Probá de nuevo.',
      )
    } finally {
      if (isCurrent()) setLoading(false)
    }
  }, [ahead])

  /** Pasa a `queue`, que ya apunta a lo que tiene que sonar. */
  const start = useCallback(
    (target: Queue, list: MediaItem[] = []) => {
      const id = currentEntry(target)?.id ?? ''
      const item = byId.get(id) ?? list.find((other) => other.id === id)
      if (!item) return null
      savePosition()
      retriedRef.current = false
      listenedRef.current = { seconds: 0, last: 0, counted: false }
      setQueue(target)
      const saved = positionsRef.current.get(item.id) ?? item.position_seconds
      void load(item, startPosition(item, saved), audioOnly)
      return item
    },
    [byId, load, savePosition, audioOnly],
  )

  /** Deja solo lo que se puede reproducir y recuerda lo que no es de la biblioteca. */
  const playable = useCallback(
    (list: MediaItem[]) => {
      const foreign = list.filter((item) => !item.mine && item.status === 'ready')
      if (foreign.length) {
        setOthers((known) => {
          const added = new Map([...known, ...foreign].map((item) => [item.id, item]))
          return [...added.values()]
        })
      }
      const isForeign = new Set(foreign.map(({ id }) => id))
      return list.filter(({ id }) => byId.has(id) || isForeign.has(id))
    },
    [byId],
  )

  const play = useCallback(
    (all: MediaItem[], item?: MediaItem, shuffled = false) => {
      const list = playable(all)
      const ids = list.map(({ id }) => id)
      const started = start(createQueue(ids, item?.id ?? null, shuffled), list)
      if (started) setExpanded(started.kind === 'video' && !audioOnly)
    },
    [start, playable, audioOnly],
  )

  const goTo = useCallback(
    (index: number | null) => {
      if (index !== null) start({ ...queue, index })
    },
    [queue, start],
  )

  const playEntry = useCallback(
    (key: number) => goTo(queue.entries.findIndex((entry) => entry.key === key)),
    [goTo, queue],
  )

  const enqueue = useCallback(
    (all: MediaItem[], where: 'next' | 'last') => {
      const list = playable(all)
      const added = insert(
        queue,
        list.map(({ id }) => id),
        where,
      )
      if (queue.index < 0) start(added, list)
      else setQueue(added)
    },
    [queue, start, playable],
  )

  const setAudioOnly = useCallback(
    (value: boolean) => {
      setAudioOnlyState(value)
      if (!current) return
      retriedRef.current = false
      setExpanded(!value)
      void load(current, mediaRef.current?.currentTime ?? 0, value)
    },
    [current, load],
  )

  // Al llegar a lo último de la cola se agregan cosas parecidas para que no se corte.
  const lastEntry = queue.index === queue.entries.length - 1 ? currentEntry(queue) : undefined
  useEffect(() => {
    if (!autoplay || repeat !== 'off' || !lastEntry || extendedRef.current === lastEntry.key) return
    extendedRef.current = lastEntry.key
    api
      .related(lastEntry.id)
      .then((found) => {
        const ids = playable(found).map(({ id }) => id)
        setQueue((now) => {
          // Mientras tanto pudo cambiar lo que suena o lo que sigue.
          if (currentEntry(now) !== lastEntry || now.entries.at(-1) !== lastEntry) return now
          const queued = new Set(now.entries.map(({ id }) => id))
          const added = ids.filter((id) => !queued.has(id))
          return added.length ? insert(now, added, 'last') : now
        })
      })
      .catch(() => undefined) // Sin parecidos, la cola termina como siempre.
  }, [autoplay, repeat, lastEntry, playable])

  const setAutoplay = useCallback((value: boolean) => {
    setAutoplayState(value)
    if (value) extendedRef.current = null
    localStorage.setItem(AUTOPLAY_KEY, value ? 'si' : 'no')
  }, [])

  const toggle = useCallback(() => {
    const media = mediaRef.current
    if (!media || !current) return
    if (!media.paused) media.pause()
    else if (media.currentSrc && !media.error && !error) {
      void media.play().catch(() => undefined)
    } else void load(current, time, audioOnly)
  }, [current, load, time, audioOnly, error])

  const now = useCallback(() => mediaRef.current?.currentTime ?? 0, [])

  const seek = useCallback((seconds: number) => {
    const media = mediaRef.current
    if (!media) return
    media.currentTime = seconds
    setTime(seconds)
  }, [])

  const nextIndex = neighbor(queue, 1, repeat)
  const previousIndex = neighbor(queue, -1, repeat)

  const next = useCallback(() => goTo(nextIndex), [goTo, nextIndex])

  // Lo que va a empezar solo cuando termine esto.
  const following =
    repeat === 'one' || sleep === 'end' || nextIndex === null || nextIndex === queue.index
      ? undefined
      : byId.get(queue.entries[nextIndex]?.id ?? '')

  const previous = useCallback(() => {
    // Como en cualquier reproductor: primero vuelve al principio.
    if ((mediaRef.current?.currentTime ?? 0) > 3 || previousIndex === null) seek(0)
    else goTo(previousIndex)
  }, [previousIndex, goTo, seek])

  const count = useCallback(() => {
    if (!signedIn || !current || listenedRef.current.counted) return
    listenedRef.current.counted = true
    api
      .addPlay(current.id)
      .then(() => {
        void queryClient.invalidateQueries({ queryKey: ['history'] })
        // Lo ajeno que entra al historial tiene que venir con la biblioteca.
        if (!current.mine) void queryClient.invalidateQueries({ queryKey: ['library'] })
      })
      .catch(() => undefined)
  }, [current, queryClient, signedIn])

  const onEnded = () => {
    count()
    if (sleep === 'end') {
      setSleep(null)
      return
    }
    if (repeat === 'one' || (repeat === 'all' && queue.entries.length === 1)) {
      listenedRef.current = { seconds: 0, last: 0, counted: false }
      seek(0)
      void mediaRef.current?.play().catch(() => undefined)
    } else next()
  }

  const setVolume = useCallback((value: number) => {
    setVolumeState(value)
    localStorage.setItem(VOLUME_KEY, String(value))
  }, [])

  const setQuality = useCallback((level: number) => {
    setQualityState(level)
    sourceRef.current?.setQuality(level)
  }, [])

  const onFail = () => {
    if (!current) return
    // El enlace firmado vence: se pide otro una vez y sigue desde donde estaba.
    if (!retriedRef.current) {
      retriedRef.current = true
      void load(current, mediaRef.current?.currentTime || time, audioOnly)
    } else {
      mediaRef.current?.pause()
      setError('No pudimos reproducirlo. Probá de nuevo.')
    }
  }
  useEffect(() => {
    failRef.current = onFail
  })

  useEffect(() => {
    if (mediaRef.current) mediaRef.current.volume = volume
  }, [volume])

  // Lo que se borra de la biblioteca sale de la cola; si era lo que sonaba, se detiene.
  if (currentId && !current) setQueue(EMPTY)
  else {
    const kept = keepOnly(queue, new Set(byId.keys()))
    if (kept !== queue) setQueue(kept)
  }
  useEffect(() => {
    if (currentId) return
    requestRef.current++
    mediaRef.current?.pause()
    sourceRef.current?.unload()
    ahead.close()
  }, [currentId, ahead])
  useEffect(
    () => () => {
      requestRef.current++
      sourceRef.current?.unload()
      sourceRef.current = null
      ahead.close()
    },
    [ahead],
  )

  // Al cambiar de app o cerrar la pestaña se guarda dónde quedó.
  useEffect(() => {
    const onHide = () => document.visibilityState === 'hidden' && savePosition()
    document.addEventListener('visibilitychange', onHide)
    return () => document.removeEventListener('visibilitychange', onHide)
  }, [savePosition])

  // Controles de la notificación y de la pantalla bloqueada, donde el navegador los tiene.
  const title = current?.title
  const artist = current?.artist
  const album = current?.album
  const artwork = current?.cover_url
  const artworkFile = artwork?.split('?')[0]
  useEffect(() => {
    if (!('mediaSession' in navigator)) return
    navigator.mediaSession.metadata = title
      ? new MediaMetadata({
          title,
          artist: artist ?? '',
          album: album ?? '',
          artwork: artwork ? [{ src: new URL(artwork, location.href).href }] : [],
        })
      : null
    // El enlace de la tapa cambia en cada consulta; solo importa si es otro archivo.
    // oxlint-disable-next-line react/exhaustive-deps
  }, [currentId, title, artist, album, artworkFile])

  useEffect(() => {
    if (!('mediaSession' in navigator)) return
    const handlers: [MediaSessionAction, MediaSessionActionHandler | null][] = [
      ['play', toggle],
      ['pause', toggle],
      ['previoustrack', previous],
      ['nexttrack', nextIndex !== null ? next : null],
      ['seekto', (details) => details.seekTime != null && seek(details.seekTime)],
    ]
    for (const [action, handler] of handlers) {
      try {
        navigator.mediaSession.setActionHandler(action, handler)
      } catch {
        // Este navegador no tiene ese control.
      }
    }
  }, [toggle, previous, next, nextIndex, seek])

  const value: Player = {
    signedIn,
    current,
    playing,
    loading,
    time,
    now,
    duration: duration || current?.duration_seconds || 0,
    volume,
    error,
    hasPrevious: current !== null,
    hasNext: nextIndex !== null,
    audioOnly,
    canAudioOnly,
    expanded,
    qualities,
    quality,
    upcoming,
    shuffled: queue.shuffled,
    repeat,
    autoplay,
    setAutoplay,
    sleep,
    setSleep,
    play,
    playEntry,
    enqueue,
    dequeue: (key) => setQueue(remove(queue, key)),
    advance: (key) => setQueue(moveUp(queue, key)),
    setShuffled: (shuffled) => setQueue(setShuffled(queue, shuffled)),
    setRepeat,
    toggle,
    next,
    previous,
    seek,
    setVolume,
    setAudioOnly,
    setExpanded,
    setQuality,
  }

  return (
    <PlayerContext value={value}>
      {children}
      <VideoStage visible={current?.kind === 'video' && !(audioOnly && canAudioOnly)}>
        {/* oxlint-disable-next-line jsx-a11y/media-has-caption */}
        <video
          ref={mediaRef}
          playsInline
          preload="auto"
          className="h-full w-full object-contain"
          onClick={() => (expanded ? toggle() : setExpanded(true))}
          onPlay={() => setPlaying(true)}
          onPause={() => {
            setPlaying(false)
            savePosition()
          }}
          onPlaying={() => {
            setError(null)
            setLoading(false)
          }}
          onWaiting={() => setLoading(true)}
          onTimeUpdate={(event) => {
            const media = event.currentTarget
            if (media.readyState < 1) return
            setTime(media.currentTime)
            // Cuenta lo escuchado de verdad: adelantar no suma.
            const listened = listenedRef.current
            const step = media.currentTime - listened.last
            if (step > 0 && step < 2) listened.seconds += step
            listened.last = media.currentTime
            if (listened.seconds >= COUNTS_AFTER_SECONDS) count()
            if (following && media.duration - media.currentTime < AHEAD_SECONDS) {
              ahead.prepare(following)
            }
            if (!media.paused && Date.now() - lastSaveRef.current > SAVE_EVERY_MS) {
              retriedRef.current = false // Ya anduvo un rato: si vuelve a fallar, reintenta.
              savePosition()
              lastSaveRef.current = Date.now()
            }
          }}
          onDurationChange={(event) => {
            const seconds = event.currentTarget.duration
            setDuration(Number.isFinite(seconds) ? seconds : 0)
          }}
          onEnded={onEnded}
          onError={(event) => event.currentTarget.src && onFail()}
        />
      </VideoStage>
    </PlayerContext>
  )
}
