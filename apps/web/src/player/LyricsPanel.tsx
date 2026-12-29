import { useQuery } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { useEffect, useMemo, useRef } from 'react'
import { api, type MediaItem } from '../lib/api.ts'
import { lineAt, parseLyrics } from '../lib/lrc.ts'
import { usePlayer } from './PlayerContext.tsx'

/** La letra de lo que suena. Si tiene tiempos, acompaña a la música y se puede tocar una línea. */
export function LyricsPanel({ item, onClose }: { item: MediaItem; onClose: () => void }) {
  const player = usePlayer()
  const lyrics = useQuery({ queryKey: ['lyrics', item.id], queryFn: () => api.lyrics(item.id) })
  const lines = useMemo(() => parseLyrics(lyrics.data?.text ?? ''), [lyrics.data])
  const current = lineAt(lines, player.time)
  const list = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    list.current
      ?.querySelector('[aria-current]')
      ?.scrollIntoView({ block: 'center', behavior: calm ? 'instant' : 'smooth' })
  }, [current])

  return (
    <section
      aria-label="Letra"
      className="flex min-h-0 flex-1 flex-col"
    >
      <button
        type="button"
        className="btn-quiet -ml-3 self-start px-3"
        aria-label="Cerrar letra"
        onClick={onClose}
      >
        <X className="size-5" aria-hidden="true" />
        Letra
      </button>
      <div ref={list} className="min-h-0 flex-1 overflow-y-auto">
        <div className="pt-3 pb-[30vh] text-2xl leading-snug font-semibold md:text-4xl">
          {lyrics.isPending && <p className="text-soft">Cargando…</p>}
          {lyrics.error && (
            <p role="alert" className="text-base text-alert">
              {lyrics.error.message}
            </p>
          )}
          {lines.map(({ at, text }, index) =>
            at === null ? (
              <p key={index} className="min-h-[1.4em] py-1">
                {text}
              </p>
            ) : (
              <button
                key={index}
                type="button"
                aria-current={index === current || undefined}
                onClick={() => player.seek(at)}
                className={`block w-full py-2 text-left transition-colors ${index === current ? 'text-ink' : 'text-ink/55 hover:text-ink/80'}`}
              >
                {text || <span aria-label="Música">♪</span>}
              </button>
            ),
          )}
        </div>
      </div>
    </section>
  )
}
