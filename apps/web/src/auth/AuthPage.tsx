import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { FormEvent } from 'react'
import { BRAND } from '../brand.ts'
import { api, type User } from '../lib/api.ts'
import { Egg } from '../library/Cover.tsx'

const NEST = ['zamba', 'cueca', 'tonada', 'gato', 'vidala']

export function AuthPage({ invite }: { invite: string | null }) {
  const queryClient = useQueryClient()
  const submit = useMutation({
    mutationFn: (form: FormData): Promise<User> => {
      const get = (name: string) => String(form.get(name) ?? '')
      return invite
        ? api.register({
            invite,
            name: get('name'),
            email: get('email'),
            password: get('password'),
          })
        : api.login(get('email'), get('password'))
    },
    onSuccess: (user) => {
      history.replaceState(null, '', '/')
      queryClient.setQueryData(['me'], user)
    },
  })

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    submit.mutate(new FormData(event.currentTarget))
  }

  return (
    <main className="mx-auto grid min-h-dvh max-w-5xl content-center gap-10 px-5 py-10 md:grid-cols-2 md:items-center md:gap-16">
      <div>
        <div className="flex items-end" aria-hidden="true">
          {NEST.map((id, index) => (
            <Egg
              key={id}
              id={id}
              className={`size-20 md:size-28 ${index ? '-ml-8 md:-ml-10' : ''}`}
            />
          ))}
        </div>
        <h1 className="mt-4 text-5xl leading-none font-bold tracking-tight md:text-7xl">{BRAND}</h1>
        <p className="mt-4 max-w-[34ch] text-xl text-soft">
          Subí tu música una vez y escuchala desde donde quieras, sin anuncios.
        </p>
      </div>

      <form onSubmit={onSubmit} className="w-full max-w-sm">
        <h2 className="text-2xl font-semibold">
          {invite ? 'Creá tu cuenta' : 'Entrá a tu cuenta'}
        </h2>
        {invite && (
          <label className="mt-5 block font-medium">
            Nombre
            <input name="name" required maxLength={80} autoComplete="name" className="field" />
          </label>
        )}
        <label className="mt-5 block font-medium">
          Email
          <input name="email" type="email" required autoComplete="email" className="field" />
        </label>
        <label className="mt-4 block font-medium">
          Contraseña
          <input
            name="password"
            type="password"
            required
            minLength={invite ? 10 : undefined}
            autoComplete={invite ? 'new-password' : 'current-password'}
            aria-describedby={invite ? 'ayuda-clave' : undefined}
            className="field"
          />
        </label>
        {invite && (
          <p id="ayuda-clave" className="mt-1 text-sm text-soft">
            Al menos 10 caracteres.
          </p>
        )}
        {submit.isError && (
          <p role="alert" className="mt-4 text-alert">
            {submit.error.message}
          </p>
        )}
        <button className="btn-main mt-6 w-full" disabled={submit.isPending}>
          {invite ? 'Crear cuenta' : 'Entrar'}
        </button>
        {!invite && (
          <p className="mt-4 text-sm text-soft">
            Para crear una cuenta hace falta un enlace de invitación.
          </p>
        )}
      </form>
    </main>
  )
}
