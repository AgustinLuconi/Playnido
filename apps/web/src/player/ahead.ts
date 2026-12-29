import { api, type MediaItem, type PlaySource } from '../lib/api.ts'

/** Lo más largo que se baja entero por adelantado. Más que esto ocuparía mucha memoria. */
const MAX_SECONDS = 15 * 60

interface Next {
  id: string
  source: Promise<PlaySource | null>
  /** El archivo ya bajado, si llegó a tiempo. */
  file: string | null
  controller: AbortController
}

/**
 * Prepara lo que sigue mientras termina lo que suena, para pasar casi sin silencio. Un solo
 * reproductor no puede cargar dos cosas, así que el archivo se baja aparte.
 */
export class Ahead {
  private next: Next | null = null
  /** El que está sonando: se suelta recién cuando empieza otro. */
  private playing: string | null = null

  prepare(item: MediaItem) {
    if (this.next?.id === item.id) return
    this.forget()
    const controller = new AbortController()
    const next: Next = {
      id: item.id,
      source: api.play(item.id).catch(() => null),
      file: null,
      controller,
    }
    this.next = next
    void next.source.then(async (source) => {
      if (source?.type !== 'file' || (item.duration_seconds ?? Infinity) > MAX_SECONDS) return
      try {
        const response = await fetch(source.url, { signal: controller.signal })
        if (!response.ok) return
        const file = await response.blob()
        if (!controller.signal.aborted) next.file = URL.createObjectURL(file)
      } catch {
        // Sin el archivo alcanza con el enlace.
      }
    })
  }

  /** De dónde sacar `id`. Sirve una vez: si falla, se pide de nuevo. */
  async take(id: string): Promise<PlaySource> {
    const next = this.next?.id === id ? this.next : null
    if (next) this.next = null
    else this.forget()
    next?.controller.abort()
    if (this.playing) URL.revokeObjectURL(this.playing)
    const file = (this.playing = next?.file ?? null)
    const source = (await next?.source) ?? (await api.play(id))
    return file ? { ...source, url: file } : source
  }

  forget() {
    this.next?.controller.abort()
    if (this.next?.file) URL.revokeObjectURL(this.next.file)
    this.next = null
  }

  close() {
    this.forget()
    if (this.playing) URL.revokeObjectURL(this.playing)
    this.playing = null
  }
}
