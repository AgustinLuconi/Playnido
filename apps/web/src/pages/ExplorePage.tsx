import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import { useDeferredValue, useEffect, useState } from 'react'
import { api, type MediaKind, type User } from '../lib/api.ts'
import { Link } from '../lib/Link.tsx'
import { PublicList } from '../publish/PublicList.tsx'

type Filter = 'you' | 'all' | MediaKind | 'following'
const FILTERS: { value: Filter; label: string }[] = [
  { value: 'you', label: 'Para vos' },
  { value: 'all', label: 'Lo nuevo' },
  { value: 'audio', label: 'Música' },
  { value: 'video', label: 'Videos' },
  { value: 'following', label: 'Siguiendo' },
]
const EMPTY = {
  you: 'Por ahora no hay nada nuevo para vos. Mirá todo en “Lo nuevo”.',
  all: 'Todavía no hay nada publicado. Lo tuyo puede ser lo primero.',
  audio: 'Todavía no hay música publicada.',
  video: 'Todavía no hay videos publicados.',
  following: 'Acá aparece lo nuevo de los canales que sigas.',
}

/** Espera a que se termine de escribir para no buscar con cada letra. */
function useSettled(value: string): string {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), 300)
    return () => clearTimeout(timer)
  }, [value])
  return useDeferredValue(settled)
}

export function ExplorePage({ user }: { user: User | null }) {
  const [filter, setFilter] = useState<Filter>(user ? 'you' : 'all')
  const [text, setText] = useState('')
  const q = useSettled(text.trim())
  const following = filter === 'following'
  const results = useInfiniteQuery({
    queryKey: ['explore', filter, q],
    queryFn: async ({ pageParam }) => {
      if (filter === 'you' && !q) return { items: await api.recommendations(), next: null }
      return api.explore({
        q,
        kind: filter === 'audio' || filter === 'video' ? filter : null,
        following,
        before: pageParam,
      })
    },
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next,
    placeholderData: keepPreviousData,
  })
  const channels = useQuery({
    queryKey: ['following'],
    queryFn: api.following,
    enabled: following,
  })

  return (
    <div>
      <h1 className="page-title">Explorar</h1>
      <label className="relative mt-4 block max-w-md">
        <span className="sr-only">Buscar en Explorar</span>
        <Search
          className="absolute top-1/2 left-4 size-5 -translate-y-1/2 text-soft"
          aria-hidden="true"
        />
        <input
          type="search"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Buscar título, artista o canal"
          className="search"
        />
      </label>
      <div role="group" aria-label="Mostrar" className="-mx-4 mt-4 flex gap-2 overflow-x-auto px-4 py-1 [scrollbar-width:none]">
        {FILTERS.filter(({ value }) => user || (value !== 'following' && value !== 'you')).map(({ value, label }) => (
          <button
            key={value}
            type="button"
            aria-pressed={filter === value}
            className={`btn px-4 ${filter === value ? 'bg-ink text-shell' : 'bg-line'}`}
            onClick={() => setFilter(value)}
          >
            {label}
          </button>
        ))}
      </div>
      {following && Boolean(channels.data?.length) && (
        <ul aria-label="Canales que seguís" className="mt-4 flex flex-wrap gap-x-5 gap-y-1">
          {channels.data?.map((channel) => (
            <li key={channel.handle}>
              <Link
                to={`/c/${channel.handle}`}
                className="inline-block py-2 font-semibold underline decoration-yolk decoration-2 underline-offset-4"
              >
                {channel.name}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <PublicList
        query={results}
        label="Publicado"
        empty={q ? `No encontramos nada con “${q}”.` : EMPTY[filter]}
      />
    </div>
  )
}
