import type { MediaItem } from '../lib/api.ts'

const LONG_AUDIO = 10 * 60

/** La música corta siempre arranca de cero; los videos y los audios largos siguen donde quedaron. */
export function remembersPosition(item: MediaItem): boolean {
  return item.kind === 'video' || (item.duration_seconds ?? 0) >= LONG_AUDIO
}

/** Dónde empezar. Si ya lo había terminado (o casi), vuelve al principio. */
export function startPosition(item: MediaItem, seconds: number): number {
  const duration = item.duration_seconds ?? 0
  if (!remembersPosition(item) || seconds < 5) return 0
  return seconds > duration - Math.min(15, duration * 0.05) ? 0 : seconds
}
