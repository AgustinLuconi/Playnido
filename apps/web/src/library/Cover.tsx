import { useId, useMemo } from 'react'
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

export function Cover({ item, className }: { item: MediaItem; className: string }) {
  const url = coverUrl(item)
  if (url)
    return (
      <img src={url} alt="" className={`${className} rounded-md object-cover`} loading="lazy" />
    )
  return <Egg id={item.id} className={className} />
}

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
