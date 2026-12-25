import { ChevronDown, Headphones, Maximize, PictureInPicture2 } from 'lucide-react'
import { useCallback, useEffect, useRef, type ReactNode } from 'react'
import { useBackToClose } from '../lib/useBackToClose.ts'
import { VideoLight } from './VideoLight.tsx'
import { usePlayer } from './PlayerContext.tsx'

/** El video a pantalla completa de la app, o chico en una esquina mientras se busca otra cosa. */
export function VideoStage({ visible, children }: { visible: boolean; children: ReactNode }) {
  const player = usePlayer()
  const ref = useRef<HTMLDivElement>(null)
  const { expanded, setExpanded } = player
  const video = () => ref.current?.querySelector('video') ?? null

  useEffect(() => {
    if (!visible || !expanded) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.fullscreenElement) setExpanded(false)
    }
    window.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [visible, expanded, setExpanded])

  const fullscreen = () => {
    const element = video() as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null
    if (!element) return
    if (element.requestFullscreen) void element.requestFullscreen().catch(() => undefined)
    else element.webkitEnterFullscreen?.() // iPhone
  }
  const float = () =>
    void video()
      ?.requestPictureInPicture()
      .then(() => setExpanded(false))
      .catch(() => undefined)

  const open = visible && expanded
  const shrink = useCallback(() => setExpanded(false), [setExpanded])
  useBackToClose('video', open, shrink)

  return (
    <section
      ref={ref}
      aria-label="Video"
      hidden={!visible}
      data-stage={open ? 'open' : undefined}
      className={
        !visible
          ? ''
          : open
            ? 'fixed inset-0 z-[5] flex flex-col overflow-hidden bg-black pb-[calc(var(--bar-h)+var(--safe))] text-white'
            : 'fixed right-3 bottom-[calc(var(--nav-h)+var(--bar-h)+var(--safe)+0.75rem)] z-[5] aspect-video w-44 overflow-hidden rounded-lg bg-black shadow-xl md:w-72'
      }
    >
      {open && <VideoLight video={video} playing={player.playing} />}
      {open && (
        <div className="relative flex items-center gap-1 px-2 py-2 [&_button]:text-white [&_button:hover]:bg-white/20">
          <button
            type="button"
            className="btn-icon mr-auto"
            aria-label="Achicar video"
            title="Achicar"
            onClick={() => setExpanded(false)}
          >
            <ChevronDown className="size-6" />
          </button>
          {player.qualities.length > 0 && (
            <select
              aria-label="Calidad"
              value={player.quality}
              onChange={(event) => player.setQuality(Number(event.target.value))}
              className="min-h-11 rounded-full bg-transparent px-1 font-medium sm:px-3 hover:bg-white/20 [&>option]:text-black"
            >
              {player.qualities.map(({ level, label }) => (
                <option key={level} value={level}>
                  {label}
                </option>
              ))}
            </select>
          )}
          {player.canAudioOnly && (
            <button
              type="button"
              className="btn-quiet px-3"
              onClick={() => player.setAudioOnly(true)}
            >
              <Headphones className="size-5" aria-hidden="true" />
              Solo audio
            </button>
          )}
          {document.pictureInPictureEnabled && (
            <button
              type="button"
              className="btn-icon"
              aria-label="Ventana flotante"
              title="Ventana flotante"
              onClick={float}
            >
              <PictureInPicture2 className="size-5" />
            </button>
          )}
          <button
            type="button"
            className="btn-icon"
            aria-label="Pantalla completa"
            title="Pantalla completa"
            onClick={fullscreen}
          >
            <Maximize className="size-5" />
          </button>
        </div>
      )}
      <div className={open ? 'relative min-h-0 flex-1' : 'h-full'}>{children}</div>
    </section>
  )
}
