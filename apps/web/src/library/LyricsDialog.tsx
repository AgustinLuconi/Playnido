import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api, type MediaItem } from '../lib/api.ts'
import { parseLyrics } from '../lib/lrc.ts'
import { Alert } from './Alert.tsx'
import { Dialog } from './Dialog.tsx'

const LIMIT = 20_000

export function LyricsDialog({ item, onClose }: { item: MediaItem; onClose: () => void }) {
  const queryClient = useQueryClient()
  const saved = useQuery({
    queryKey: ['lyrics', item.id],
    queryFn: () => api.lyrics(item.id),
    enabled: item.has_lyrics,
  })
  const [draft, setDraft] = useState<string | null>(null)
  const text = draft ?? saved.data?.text ?? ''
  const timed = parseLyrics(text).some(({ at }) => at !== null)
  const save = useMutation({
    mutationFn: () => api.setLyrics(item.id, text),
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: ['lyrics', item.id] })
      await Promise.all(
        ['library', 'item'].map((key) => queryClient.invalidateQueries({ queryKey: [key] })),
      )
      onClose()
    },
  })

  return (
    <Dialog title="Letra" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          save.mutate()
        }}
      >
        <textarea
          aria-label="Letra"
          rows={10}
          maxLength={LIMIT}
          value={text}
          disabled={item.has_lyrics && saved.isPending}
          onChange={(event) => setDraft(event.target.value)}
          className="field mt-4 py-2"
        />
        <p className="mt-2 text-sm text-soft">
          {timed
            ? 'Tiene tiempos: va a acompañar a la música.'
            : 'Con un archivo .lrc la letra acompaña a la música.'}
        </p>
        <label className="btn mt-2 cursor-pointer bg-line focus-within:outline-3 focus-within:outline-yolk">
          Elegir archivo .lrc o .txt
          <input
            type="file"
            accept=".lrc,.txt,text/plain"
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              void file?.text().then((content) => setDraft(content.slice(0, LIMIT)))
            }}
          />
        </label>
        <Alert error={save.error ?? saved.error} />
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" className="btn-quiet" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn-main" disabled={save.isPending || draft === null}>
            Guardar
          </button>
        </div>
      </form>
    </Dialog>
  )
}
