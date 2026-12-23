import { useMutation } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { api } from '../lib/api.ts'
import { Dialog } from './Dialog.tsx'

export function InviteDialog({ onClose }: { onClose: () => void }) {
  const { mutate, data, error } = useMutation({ mutationFn: api.invite })
  const [copied, setCopied] = useState(false)
  useEffect(() => mutate(), [mutate])

  const copy = async () => {
    if (!data) return
    await navigator.clipboard.writeText(data.url)
    setCopied(true)
  }

  return (
    <Dialog title="Invitar a alguien" onClose={onClose}>
      <p className="mt-3 text-soft">
        El enlace sirve para crear una sola cuenta y vence en unos días.
      </p>
      {error && (
        <p role="alert" className="mt-3 text-alert">
          {error.message}
        </p>
      )}
      <input
        readOnly
        aria-label="Enlace de invitación"
        value={data?.url ?? 'Creando el enlace…'}
        onFocus={(event) => event.target.select()}
        className="field mt-4"
      />
      <div className="mt-6 flex justify-end gap-2">
        <button type="button" className="btn-quiet" onClick={onClose}>
          Cerrar
        </button>
        <button type="button" className="btn-main" disabled={!data} onClick={() => void copy()}>
          {copied ? 'Copiado' : 'Copiar enlace'}
        </button>
      </div>
    </Dialog>
  )
}
