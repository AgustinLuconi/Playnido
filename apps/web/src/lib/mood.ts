import { eggFor, randomFor } from './egg.ts'

/**
 * El carácter de cada tema: sus colores, cómo se mueve y a qué velocidad. El mismo id da siempre lo
 * mismo, también en la app del teléfono. La velocidad se usa si el tema no tiene un ritmo claro; si
 * lo tiene, manda la música (`rhythm.ts`).
 */

// Con qué colores se junta cada cáscara, en el mismo orden que los huevos de `egg.ts`.
const COMPANIONS: Record<string, readonly (readonly [string, string])[]> = {
  '#2f9c8b': [['#f2c35b', '#6fb6e0'], ['#f08a6c', '#f6d98a'], ['#b9a2e8', '#7fd8a8']],
  '#9fcfc4': [['#f4a98c', '#f5dc8c'], ['#8fb4ee', '#c9b0ec'], ['#a8d86e', '#f2c35b']],
  '#8d6a86': [['#f08aa8', '#f2b35b'], ['#6fb6e0', '#c9a0e8'], ['#f08a6c', '#b78ad8']],
  '#a8a065': [['#e8c04a', '#7fc48a'], ['#e98f5a', '#d8c86a'], ['#6fbcb0', '#c4cf6a']],
  '#eadfcb': [['#f2a66a', '#f0cf7a'], ['#f0a0a0', '#b8d4a8'], ['#a9d0e8', '#f4c8a0']],
  '#a9c3d6': [['#f0b07a', '#8fa8ee'], ['#c4b0ee', '#8fd8d0'], ['#f4d47a', '#f09a9a']],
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
  const { shell } = eggFor(id)
  const options = COMPANIONS[shell] ?? []
  const [second, third] = options[Math.floor(random() * options.length)] ?? [shell, shell]
  return {
    colors: [shell, second, third],
    move: MOVES[Math.floor(random() * MOVES.length)] ?? 'hamaca',
    tempo: Math.round((1.8 + random() * 1.4) * 10) / 10,
  }
}
