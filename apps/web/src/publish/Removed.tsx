import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api, type MediaItem } from '../lib/api.ts'
import { Alert } from '../library/Alert.tsx'
import { Dialog } from '../library/Dialog.tsx'

/** Aviso a quien subió algo que se dio de baja, con la chance de contestar el reclamo. */
export function Removed({ item }: { item: MediaItem }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="py-1 text-sm">
      <p className="text-alert">Dado de baja. {item.removal_reason}</p>
      {item.claim &&
        (item.claim.can_answer ? (
          <button type="button" className="font-semibold underline" onClick={() => setOpen(true)}>
            Ver el reclamo y contestar
          </button>
        ) : (
          <p className="text-soft">Ya contestaste el reclamo.</p>
        ))}
      {open && <AnswerDialog item={item} onClose={() => setOpen(false)} />}
    </div>
  )
}

function AnswerDialog({ item, onClose }: { item: MediaItem; onClose: () => void }) {
  const queryClient = useQueryClient()
  const send = useMutation({
    mutationFn: (text: string) => api.answerClaim(item.claim?.id ?? '', text),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['library'] })
      onClose()
    },
  })
  return (
    <Dialog title="Contestar el reclamo" onClose={onClose}>
      <p className="mt-3 text-soft">Quien reclama dice que “{item.title}” usa esta obra:</p>
      <blockquote className="mt-2 border-l-4 border-yolk pl-3 whitespace-pre-line wrap-anywhere">
        {item.claim?.work}
      </blockquote>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          send.mutate(String(new FormData(event.currentTarget).get('answer')))
        }}
      >
        <label className="mt-4 block font-medium">
          Por qué tenés derecho a usarla
          <textarea
            name="answer"
            required
            minLength={10}
            maxLength={2000}
            rows={4}
            className="field py-2"
          />
        </label>
        <p className="mt-2 text-sm text-soft">Se contesta una sola vez y lo decide una persona.</p>
        <Alert error={send.error} />
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" className="btn-quiet" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn-main" disabled={send.isPending}>
            Enviar
          </button>
        </div>
      </form>
    </Dialog>
  )
}
