import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Heart } from 'lucide-react'
import { api, type Library, type MediaItem } from '../lib/api.ts'

export function FavoriteButton({ item }: { item: MediaItem }) {
  const queryClient = useQueryClient()
  const paint = (favorite: boolean) =>
    queryClient.setQueryData<Library>(
      ['library'],
      (library) =>
        library && {
          ...library,
          items: library.items.map((other) =>
            other.id === item.id ? { ...other, favorite } : other,
          ),
        },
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
      aria-pressed={item.favorite}
      aria-label={`Favorito: ${item.title}`}
      title={item.favorite ? 'Quitar de favoritos' : 'Agregar a favoritos'}
      onClick={() => toggle.mutate(!item.favorite)}
    >
      <Heart className={`size-5 ${item.favorite ? 'fill-yolk text-yolk' : ''}`} />
    </button>
  )
}
