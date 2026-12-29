import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Heart } from 'lucide-react'
import { api, type Library, type MediaItem } from '../lib/api.ts'

/** Cambia la marca en lo que ya se bajó, sea propio o de otra persona. */
function mark(library: Library, item: MediaItem, favorite: boolean): Library {
  const change = (items: MediaItem[]) =>
    items.map((other) => (other.id === item.id ? { ...other, favorite } : other))
  const known = [...library.items, ...library.saved].some((other) => other.id === item.id)
  return {
    ...library,
    items: change(library.items),
    saved: known ? change(library.saved) : [...library.saved, { ...item, favorite }],
  }
}

export function FavoriteButton({ item }: { item: MediaItem }) {
  const queryClient = useQueryClient()
  // La biblioteca es la que sabe qué es favorito: explorar puede haber quedado viejo.
  const { data } = useQuery({ queryKey: ['library'], queryFn: api.library, enabled: false })
  const known =
    data && [...data.items, ...data.saved].find((other) => other.id === item.id)
  const isFavorite = data ? Boolean(known?.favorite) : item.favorite
  const paint = (favorite: boolean) =>
    queryClient.setQueryData<Library>(
      ['library'],
      (library) => library && mark(library, item, favorite),
    )
  // Se marca al instante y, si falla, vuelve a como estaba.
  const toggle = useMutation({
    mutationFn: (favorite: boolean) => api.setFavorite(item.id, favorite),
    onMutate: async (favorite) => {
      await queryClient.cancelQueries({ queryKey: ['library'] })
      paint(favorite)
    },
    onError: (_, favorite) => paint(!favorite),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['library'] }),
  })
  return (
    <button
      type="button"
      className="btn-icon"
      aria-pressed={isFavorite}
      aria-label={`Favorito: ${item.title}`}
      title={isFavorite ? 'Quitar de favoritos' : 'Agregar a favoritos'}
      onClick={() => toggle.mutate(!isFavorite)}
    >
      <Heart
        className={`size-5 ${isFavorite ? 'fill-yolk text-yolk' : ''} ${isFavorite && toggle.variables ? 'pop' : ''}`}
      />
    </button>
  )
}
