import { useMutation, useQuery } from '@tanstack/react-query'
import { api } from '../lib/api.ts'
import { Alert } from '../library/Alert.tsx'

/** Reclamo de derechos de autor. No hace falta tener cuenta. */
export function ClaimPage({ id }: { id: string }) {
  const item = useQuery({ queryKey: ['item', id], queryFn: () => api.item(id) })
  const send = useMutation({
    mutationFn: (form: FormData) => {
      const get = (name: string) => String(form.get(name) ?? '').trim()
      return api.claim({
        item_id: id,
        name: get('name'),
        email: get('email'),
        work: get('work'),
        work_url: get('url') || null,
        declares: form.has('declares'),
      })
    },
  })

  if (send.isSuccess) {
    return (
      <div className="mt-8 max-w-lg">
        <h1 className="text-3xl font-bold tracking-tight">Recibimos tu reclamo</h1>
        <p className="mt-3 text-soft">
          Lo va a revisar una persona. Si hace falta algo más te escribimos al email que dejaste.
        </p>
      </div>
    )
  }
  return (
    <div className="mt-8 max-w-lg">
      <h1 className="text-3xl font-bold tracking-tight">Reclamo de derechos</h1>
      <p className="mt-3 text-soft">
        {item.data
          ? `Sobre “${item.data.title}”. Es para quien hizo la obra, o para quien lo representa.`
          : 'Es para quien hizo la obra, o para quien lo representa.'}
      </p>
      <Alert error={item.error} />
      <form
        onSubmit={(event) => {
          event.preventDefault()
          send.mutate(new FormData(event.currentTarget))
        }}
      >
        <label className="mt-5 block font-medium">
          Nombre y apellido, o empresa
          <input
            name="name"
            required
            minLength={3}
            maxLength={200}
            autoComplete="name"
            className="field"
          />
        </label>
        <label className="mt-3 block font-medium">
          Email
          <input name="email" type="email" required autoComplete="email" className="field" />
        </label>
        <label className="mt-3 block font-medium">
          Qué obra es y qué parte se usó
          <textarea
            name="work"
            required
            minLength={10}
            maxLength={2000}
            rows={4}
            className="field py-2"
          />
        </label>
        <label className="mt-3 block font-medium">
          Enlace a la obra original (opcional)
          <input name="url" type="url" maxLength={500} placeholder="https://" className="field" />
        </label>
        <label className="mt-4 flex items-start gap-3">
          <input type="checkbox" name="declares" required className="mt-1 size-5 accent-teal" />
          <span>
            Declaro que tengo los derechos de esa obra, o que represento a quien los tiene, y que lo
            que digo es cierto.
          </span>
        </label>
        <p className="mt-3 text-sm text-soft">
          Quien lo publicó va a leer la descripción de la obra, pero no tu nombre ni tu email.
        </p>
        <Alert error={send.error} />
        <button className="btn-main mt-6" disabled={send.isPending || !item.data}>
          Enviar reclamo
        </button>
      </form>
    </div>
  )
}
