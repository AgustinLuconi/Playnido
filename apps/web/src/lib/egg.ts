/** Dibuja un huevo distinto para cada tema sin tapa. El mismo id da siempre el mismo huevo. */

// Cáscara y manchas de aves de Sudamérica: martineta, zorzal, inambú, tero, hornero y calandria.
const EGGS = [
  ['#2f9c8b', '#1b6a60'],
  ['#9fcfc4', '#8a4f35'],
  ['#8d6a86', '#5b3a56'],
  ['#a8a065', '#3d3a26'],
  ['#eadfcb', '#b98a5c'],
  ['#a9c3d6', '#6d4a3a'],
] as const

export interface Egg {
  shell: string
  speck: string
  tilt: number
  specks: { x: number; y: number; r: number }[]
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

export function eggFor(id: string): Egg {
  const random = randomFor(id)
  const [shell, speck] = EGGS[Math.floor(random() * EGGS.length)] ?? EGGS[0]
  return {
    shell,
    speck,
    tilt: Math.round(random() * 50 - 25),
    specks: Array.from({ length: 22 }, () => ({
      x: 12 + random() * 40,
      // Las manchas se juntan en la parte ancha, como en los huevos de verdad.
      y: 8 + Math.sqrt(random()) * 48,
      r: 0.7 + random() ** 2 * 3.4,
    })),
  }
}
