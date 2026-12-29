/** Le da un ave a cada tema sin tapa y a cada persona. El mismo id da siempre la misma. */

// Aves de Sudamérica, con un color que las hace resaltar. En el mismo orden que en el teléfono.
export const BIRDS = [
  ['cardenal', '#7fc8b8'],
  ['hornero', '#8fbce8'],
  ['benteveo', '#b3a2e6'],
  ['naranjero', '#f2cf6b'],
  ['calandria', '#f0a58c'],
  ['tucan', '#a6d46e'],
  ['colibri', '#f4a3b5'],
  ['lechucita', '#7f8fd0'],
] as const

export type BirdName = (typeof BIRDS)[number][0]

export interface Bird {
  name: BirdName
  color: string
}

/** Números que parecen al azar y son siempre los mismos para cada id. */
export function randomFor(id: string): () => number {
  let state = 2166136261
  for (const char of id) state = Math.imul(state ^ char.charCodeAt(0), 16777619)
  return () => {
    state = Math.imul(state ^ (state >>> 15), 2246822519) + 0x6d2b79f5
    return ((state ^ (state >>> 13)) >>> 0) / 4294967296
  }
}

export function birdFor(id: string): Bird {
  const [name, color] = BIRDS[Math.floor(randomFor(id)() * BIRDS.length)] ?? BIRDS[0]
  return { name, color }
}
