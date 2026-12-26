import { LoaderCircle, Pause, Play } from 'lucide-react'
import type { CSSProperties } from 'react'
import { formatTime } from '../lib/format.ts'
import { usePlayer } from './PlayerContext.tsx'

// oxlint-disable-next-line react/only-export-components
export const fill = (value: number, max: number) =>
  ({ '--fill': `${max ? Math.min(100, (value / max) * 100) : 0}%` }) as CSSProperties

export function PlayButton({ large = false }: { large?: boolean }) {
  const player = usePlayer()
  const icon = large ? 'size-9' : 'size-6'
  return (
    <button
      type="button"
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-teal text-on-teal transition-colors hover:bg-ink hover:text-shell ${large ? 'size-18' : 'size-11'}`}
      onClick={player.toggle}
      aria-label={player.playing ? 'Pausar' : 'Reproducir'}
    >
      {player.loading ? (
        <LoaderCircle className={`${icon} animate-spin`} />
      ) : player.playing ? (
        <Pause className={`${icon} fill-current`} />
      ) : (
        <Play className={`${icon} translate-x-px fill-current`} />
      )}
    </button>
  )
}

export function Seek({ className = '' }: { className?: string }) {
  const { time, duration, seek } = usePlayer()
  const position = Math.min(time, duration)
  return (
    <input
      type="range"
      aria-label="Posición"
      aria-valuetext={`${formatTime(position)} de ${formatTime(duration)}`}
      className={`range ${className}`}
      min={0}
      max={duration || 1}
      step={0.1}
      value={position}
      style={fill(position, duration)}
      onChange={(event) => seek(Number(event.target.value))}
    />
  )
}
