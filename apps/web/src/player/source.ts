import type Hls from 'hls.js'

export interface Quality {
  /** Posición en la lista de calidades, o -1 para automática. */
  level: number
  label: string
}

export const AUTO = -1

/**
 * Carga archivos comunes y listas HLS en el reproductor. Chrome y Firefox necesitan hls.js, que
 * se baja solo la primera vez que hace falta. Safari en iPhone las reproduce por su cuenta.
 */
export class MediaSource {
  private hls: Hls | null = null
  private media: HTMLMediaElement
  private onQualities: (qualities: Quality[]) => void
  private onFail: () => void

  constructor(
    media: HTMLMediaElement,
    onQualities: (qualities: Quality[]) => void,
    onFail: () => void,
  ) {
    this.media = media
    this.onQualities = onQualities
    this.onFail = onFail
  }

  async load(type: 'file' | 'hls', url: string, from: number, isCurrent: () => boolean) {
    this.unload()
    if (type === 'hls') {
      const { default: HlsPlayer } = await import('hls.js')
      if (!isCurrent()) return
      if (HlsPlayer.isSupported()) {
        const hls = new HlsPlayer({ startPosition: from, capLevelToPlayerSize: true })
        this.hls = hls
        hls.on(HlsPlayer.Events.MANIFEST_PARSED, () => {
          const levels = hls.levels.map(({ width, height }, level) => ({
            level,
            label: `${Math.min(width, height)}p`,
          }))
          this.onQualities(
            levels.length > 1 ? [{ level: AUTO, label: 'Automática' }, ...levels.toReversed()] : [],
          )
        })
        hls.on(HlsPlayer.Events.ERROR, (_, data) => {
          if (!data.fatal) return
          if (data.type === HlsPlayer.ErrorTypes.MEDIA_ERROR) hls.recoverMediaError()
          else this.onFail()
        })
        hls.loadSource(url)
        hls.attachMedia(this.media)
        return
      }
    }
    this.media.src = url
    this.media.currentTime = from
  }

  setQuality(level: number) {
    if (this.hls) {
      // Si se elige una calidad a mano, no la limita el tamaño de la ventana.
      this.hls.capLevelToPlayerSize = level === AUTO
      if (level === AUTO) this.hls.nextLevel = AUTO
      // `nextLevel` primero gasta lo ya bajado: con internet lento parecía que no hacía nada.
      else this.hls.currentLevel = level
    }
  }

  unload() {
    this.hls?.destroy()
    this.hls = null
    this.media.removeAttribute('src')
    this.onQualities([])
  }
}
