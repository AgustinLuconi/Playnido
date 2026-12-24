import { useQuery } from '@tanstack/react-query'
import { AuthPage } from './auth/AuthPage.tsx'
import { api, ApiError } from './lib/api.ts'
import { usePath } from './lib/router.ts'
import { publicPage, Shell } from './Shell.tsx'

export function App() {
  const path = usePath()
  const me = useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      try {
        return await api.me()
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null
        throw error
      }
    },
    staleTime: Infinity,
  })

  if (me.isPending) return <p className="p-6 text-soft">Cargando…</p>
  if (me.isError) {
    return (
      <main className="p-6">
        <p role="alert">{me.error.message}</p>
        <button type="button" className="btn-main mt-4" onClick={() => void me.refetch()}>
          Reintentar
        </button>
      </main>
    )
  }
  // El catálogo se puede recorrer sin cuenta.
  if (me.data || publicPage(path, null)) return <Shell user={me.data ?? null} />
  const params = new URLSearchParams(location.search)
  return (
    <AuthPage
      key={path}
      invite={path === '/registro' ? params.get('invitacion') : null}
      registering={path === '/registro'}
    />
  )
}
