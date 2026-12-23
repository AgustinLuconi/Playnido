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
  play: (item: MediaItem) => void
  toggle: () => void
  next: () => void
  previous: () => void
  seek: (seconds: number) => void
  setVolume: (volume: number) => void
}

const PlayerContext = createContext<Player | null>(null)

// eslint-disable-next-line react/only-export-components
export function usePlayer(): Player {
  const player = useContext(PlayerContext)
  if (!player) throw new Error('Falta PlayerProvider')
  return player
}

const VOLUME_KEY = 'volumen'

function savedVolume(): number {
  const value = Number(localStorage.getItem(VOLUME_KEY) ?? 1)
  return value >= 0 && value <= 1 ? value : 1
}

/** Reproduce la lista `items` en orden. Hay un solo <audio> para toda la app. */
export function PlayerProvider({ items, children }: { items: MediaItem[]; children: ReactNode }) {
  const audioRef = useRef<HTMLAudioElement>(null)
  const requestRef = useRef(0)
  const retriedRef = useRef(false)
  const [currentId, setCurrentId] = useState<string | null>(null)
  const [playing, setPlaying] = useState(false)
  const [loading, setLoading] = useState(false)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [volume, setVolumeState] = useState(savedVolume)
  const [error, setError] = useState<string | null>(null)

  const ready = useMemo(() => items.filter((item) => item.status === 'ready'), [items])
  const index = ready.findIndex((item) => item.id === currentId)
  const current = ready[index] ?? null
  const nextItem = index >= 0 ? ready[index + 1] : undefined
  const previousItem = index > 0 ? ready[index - 1] : undefined

  const load = useCallback(async (id: string, from = 0) => {
    const audio = audioRef.current
    if (!audio) return
    const request = ++requestRef.current
    audio.pause()
    setCurrentId(id)
    setTime(from)
    setError(null)
    setLoading(true)
    try {
      const { url } = await api.play(id)
      if (request !== requestRef.current) return // Mientras tanto se eligió otro tema.
      audio.src = url
      audio.currentTime = from
      await audio.play()
    } catch (reason) {
      if (request !== requestRef.current) return
      if (reason instanceof DOMException && reason.name === 'AbortError') return
      setError(
        reason instanceof DOMException && reason.name === 'NotAllowedError'
          ? 'Tocá reproducir para empezar.'
          : 'No pudimos reproducir este tema. Probá de nuevo.',
      )
    } finally {
      if (request === requestRef.current) setLoading(false)
    }
  }, [])

  const play = useCallback(
    (item: MediaItem) => {
      retriedRef.current = false
      void load(item.id)
    },
    [load],
  )

  const toggle = useCallback(() => {
    const audio = audioRef.current
    if (!audio || !currentId) return
    if (!audio.paused) audio.pause()
    else if (audio.src && !audio.error) void audio.play().catch(() => undefined)
    else void load(currentId, audio.currentTime || 0)
  }, [currentId, load])

  const seek = useCallback((seconds: number) => {
    const audio = audioRef.current
    if (!audio) return
    audio.currentTime = seconds
    setTime(seconds)
  }, [])

  const next = useCallback(() => {
    if (nextItem) play(nextItem)
  }, [nextItem, play])

  const previous = useCallback(() => {
    // Como en cualquier reproductor: primero vuelve al principio del tema.
    if ((audioRef.current?.currentTime ?? 0) > 3 || !previousItem) seek(0)
    else play(previousItem)
  }, [previousItem, play, seek])

  const setVolume = useCallback((value: number) => {
    setVolumeState(value)
    localStorage.setItem(VOLUME_KEY, String(value))
  }, [])

  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = volume
  }, [volume])

  // Si borran el tema que suena, se detiene.
  useEffect(() => {
    if (currentId && !current) {
      requestRef.current++
      audioRef.current?.pause()
      audioRef.current?.removeAttribute('src')
    }
  }, [currentId, current])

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

  const onError = () => {
    const audio = audioRef.current
    if (!audio?.src || !currentId) return
    // El enlace firmado vence: se pide otro una vez y sigue desde donde estaba.
    if (!retriedRef.current) {
      retriedRef.current = true
      void load(currentId, audio.currentTime || time)
    } else setError('No pudimos reproducir este tema. Probá de nuevo.')
  }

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
    play,
    toggle,
    next,
    previous,
    seek,
    setVolume,
  }

  return (
    <PlayerContext value={value}>
      {children}
      {/* oxlint-disable-next-line jsx-a11y/media-has-caption */}
      <audio
        ref={audioRef}
        preload="auto"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onPlaying={() => {
          setError(null)
          retriedRef.current = false
        }}
        onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
        onDurationChange={(event) => {
          const value = event.currentTarget.duration
          setDuration(Number.isFinite(value) ? value : 0)
        }}
        onEnded={next}
        onError={onError}
      />
    </PlayerContext>
  )
}
