import { useQuery } from '@tanstack/react-query'
import { ChevronDown } from 'lucide-react'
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
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <section
      aria-label="Letra"
      className="fixed inset-0 z-[6] flex flex-col bg-shell pb-[calc(6.75rem+env(safe-area-inset-bottom))]"
    >
      <div className="mx-auto flex w-full max-w-3xl items-center gap-2 px-4 pt-3">
        <h2 className="min-w-0 flex-1 truncate font-semibold">{item.title}</h2>
        <button type="button" className="btn-icon" aria-label="Cerrar letra" onClick={onClose}>
          <ChevronDown className="size-6" />
        </button>
      </div>
      <div ref={list} className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl px-4 pt-6 pb-[40vh] text-2xl leading-snug font-semibold md:text-4xl">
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
                className={`block w-full py-2 text-left transition-colors ${index === current ? 'text-ink' : 'text-soft/75 hover:text-soft'}`}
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
