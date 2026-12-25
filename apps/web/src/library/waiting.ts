import type { MediaItem } from '../lib/api.ts'

/** Si es un video que todavía nadie empezó a convertir. La música no informa su avance. */
export const isWaiting = (item: MediaItem) =>
  item.status === 'processing' && item.kind === 'video' && item.progress === 0

const firstSeen = new Map<string, number>()

/**
 * Cada cuánto preguntar cómo va. Un video puede esperar horas a que se prenda la compu que los
 * convierte: después de un minuto quieto se pregunta menos, así el servidor puede dormir.
 */
export function refreshEvery(items: MediaItem[]): number | false {
  const converting = items.filter((item) => item.status === 'processing')
  if (!converting.length) return false
  const now = Date.now()
  const stuck = converting.filter((item) => {
    if (!isWaiting(item)) return false
    if (!firstSeen.has(item.id)) firstSeen.set(item.id, now)
    return now - (firstSeen.get(item.id) ?? now) > 60_000
  })
  return stuck.length === converting.length ? 60_000 : 2000
}
