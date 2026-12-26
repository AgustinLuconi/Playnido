/** La cola de reproducción, sin nada de React para poder probarla sola. */

export interface QueueEntry {
  /** Único en la cola: el mismo tema puede estar dos veces. */
  key: number
  id: string
  /** Lugar en el orden original, para volver a él al sacar la mezcla. */
  order: number
}

export interface Queue {
  entries: QueueEntry[]
  index: number
  shuffled: boolean
}

export type Repeat = 'off' | 'all' | 'one'

export const EMPTY: Queue = { entries: [], index: -1, shuffled: false }

let nextKey = 0

function shuffle<T>(list: T[], random: () => number): T[] {
  const result = [...list]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[result[i], result[j]] = [result[j]!, result[i]!]
  }
  return result
}

export function currentEntry(queue: Queue): QueueEntry | undefined {
  return queue.entries[queue.index]
}

/** Arma la cola con una lista. Sin `startId` y con mezcla, empieza por uno al azar. */
export function createQueue(
  ids: string[],
  startId: string | null,
  shuffled: boolean,
  random = Math.random,
): Queue {
  const entries = ids.map((id, order) => ({ key: nextKey++, id, order }))
  const start =
    startId !== null
      ? Math.max(0, ids.indexOf(startId))
      : shuffled
        ? Math.floor(random() * ids.length)
        : 0
  const queue = { entries, index: entries.length ? start : -1, shuffled: false }
  return shuffled ? setShuffled(queue, true, random) : queue
}

export function setShuffled(queue: Queue, shuffled: boolean, random = Math.random): Queue {
  const current = currentEntry(queue)
  if (!current) return { ...queue, shuffled }
  if (shuffled) {
    const rest = queue.entries.filter((entry) => entry !== current)
    return { entries: [current, ...shuffle(rest, random)], index: 0, shuffled }
  }
  const entries = queue.entries.toSorted((a, b) => a.order - b.order)
  return { entries, index: entries.indexOf(current), shuffled }
}

export function insert(queue: Queue, ids: string[], where: 'next' | 'last'): Queue {
  const current = currentEntry(queue)
  if (!current) return createQueue(ids, null, false)
  const at = where === 'next' ? queue.index + 1 : queue.entries.length
  const orders = queue.entries.map((entry) => entry.order).toSorted((a, b) => a - b)
  const from = where === 'next' ? current.order : orders.at(-1)!
  const to = orders.find((order) => order > from) ?? from + 1
  const added = ids.map((id, i) => ({
    key: nextKey++,
    id,
    order: from + ((to - from) * (i + 1)) / (ids.length + 1),
  }))
  return { ...queue, entries: queue.entries.toSpliced(at, 0, ...added) }
}

export function remove(queue: Queue, key: number): Queue {
  const at = queue.entries.findIndex((entry) => entry.key === key)
  if (at < 0 || at === queue.index) return queue
  return {
    ...queue,
    entries: queue.entries.toSpliced(at, 1),
    index: at < queue.index ? queue.index - 1 : queue.index,
  }
}

/** Adelanta uno en lo que viene. Lo que está sonando no se mueve. */
export function moveUp(queue: Queue, key: number): Queue {
  const at = queue.entries.findIndex((entry) => entry.key === key)
  if (at <= queue.index + 1) return queue
  const entries = [...queue.entries]
  ;[entries[at - 1], entries[at]] = [entries[at]!, entries[at - 1]!]
  return { ...queue, entries }
}

/** Saca de la cola lo que ya no se puede reproducir, menos lo que está sonando. */
export function keepOnly(queue: Queue, ids: Set<string>): Queue {
  const current = currentEntry(queue)
  if (queue.entries.every((entry) => entry === current || ids.has(entry.id))) return queue
  const entries = queue.entries.filter((entry) => entry === current || ids.has(entry.id))
  return { ...queue, entries, index: current ? entries.indexOf(current) : -1 }
}

/** El lugar siguiente (+1) o anterior (-1), dando la vuelta si se repite todo. */
export function neighbor(queue: Queue, step: 1 | -1, repeat: Repeat): number | null {
  const { entries, index } = queue
  if (index < 0) return null
  const target = index + step
  if (entries[target] && target >= 0) return target
  if (repeat !== 'all') return null
  return step === 1 ? 0 : entries.length - 1
}

/** El botón de repetir pasa por los tres modos. */
export const NEXT_MODE: Record<Repeat, Repeat> = { off: 'all', all: 'one', one: 'off' }
export const REPEAT_LABEL: Record<Repeat, string> = {
  off: 'Sin repetir',
  all: 'Repetir todo',
  one: 'Repetir este',
}
