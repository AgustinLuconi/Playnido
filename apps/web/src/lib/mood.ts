import { birdFor, randomFor, type BirdName } from './bird.ts'

/**
 * El carácter de cada tema: sus colores, cómo se mueve y a qué velocidad. El mismo id da siempre lo
 * mismo, también en la app del teléfono. La velocidad se usa si el tema no tiene un ritmo claro; si
 * lo tiene, manda la música (`rhythm.ts`).
 */

// Con qué colores se junta el de cada ave de `bird.ts`.
const COMPANIONS: Record<BirdName, readonly (readonly [string, string])[]> = {
  cardenal: [['#f2c35b', '#6fb6e0'], ['#f08a6c', '#f6d98a'], ['#b9a2e8', '#a8d86e']],
  hornero: [['#f4a98c', '#f5dc8c'], ['#7fd8c0', '#c9b0ec'], ['#f0b07a', '#a8d86e']],
  benteveo: [['#f08aa8', '#f2b35b'], ['#6fb6e0', '#f4d47a'], ['#8fd8d0', '#f09a9a']],
  naranjero: [['#7fc48a', '#6fb6e0'], ['#f08a6c', '#c4b0ee'], ['#6fbcb0', '#f0a0a0']],
  calandria: [['#f0cf7a', '#8fb4ee'], ['#b8d4a8', '#c9a0e8'], ['#6fbcb0', '#f4d47a']],
  tucan: [['#f2c35b', '#7fd8c0'], ['#8fb4ee', '#f4c8a0'], ['#f0a0a0', '#6fbcb0']],
  colibri: [['#f4d47a', '#a9d0e8'], ['#c4b0ee', '#8fd8d0'], ['#f2a66a', '#b9a2e8']],
  lechucita: [['#f0b07a', '#c4b0ee'], ['#7fd8c0', '#f4d47a'], ['#f08aa8', '#8fd8d0']],
}

const MOVES = ['hamaca', 'salto', 'vaiven', 'latido'] as const

export interface Mood {
  colors: [string, string, string]
  move: (typeof MOVES)[number]
  /** Lo que tarda cada movimiento, en segundos. */
  tempo: number
}

export function moodFor(id: string): Mood {
  const random = randomFor(`${id}/animo`)
  const { name, color } = birdFor(id)
  const options = COMPANIONS[name]
  const [second, third] = options[Math.floor(random() * options.length)] ?? [color, color]
  return {
    colors: [color, second, third],
    move: MOVES[Math.floor(random() * MOVES.length)] ?? 'hamaca',
    tempo: Math.round((1.8 + random() * 1.4) * 10) / 10,
  }
}
