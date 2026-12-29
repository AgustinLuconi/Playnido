/** Los golpes de un tema, que el servidor busca al convertirlo. */
export interface Rhythm {
  /** En qué segundo cae cada uno. */
  beats: number[]
  /** Cuánto suena cada uno, de 0 a 9. */
  force: number[]
}

/** Cómo se siente la música en un momento. Todo va de 0 a 1, salvo `sway`. */
export interface Pulse {
  /** Salta con cada golpe y se apaga enseguida. */
  beat: number
  /** Va de -1 a 1: llega a un lado justo en un golpe y al otro lado en el siguiente. */
  sway: number
  /** Un salto que despega en un golpe y aterriza en el siguiente. */
  hop: number
  /** Las ondas del último golpe y del anterior: cuánto crecieron y cuánto se ven. */
  waves: { size: number; glow: number }[]
}

/** Sin moverse. */
export const STILL: Pulse = {
  beat: 0,
  sway: 0,
  hop: 0,
  waves: [
    { size: 0, glow: 0 },
    { size: 0, glow: 0 },
  ],
}
// Si el próximo golpe tarda más que esto, hubo un silencio: no se lo espera moviéndose.
const LONGEST = 1.2
const FADE = 0.4

/** Igual que en la app del teléfono (`rhythm.dart`). */
export function pulseAt({ beats, force }: Rhythm, time: number): Pulse {
  const last = lastBefore(beats, time)
  const start = beats[last]
  if (start === undefined) return STILL
  const gap = Math.min(LONGEST, (beats[last + 1] ?? start + LONGEST / 2) - start)
  const elapsed = time - start
  const phase = Math.min(1, elapsed / gap)
  const strength = (at: number) => (force[at] ?? 0) / 9
  const from = strength(last)
  const to = last + 1 < beats.length ? strength(last + 1) : 0
  const calm = Math.max(0, 1 - Math.max(0, elapsed - gap) / FADE)
  const amount = (from + (to - from) * phase) * calm
  return {
    beat: from * Math.exp(-4 * (elapsed / gap)),
    sway: amount * Math.cos(Math.PI * phase) * (last % 2 ? -1 : 1),
    hop: amount * Math.sin(Math.PI * phase),
    waves: [last, last - 1].map((at) => {
      const size = Math.min(1, (time - (beats[at] ?? -Infinity)) / (gap * 2))
      return { size, glow: strength(at) * (1 - size) }
    }),
  }
}

/** Un vaivén parejo, para lo que no tiene un ritmo claro. `gap` es lo que tarda cada golpe. */
export function steadyPulse(time: number, gap: number): Pulse {
  const even = Math.floor(time / gap / 2) * 2
  const beats = [0, 1, 2].map((at) => (even + at) * gap)
  return pulseAt({ beats, force: [5, 5, 5] }, time)
}

/** El último golpe que ya sonó, o -1. */
function lastBefore(beats: number[], time: number): number {
  let low = 0
  let high = beats.length
  while (low < high) {
    const middle = (low + high) >> 1
    if ((beats[middle] ?? Infinity) <= time) low = middle + 1
    else high = middle
  }
  return low - 1
}
