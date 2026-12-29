import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { FormEvent } from 'react'
import { BRAND } from '../brand.ts'
import { api, type User } from '../lib/api.ts'
import { Link } from '../lib/Link.tsx'
import { navigate } from '../lib/router.ts'
import { Bird } from '../library/Bird.tsx'
import { birdTint } from '../library/Cover.tsx'

const NEST = ['zamba', 'cueca', 'tonada', 'gato', 'vidala']

export function AuthPage({
  invite,
  registering,
}: {
  invite: string | null
  registering: boolean
}) {
  const queryClient = useQueryClient()
  const config = useQuery({ queryKey: ['config'], queryFn: api.config, staleTime: Infinity })
  const open = config.data?.open_registration ?? false
  const creating = invite !== null || (registering && open)
  const submit = useMutation({
    mutationFn: (form: FormData): Promise<User> => {
      const get = (name: string) => String(form.get(name) ?? '')
      return creating
        ? api.register({
            invite,
            accepts_terms: form.has('terms'),
            name: get('name'),
            email: get('email'),
            password: get('password'),
          })
        : api.login(get('email'), get('password'))
    },
    onSuccess: (user) => {
      // Lo que se vio sin cuenta no sabe de favoritos ni de canales seguidos.
      queryClient.removeQueries({
        predicate: ({ queryKey }) => queryKey[0] !== 'me' && queryKey[0] !== 'config',
      })
      navigate('/')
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
            <span
              key={id}
              className={`bird-tint size-16 overflow-hidden rounded-full ring-4 ring-shell [--tint:80%] md:size-24 ${index ? '-ml-3 md:-ml-4' : ''}`}
              style={birdTint(id)}
            >
              <Bird id={id} className="h-full w-full" />
            </span>
          ))}
        </div>
        <h1 className="mt-4 text-5xl leading-none font-bold tracking-tight md:text-7xl">{BRAND}</h1>
        <p className="mt-4 max-w-[34ch] text-xl text-soft">
          Subí tu música y tus videos una vez y seguilos desde donde quieras, sin anuncios.
        </p>
        <Link to="/explorar" className="btn mt-5 bg-line">
          Explorar sin cuenta
        </Link>
      </div>

      <form onSubmit={onSubmit} className="w-full max-w-sm">
        <h2 className="text-2xl font-semibold">
          {creating ? 'Creá tu cuenta' : 'Entrá a tu cuenta'}
        </h2>
        {creating && (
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
            minLength={creating ? 10 : undefined}
            autoComplete={creating ? 'new-password' : 'current-password'}
            aria-describedby={creating ? 'ayuda-clave' : undefined}
            className="field"
          />
        </label>
        {creating && (
          <p id="ayuda-clave" className="mt-1 text-sm text-soft">
            Al menos 10 caracteres.
          </p>
        )}
        {creating && (
          <label className="mt-4 flex items-start gap-3">
            <input type="checkbox" name="terms" required className="mt-1 size-5 accent-teal" />
            <span>
              Acepto las{' '}
              <a href="/terminos" target="_blank" className="underline">
                reglas y términos
              </a>{' '}
              y la{' '}
              <a href="/privacidad" target="_blank" className="underline">
                política de privacidad
              </a>
              .
            </span>
          </label>
        )}
        {submit.isError && (
          <p role="alert" className="mt-4 text-alert">
            {submit.error.message}
          </p>
        )}
        <button className="btn-main mt-6 w-full" disabled={submit.isPending}>
          {creating ? 'Crear cuenta' : 'Entrar'}
        </button>
        <p className="mt-4 text-sm text-soft">
          {creating ? (
            <>
              ¿Ya tenés cuenta?{' '}
              <Link to="/" className="underline">
                Entrá
              </Link>
            </>
          ) : open ? (
            <>
              ¿No tenés cuenta?{' '}
              <Link to="/registro" className="underline">
                Creá una
              </Link>
            </>
          ) : (
            'Para crear una cuenta hace falta un enlace de invitación.'
          )}
        </p>
      </form>
    </main>
  )
}
