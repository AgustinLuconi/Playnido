/** Letras: texto común, o LRC, donde cada línea dice en qué momento va: `[01:23.45]Texto`. */

export interface LyricLine {
  /** Segundos desde el principio, o null si la letra no tiene tiempos. */
  at: number | null
  text: string
}

const STAMP = /^\s*\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/
const TAG = /^\s*\[([a-z#]+):(.*)\]\s*$/i

export function parseLyrics(text: string): LyricLine[] {
  const plain: LyricLine[] = []
  const timed: { at: number; text: string }[] = []
  let offset = 0
  for (const line of text.split('\n')) {
    const tag = TAG.exec(line)
    if (tag) {
      // [offset:+500] adelanta la letra medio segundo. Los demás datos no se muestran.
      if (tag[1]!.toLowerCase() === 'offset') offset = (Number(tag[2]) || 0) / 1000
      continue
    }
    const stamps: number[] = []
    let rest = line
    for (let stamp = STAMP.exec(rest); stamp; stamp = STAMP.exec(rest)) {
      stamps.push(Number(stamp[1]) * 60 + Number(stamp[2]!.replace(':', '.')))
      rest = rest.slice(stamp[0].length)
    }
    // Algunos archivos marcan también cada palabra: <00:12.34>
    rest = rest.replace(/<\d+:\d+(?:[.:]\d+)?>/g, '').trim()
    for (const at of stamps) timed.push({ at, text: rest })
    if (!stamps.length) plain.push({ at: null, text: rest })
  }
  if (!timed.length) {
    const filled = (line: LyricLine) => line.text !== ''
    return plain.slice(plain.findIndex(filled), plain.findLastIndex(filled) + 1)
  }
  return timed
    .map(({ at, text }) => ({ at: Math.max(0, at - offset), text }))
    .toSorted((a, b) => a.at - b.at)
}

/** Cuál va en este momento, o -1 si todavía no empezó o no tiene tiempos. */
export function lineAt(lines: LyricLine[], time: number): number {
  return lines.findLastIndex(({ at }) => at !== null && at <= time)
}
