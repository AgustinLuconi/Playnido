import type { UseInfiniteQueryResult, InfiniteData } from '@tanstack/react-query'
import type { Page } from '../lib/api.ts'
import { Alert } from '../library/Alert.tsx'
import { VideoGrid } from '../library/VideoGrid.tsx'

/** Lo publicado, de a una página. */
export function PublicList({
  query,
  label,
  empty,
}: {
  query: UseInfiniteQueryResult<InfiniteData<Page>>
  label: string
  empty: string
}) {
  const items = query.data?.pages.flatMap((page) => page.items) ?? []
  return (
    <div className="mt-6">
      {query.isPending && <p className="text-soft">Cargando…</p>}
      <Alert error={query.error} />
      {query.isSuccess && items.length === 0 && <p className="max-w-[48ch] text-soft">{empty}</p>}
      <VideoGrid items={items} label={label} />
      {query.hasNextPage && (
        <button
          type="button"
          className="btn mt-8 bg-line"
          disabled={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          Ver más
        </button>
      )}
    </div>
  )
}
