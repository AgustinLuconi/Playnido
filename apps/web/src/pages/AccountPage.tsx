import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api, type User } from '../lib/api.ts'
import { Link } from '../lib/Link.tsx'
import { Alert } from '../library/Alert.tsx'

/** El canal propio: cómo te ven los demás. */
export function AccountPage({ user }: { user: User }) {
  const queryClient = useQueryClient()
  const [handle, setHandle] = useState(user.handle ?? '')
  const save = useMutation({
    mutationFn: (form: FormData) =>
      api.setChannel({
        handle,
        name: String(form.get('name')),
        bio: String(form.get('bio') ?? ''),
      }),
    onSuccess: async () => {
      await Promise.all(
        ['me', 'library', 'channel', 'explore', 'item'].map((key) =>
          queryClient.invalidateQueries({ queryKey: [key] }),
        ),
      )
    },
  })

  return (
    <div className="mt-8 max-w-lg">
      <h1 className="text-3xl font-bold tracking-tight">
        {user.handle ? 'Tu canal' : 'Creá tu canal'}
      </h1>
      <p className="mt-2 text-soft">
        Es lo que ven los demás. Lo que subís sigue siendo privado hasta que lo publiques.
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          save.mutate(new FormData(event.currentTarget))
        }}
      >
        <label className="mt-5 block font-medium">
          Nombre
          <input name="name" required maxLength={80} defaultValue={user.name} className="field" />
        </label>
        <label className="mt-3 block font-medium">
          Dirección
          <input
            value={handle}
            onChange={(event) => setHandle(event.target.value.toLowerCase())}
            required
            minLength={3}
            maxLength={30}
            pattern="[a-z0-9][a-z0-9_]{2,29}"
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            aria-describedby="ayuda-direccion"
            className="field"
          />
        </label>
        <p id="ayuda-direccion" className="mt-1 text-sm text-soft wrap-anywhere">
          {location.host}/c/{handle || 'tu_canal'}. Letras, números y guion bajo, de 3 a 30.
        </p>
        <label className="mt-3 block font-medium">
          Sobre vos (opcional)
          <textarea
            name="bio"
            rows={3}
            maxLength={500}
            defaultValue={user.bio ?? ''}
            className="field py-2"
          />
        </label>
        <Alert error={save.error} />
        <div className="mt-6 flex flex-wrap items-center gap-2">
          <button className="btn-main" disabled={save.isPending}>
            {user.handle ? 'Guardar' : 'Crear canal'}
          </button>
          {user.handle && (
            <Link to={`/c/${user.handle}`} className="btn-quiet">
              Ver mi canal
            </Link>
          )}
          {save.isSuccess && (
            <p role="status" className="text-soft">
              Guardado
            </p>
          )}
        </div>
      </form>
      <p className="mt-10 text-sm text-soft">
        <Link to="/terminos" className="underline">
          Reglas y términos
        </Link>
        {', '}
        <Link to="/privacidad" className="underline">
          Privacidad
        </Link>
      </p>
    </div>
  )
}
