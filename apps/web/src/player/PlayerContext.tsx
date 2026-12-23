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
import { VideoStage } from './VideoStage.tsx'
import { remembersPosition, startPosition } from './resume.ts'
import { AUTO, MediaSource, type Quality } from './source.ts'

interface Player {
  current: MediaItem | null
  playing: boolean
  loading: boolean
  time: number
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
  play: (item: MediaItem) => void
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
const SAVE_EVERY_MS = 10_000

function savedVolume(): number {
  const value = Number(localStorage.getItem(VOLUME_KEY) ?? 1)
  return value >= 0 && value <= 1 ? value : 1
}

/**
 * Reproduce la biblioteca. Hay un solo elemento <video> para toda la app: también suena la música
 * ahí, y nunca se mueve de lugar en la página porque eso cortaría la reproducción.
 */
export function PlayerProvider({ items, children }: { items: MediaItem[]; children: ReactNode }) {
  const mediaRef = useRef<HTMLVideoElement>(null)
  const sourceRef = useRef<MediaSource>(null)
  const requestRef = useRef(0)
  const retriedRef = useRef(false)
  const failRef = useRef<() => void>(() => undefined)
  // Lo que se guardó en esta visita es más nuevo que lo que vino con la lista.
  const positionsRef = useRef(new Map<string, number>())
  const lastSaveRef = useRef(0)
  const [currentId, setCurrentId] = useState<string | null>(null)
  const [playing, setPlaying] = useState(false)
  const [loading, setLoading] = useState(false)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [volume, setVolumeState] = useState(savedVolume)
  const [error, setError] = useState<string | null>(null)
  const [audioOnly, setAudioOnlyState] = useState(false)
  const [canAudioOnly, setCanAudioOnly] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [qualities, setQualities] = useState<Quality[]>([])
  const [quality, setQualityState] = useState(AUTO)

  const current = useMemo(
    () => items.find((item) => item.id === currentId && item.status === 'ready') ?? null,
    [items, currentId],
  )
  // Después de un tema viene otro tema, y después de un video, otro video.
  const queue = useMemo(
    () => items.filter((item) => item.status === 'ready' && item.kind === current?.kind),
    [items, current?.kind],
  )
  const index = current ? queue.indexOf(current) : -1
  const nextItem = index >= 0 ? queue[index + 1] : undefined
  const previousItem = index > 0 ? queue[index - 1] : undefined

  const savePosition = useCallback(() => {
    const seconds = mediaRef.current?.currentTime ?? 0
    // Mientras carga, currentTime vale 0 y pisaría lo guardado.
    if (!current || !remembersPosition(current) || (mediaRef.current?.readyState ?? 0) < 1) return
    lastSaveRef.current = Date.now()
    if (positionsRef.current.get(current.id) === seconds) return
    positionsRef.current.set(current.id, seconds)
    void api.savePosition(current.id, seconds)
  }, [current])

  const load = useCallback(async (item: MediaItem, from: number, withoutImage: boolean) => {
    const media = mediaRef.current
    if (!media) return
    sourceRef.current ??= new MediaSource(media, setQualities, () => failRef.current())
    const source = sourceRef.current
    const request = ++requestRef.current
    const isCurrent = () => request === requestRef.current
    media.pause()
    setCurrentId(item.id)
    setTime(from)
    setError(null)
    setLoading(true)
    setQualityState(AUTO)
    lastSaveRef.current = Date.now()
    try {
      const { type, url, audio_url } = await api.play(item.id)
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
  }, [])

  const start = useCallback(
    (item: MediaItem) => {
      savePosition()
      retriedRef.current = false
      const saved = positionsRef.current.get(item.id) ?? item.position_seconds
      void load(item, startPosition(item, saved), audioOnly)
    },
    [load, savePosition, audioOnly],
  )

  const play = useCallback(
    (item: MediaItem) => {
      start(item)
      setExpanded(item.kind === 'video' && !audioOnly)
    },
    [start, audioOnly],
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

  const toggle = useCallback(() => {
    const media = mediaRef.current
    if (!media || !current) return
    if (!media.paused) media.pause()
    else if (media.currentSrc && !media.error && !error) {
      void media.play().catch(() => undefined)
    } else void load(current, time, audioOnly)
  }, [current, load, time, audioOnly, error])

  const seek = useCallback((seconds: number) => {
    const media = mediaRef.current
    if (!media) return
    media.currentTime = seconds
    setTime(seconds)
  }, [])

  const next = useCallback(() => {
    if (nextItem) start(nextItem)
  }, [nextItem, start])

  const previous = useCallback(() => {
    // Como en cualquier reproductor: primero vuelve al principio.
    if ((mediaRef.current?.currentTime ?? 0) > 3 || !previousItem) seek(0)
    else start(previousItem)
  }, [previousItem, start, seek])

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

  // Si borran lo que suena, o se sale de la cuenta, se detiene.
  useEffect(() => {
    if (currentId && !current) {
      requestRef.current++
      mediaRef.current?.pause()
      sourceRef.current?.unload()
    }
  }, [currentId, current])
  useEffect(
    () => () => {
      requestRef.current++
      sourceRef.current?.unload()
      sourceRef.current = null
    },
    [],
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
    // El enlace de la tapa cambia en cada consulta; alcanza con el que había al empezar.
    // oxlint-disable-next-line react/exhaustive-deps
  }, [currentId, title, artist, album])

  useEffect(() => {
    if (!('mediaSession' in navigator)) return
    const handlers: [MediaSessionAction, MediaSessionActionHandler | null][] = [
      ['play', toggle],
      ['pause', toggle],
      ['previoustrack', previous],
      ['nexttrack', nextItem ? next : null],
      ['seekto', (details) => details.seekTime != null && seek(details.seekTime)],
    ]
    for (const [action, handler] of handlers) {
      try {
        navigator.mediaSession.setActionHandler(action, handler)
      } catch {
        // Este navegador no tiene ese control.
      }
    }
  }, [toggle, previous, next, nextItem, seek])

  const value: Player = {
    current,
    playing,
    loading,
    time,
    duration: duration || current?.duration_seconds || 0,
    volume,
    error,
    hasPrevious: index >= 0,
    hasNext: Boolean(nextItem),
    audioOnly,
    canAudioOnly,
    expanded,
    qualities,
    quality,
    play,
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
          onEnded={next}
          onError={(event) => event.currentTarget.src && onFail()}
        />
      </VideoStage>
    </PlayerContext>
  )
}
