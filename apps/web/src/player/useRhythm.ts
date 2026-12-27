import { useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, type RefObject } from 'react'
import { api, type MediaItem } from '../lib/api.ts'
import { pulseAt, type Pulse } from '../lib/rhythm.ts'
import { usePlayer } from './PlayerContext.tsx'

/**
 * Mueve lo que está dentro de `ref` con los golpes de la música. En cada cuadro anota en variables
 * de CSS cómo se siente ese momento; `index.css` decide qué hace cada cosa con eso. Sin ritmo, todo
 * se mueve con la velocidad propia del tema.
 *
 * Devuelve lo mismo para lo que se dibuja a mano, o `null` si el tema no tiene un ritmo claro.
 */
export function useRhythm(
  ref: RefObject<HTMLElement | null>,
  item: MediaItem,
): (() => Pulse) | null {
  const { playing, now } = usePlayer()
  const { data: rhythm } = useQuery({
    queryKey: ['rhythm', item.id],
    queryFn: () => api.rhythm(item.id),
    enabled: item.has_rhythm,
    staleTime: Infinity,
  })
  useEffect(() => {
    const element = ref.current
    if (!element || !rhythm) return
    element.dataset.rhythm = ''
    let frame = 0
    const draw = () => {
      const { beat, sway, hop, waves } = pulseAt(rhythm, now())
      const set = (name: string, value: number) =>
        element.style.setProperty(name, value.toFixed(3))
      set('--beat', beat)
      set('--sway', sway)
      set('--hop', hop)
      waves.forEach(({ size, glow }, index) => {
        set(`--wave-${index + 1}`, size)
        set(`--glow-${index + 1}`, glow)
      })
      if (playing) frame = requestAnimationFrame(draw)
    }
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) draw()
    return () => {
      cancelAnimationFrame(frame)
      delete element.dataset.rhythm
    }
  }, [ref, rhythm, playing, now])
  const pulse = useCallback(
    () => pulseAt(rhythm ?? { beats: [], force: [] }, now()),
    [rhythm, now],
  )
  return rhythm ? pulse : null
}
