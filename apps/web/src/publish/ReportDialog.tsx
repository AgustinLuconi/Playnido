import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { api, type MediaItem, type ReportReason } from '../lib/api.ts'
import { Link } from '../lib/Link.tsx'
import { Alert } from '../library/Alert.tsx'
import { Dialog } from '../library/Dialog.tsx'
import { REASONS } from './licenses.ts'

export function ReportDialog({ item, onClose }: { item: MediaItem; onClose: () => void }) {
  const [reason, setReason] = useState<ReportReason | null>(null)
  const send = useMutation({
    mutationFn: ({ reason, details }: { reason: ReportReason; details: string }) =>
      api.report(item.id, reason, details),
  })

  if (send.isSuccess) {
    return (
      <Dialog title="Denuncia enviada" onClose={onClose} key="listo">
        <p className="mt-3 text-soft">Una persona la va a revisar.</p>
        <div className="mt-6 flex justify-end">
          <button type="button" className="btn-main" onClick={onClose}>
            Cerrar
          </button>
        </div>
      </Dialog>
    )
  }
  return (
    <Dialog title="Denunciar" onClose={onClose} key="denunciar">
      <form
        onSubmit={(event) => {
          event.preventDefault()
          const details = String(new FormData(event.currentTarget).get('details') ?? '')
          if (reason) send.mutate({ reason, details })
        }}
      >
        <fieldset className="mt-3">
          <legend className="text-soft">¿Qué tiene de malo “{item.title}”?</legend>
          {Object.entries(REASONS).map(([value, label]) => (
            <label key={value} className="flex min-h-11 items-center gap-3">
              <input
                type="radio"
                name="reason"
                required
                onChange={() => setReason(value as ReportReason)}
                className="size-5 accent-teal"
              />
              {label}
            </label>
          ))}
        </fieldset>
        <label className="mt-3 block font-medium">
          Contanos más (opcional)
          <textarea name="details" rows={2} maxLength={1000} className="field py-2" />
        </label>
        <p className="mt-3 text-sm text-soft">
          Si usa algo tuyo sin permiso,{' '}
          <Link to={`/reclamo/${item.id}`} className="underline" onNavigate={onClose}>
            hacé un reclamo de derechos
          </Link>
          .
        </p>
        <Alert error={send.error} />
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" className="btn-quiet" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn-main" disabled={send.isPending}>
            Enviar denuncia
          </button>
        </div>
      </form>
    </Dialog>
  )
}
