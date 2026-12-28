import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ImageUp } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api, type MediaItem } from '../lib/api.ts'
import { shrinkImage } from '../lib/image.ts'
import { Alert } from './Alert.tsx'
import { Cover } from './Cover.tsx'
import { Dialog } from './Dialog.tsx'

/** Elegir la imagen de un tema o un video, o sacarla para que vuelva su pájaro. */
export function CoverDialog({ item, onClose }: { item: MediaItem; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [chosen, setChosen] = useState<{ image: Blob; url: string } | null>(null)
  const pick = useMutation({
    mutationFn: async (file: Blob) => {
      const image = await shrinkImage(file)
      setChosen({ image, url: URL.createObjectURL(image) })
    },
  })
  const save = useMutation({
    mutationFn: (image: Blob | null) => api.setCover(item.id, image),
    onSuccess: async () => {
      await Promise.all(
        ['library', 'item'].map((key) => queryClient.invalidateQueries({ queryKey: [key] })),
      )
      onClose()
    },
  })
  const url = chosen?.url
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url])
  const frame = 'aspect-square w-48'

  return (
    <Dialog title="Cambiar imagen" onClose={onClose}>
      <div className="mt-4 grid justify-items-center gap-4">
        {url ? (
          <img src={url} alt="La imagen elegida" className={`${frame} rounded-md object-cover`} />
        ) : (
          <Cover item={item} className={frame} />
        )}
        <label className="btn cursor-pointer bg-line focus-within:outline-3 focus-within:outline-yolk">
          <ImageUp className="size-5" aria-hidden="true" />
          {chosen ? 'Elegir otra' : 'Elegir imagen'}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) pick.mutate(file)
            }}
          />
        </label>
      </div>
      <Alert error={pick.error ?? save.error} />
      <div className="mt-6 flex items-center gap-2">
        {item.cover_url && !chosen && (
          <button
            type="button"
            className="btn-quiet -ml-3 text-alert"
            disabled={save.isPending}
            onClick={() => save.mutate(null)}
          >
            Quitar imagen
          </button>
        )}
        <button type="button" className="btn-quiet ml-auto" onClick={onClose}>
          Cancelar
        </button>
        <button
          type="button"
          className="btn-main"
          disabled={!chosen || save.isPending}
          onClick={() => chosen && save.mutate(chosen.image)}
        >
          Guardar
        </button>
      </div>
    </Dialog>
  )
}
