import { useId, useMemo, type CSSProperties } from 'react'
import type { MediaItem } from '../lib/api.ts'
import { eggFor } from '../lib/egg.ts'

const EGG_SHAPE = 'M32 6c10.500 0 18 15.500 18 28a18 18 0 0 1-36 0C14 21.500 21.500 6 32 6z'

// El enlace firmado de la tapa cambia en cada consulta: se guarda el primero para no
// volver a bajar la imagen todo el tiempo.
const covers = new Map<string, { url: string; until: number }>()
const FIVE_HOURS = 5 * 3600 * 1000

function coverUrl(item: MediaItem): string | null {
  if (!item.cover_url) return null
  const saved = covers.get(item.id)
  if (saved && saved.until > Date.now()) return saved.url
  covers.set(item.id, { url: item.cover_url, until: Date.now() + FIVE_HOURS })
  return item.cover_url
}

/** La tapa, o un huevo sobre su propio color si no tiene. `className` da el tamaño. */
export function Cover({ item, className }: { item: MediaItem; className: string }) {
  const url = coverUrl(item)
  if (url)
    return <img src={url} alt="" className={`${className} rounded-md object-cover`} loading="lazy" />
  return (
    <span className={`${className} egg-tint grid place-items-center rounded-md`} style={tint(item)}>
      <Egg id={item.id} className="h-[78%] w-[78%]" />
    </span>
  )
}

/** Para fichas apaisadas: el video entero, o la tapa cuadrada sobre su mismo color. */
export function WideCover({ item }: { item: MediaItem }) {
  const url = coverUrl(item)
  if (!url)
    return (
      <span className="egg-tint absolute inset-0 grid place-items-center" style={tint(item)}>
        <Egg id={item.id} className="h-[74%] w-[74%]" />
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

/** El color de fondo de algo: su tapa muy desenfocada, o el de su huevo. */
export function CoverBackdrop({ item }: { item: MediaItem }) {
  const url = coverUrl(item)
  return url ? (
    <Backdrop url={url} />
  ) : (
    <span className="egg-tint absolute inset-0 [--tint:60%] dark:[--tint:45%]" style={tint(item)} />
  )
}

function Backdrop({ url }: { url: string }) {
  return (
    <span className="absolute inset-0 overflow-hidden" aria-hidden="true">
      <img src={url} alt="" className="h-full w-full scale-125 object-cover opacity-60 blur-2xl" />
    </span>
  )
}

const tint = (item: MediaItem) => eggTint(item.id)
// oxlint-disable-next-line react/only-export-components
export const eggTint = (id: string) => ({ '--egg': eggFor(id).shell }) as CSSProperties

export function Egg({ id, className }: { id: string; className: string }) {
  const clip = useId()
  const egg = useMemo(() => eggFor(id), [id])
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <clipPath id={clip}>
        <path d={EGG_SHAPE} />
      </clipPath>
      <g transform={`rotate(${egg.tilt} 32 32)`}>
        <path d={EGG_SHAPE} fill={egg.shell} />
        <g clipPath={`url(#${clip})`} fill={egg.speck}>
          {egg.specks.map((speck, index) => (
            <circle key={index} cx={speck.x} cy={speck.y} r={speck.r} />
          ))}
        </g>
      </g>
    </svg>
  )
}
