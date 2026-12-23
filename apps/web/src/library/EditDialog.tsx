import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api, type MediaItem } from '../lib/api.ts'
import { Dialog } from './Dialog.tsx'

export function EditDialog({ item, onClose }: { item: MediaItem; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [confirming, setConfirming] = useState(false)
  const done = {
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['library'] })
      onClose()
    },
  }
  const save = useMutation({
    mutationFn: (form: FormData) =>
      api.edit(item.id, {
        title: String(form.get('title')),
        artist: String(form.get('artist')),
        album: String(form.get('album') ?? ''),
      }),
    ...done,
  })
  const remove = useMutation({ mutationFn: () => api.remove(item.id), ...done })
  const error = save.error ?? remove.error

  if (confirming) {
    return (
      <Dialog title={`¿Borrar “${item.title}”?`} onClose={onClose} key="borrar">
        <p className="mt-3 text-soft">Se borra el archivo y no se puede recuperar.</p>
        {error && (
          <p role="alert" className="mt-3 text-alert">
            {error.message}
          </p>
        )}
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" className="btn-quiet" onClick={() => setConfirming(false)}>
            Cancelar
          </button>
          <button
            type="button"
            className="btn bg-alert text-lift"
            disabled={remove.isPending}
            onClick={() => remove.mutate()}
          >
            Borrar
          </button>
        </div>
      </Dialog>
    )
  }

  return (
    <Dialog
      title={item.kind === 'video' ? 'Editar video' : 'Editar tema'}
      onClose={onClose}
      key="editar"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          save.mutate(new FormData(event.currentTarget))
        }}
      >
        <label className="mt-4 block font-medium">
          Título
          <input
            name="title"
            required
            maxLength={200}
            defaultValue={item.title}
            className="field"
          />
        </label>
        <label className="mt-3 block font-medium">
          {item.kind === 'video' ? 'Canal o autor' : 'Artista'}
          <input name="artist" maxLength={200} defaultValue={item.artist ?? ''} className="field" />
        </label>
        {item.kind === 'audio' && (
          <label className="mt-3 block font-medium">
            Álbum
            <input name="album" maxLength={200} defaultValue={item.album ?? ''} className="field" />
          </label>
        )}
        {error && (
          <p role="alert" className="mt-3 text-alert">
            {error.message}
          </p>
        )}
        <div className="mt-6 flex items-center gap-2">
          <button
            type="button"
            className="btn-quiet -ml-3 mr-auto text-alert"
            onClick={() => setConfirming(true)}
          >
            Borrar
          </button>
          <button type="button" className="btn-quiet" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn-main" disabled={save.isPending}>
            Guardar
          </button>
        </div>
      </form>
    </Dialog>
  )
}
