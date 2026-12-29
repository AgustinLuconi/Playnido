import { useEffect, useRef, type CSSProperties } from 'react'
import type { MediaItem } from '../lib/api.ts'
import { birdFor } from '../lib/bird.ts'
import { moodFor } from '../lib/mood.ts'
import type { Pulse } from '../lib/rhythm.ts'
import { Bird, DancingBird } from './Bird.tsx'

// El enlace firmado de la tapa cambia en cada consulta: se guarda el primero para no
// volver a bajar la imagen todo el tiempo. Si la cambian, cambia el nombre del archivo.
const covers = new Map<string, { url: string; until: number }>()
const FIVE_HOURS = 5 * 3600 * 1000

const fileOf = (url: string) => url.split('?')[0]

function coverUrl(item: MediaItem): string | null {
  if (!item.cover_url) return null
  const saved = covers.get(item.id)
  if (saved && saved.until > Date.now() && fileOf(saved.url) === fileOf(item.cover_url)) {
    return saved.url
  }
  covers.set(item.id, { url: item.cover_url, until: Date.now() + FIVE_HOURS })
  return item.cover_url
}

/** La tapa, o un ave sobre su propio color si no tiene. `className` da el tamaño. */
export function Cover({ item, className }: { item: MediaItem; className: string }) {
  const url = coverUrl(item)
  if (url)
    return <img src={url} alt="" className={`${className} rounded-md object-cover`} loading="lazy" />
  return (
    <span className={`${className} bird-tint grid place-items-center overflow-hidden rounded-md`} style={tint(item)}>
      <Bird id={item.id} className="h-full w-full" />
    </span>
  )
}

/** Para fichas apaisadas: el video entero, o la tapa cuadrada sobre su mismo color. */
export function WideCover({ item }: { item: MediaItem }) {
  const url = coverUrl(item)
  if (!url)
    return (
      <span className="bird-tint absolute inset-0" style={tint(item)}>
        <Bird id={item.id} whole className="absolute inset-0 h-full w-full p-[3%]" />
      </span>
    )
  if (item.kind === 'video')
    return (
      <img
        src={url}
        alt=""
        loading="lazy"
        className="absolute inset-0 h-full w-full bg-black object-contain"
      />
    )
  return (
    <>
      <Backdrop url={url} />
      <img src={url} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-contain" />
    </>
  )
}

/** El fondo de lo que suena: los colores de su tapa o de su ánimo, que se mezclan de a poco. */
export function Scene({ item, playing }: { item: MediaItem; playing: boolean }) {
  const url = coverUrl(item)
  return (
    <span
      key={item.id}
      className="scene arrive-soft absolute inset-0 overflow-hidden"
      style={moodStyle(item.id)}
      data-playing={playing}
      aria-hidden="true"
    >
      {url ? (
        <>
          <TinyCover url={url} className="scene-cover" />
          <TinyCover url={url} className="scene-cover scene-cover-back" />
          <span className="absolute inset-0 bg-shell/60" />
        </>
      ) : (
        <>
          <span className="scene-light scene-light-1" />
          <span className="scene-light scene-light-2" />
          <span className="scene-light scene-light-3" />
        </>
      )}
    </span>
  )
}

/** Una copia diminuta de la tapa. Al agrandarla queda desenfocada sin gastar en un filtro. */
function TinyCover({ url, className }: { url: string; className: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const image = new Image()
    image.onload = () => ref.current?.getContext('2d')?.drawImage(image, 0, 0, TINY, TINY)
    image.src = url
    return () => {
      image.onload = null
    }
  }, [url])
  return <canvas ref={ref} width={TINY} height={TINY} className={className} />
}
const TINY = 12

/** La tapa en grande, con el movimiento de cada tema y ondas que salen de ella. Si no tiene, su ave. */
export function DancingCover({
  item,
  playing,
  pulse,
}: {
  item: MediaItem
  playing: boolean
  pulse: (() => Pulse) | null
}) {
  const url = coverUrl(item)
  const { move, tempo } = moodFor(item.id)
  return (
    <div
      key={item.id}
      className={`arrive grid h-full min-h-0 w-full place-items-center ${url ? '[--much:0.3]' : ''}`}
      style={moodStyle(item.id)}
      data-playing={playing}
    >
      {url ? (
        <div className="relative grid aspect-square max-h-full min-h-0 w-[84%] max-w-md place-items-center">
          <span className="wave absolute inset-0 rounded-2xl border-3 border-ink" />
          <span className="wave wave-late absolute inset-0 rounded-2xl border-3 border-ink" />
          <img
            src={url}
            alt=""
            className={`move move-${move} absolute inset-0 h-full w-full rounded-2xl object-contain`}
          />
        </div>
      ) : (
        <DancingBird id={item.id} playing={playing} pulse={pulse} tempo={tempo} />
      )}
    </div>
  )
}

/** Tres barritas que suben y bajan sobre la tapa de lo que está sonando. */
export function PlayingBars({ item, playing }: { item: MediaItem; playing: boolean }) {
  return (
    <span
      className="bars absolute inset-0 grid place-items-center rounded-[inherit] bg-black/45"
      style={moodStyle(item.id)}
      data-playing={playing}
      aria-hidden="true"
    >
      <span className="flex h-5 items-end gap-[3px]">
        <i />
        <i />
        <i />
      </span>
    </span>
  )
}

function moodStyle(id: string) {
  const { colors, tempo } = moodFor(id)
  const [first, second, third] = colors
  return {
    '--tone': first,
    '--light-1': first,
    '--light-2': second,
    '--light-3': third,
    '--tempo': `${tempo}s`,
  } as CSSProperties
}

function Backdrop({ url }: { url: string }) {
  return (
    <span className="absolute inset-0 overflow-hidden" aria-hidden="true">
      <img src={url} alt="" className="h-full w-full scale-125 object-cover opacity-60 blur-2xl" />
    </span>
  )
}

const tint = (item: MediaItem) => birdTint(item.id)
// oxlint-disable-next-line react/only-export-components
export const birdTint = (id: string) => ({ '--tone': birdFor(id).color }) as CSSProperties
