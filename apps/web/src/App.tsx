import { useQuery } from '@tanstack/react-query'
import { AuthPage } from './auth/AuthPage.tsx'
import { api, ApiError } from './lib/api.ts'
import { LibraryPage } from './library/LibraryPage.tsx'

export function App() {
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
  if (me.data) return <LibraryPage user={me.data} />
  const invite =
    location.pathname === '/registro'
      ? new URLSearchParams(location.search).get('invitacion')
      : null
  return <AuthPage invite={invite} />
}
