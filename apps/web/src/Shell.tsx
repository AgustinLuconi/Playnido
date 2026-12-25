import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CircleUserRound, LogOut, ShieldCheck, UserPlus } from 'lucide-react'
import { useRef, useState, type DragEvent, type ReactNode } from 'react'
import { BRAND } from './brand.ts'
import { api, type MediaItem, type User } from './lib/api.ts'
import { Link } from './lib/Link.tsx'
import { refreshEvery } from './library/waiting.ts'
import { navigate, usePath } from './lib/router.ts'
import { InviteDialog } from './library/InviteDialog.tsx'
import { LibraryPage } from './library/LibraryPage.tsx'
import { useUploads } from './library/useUploads.ts'
import { AccountPage } from './pages/AccountPage.tsx'
import { AdminPage } from './pages/AdminPage.tsx'
import { ChannelPage } from './pages/ChannelPage.tsx'
import { ClaimPage } from './pages/ClaimPage.tsx'
import { ExplorePage } from './pages/ExplorePage.tsx'
import { ItemPage } from './pages/ItemPage.tsx'
import { PrivacyPage, TermsPage } from './pages/LegalPage.tsx'
import { PlayerBar } from './player/PlayerBar.tsx'
import { PlayerProvider } from './player/PlayerContext.tsx'

const ACCEPT =
  'audio/*,video/*,.mp3,.m4a,.aac,.flac,.ogg,.opus,.wav,.aif,.aiff,.mp4,.m4v,.mov,.mkv,.webm,.avi'
const VIDEO_NAME = /\.(mp4|m4v|mov|mkv|webm|avi)$/i
const NO_ITEMS: MediaItem[] = []

/** Las páginas que se pueden ver sin cuenta. Las demás llevan a entrar. */
// oxlint-disable-next-line react/only-export-components
export function publicPage(path: string, user: User | null): ReactNode {
  const [, page, id = ''] = path.split('/')
  if (page === 'explorar') return <ExplorePage user={user} />
  if (page === 'terminos') return <TermsPage />
  if (page === 'privacidad') return <PrivacyPage />
  if (!id) return null
  if (page === 'c') return <ChannelPage key={id} handle={id.toLowerCase()} user={user} />
  if (page === 'ver') return <ItemPage key={id} id={id} user={user} />
  if (page === 'reclamo') return <ClaimPage key={id} id={id} />
  return null
}

/** Lo que está siempre: el encabezado, el reproductor y las subidas en marcha. */
export function Shell({ user }: { user: User | null }) {
  const queryClient = useQueryClient()
  const path = usePath()
  const library = useQuery({
    queryKey: ['library'],
    queryFn: api.library,
    enabled: user !== null,
    refetchInterval: ({ state }) =>
      refreshEvery(state.data?.items ?? NO_ITEMS),
  })
  const logout = useMutation({
    mutationFn: api.logout,
    onSuccess: () => {
      navigate('/')
      queryClient.setQueryData(['me'], null)
      // Que la próxima persona que entre en este navegador no vea nada de la anterior.
      queryClient.removeQueries({ predicate: ({ queryKey }) => queryKey[0] !== 'me' })
    },
  })
  const { uploads, add, dismiss } = useUploads()
  const fileInput = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [inviting, setInviting] = useState(false)

  const upload = (files: File[]) => {
    const last = files.at(-1)
    if (!last) return
    // Se muestra la sección donde va a aparecer lo que se sube.
    navigate(VIDEO_NAME.test(last.name) ? '/videos' : '/')
    add(files)
  }
  const drag = user && {
    onDragOver: (event: DragEvent) => {
      if (!event.dataTransfer.types.includes('Files')) return
      event.preventDefault()
      setDragging(true)
    },
    onDragLeave: (event: DragEvent) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false)
    },
    onDrop: (event: DragEvent) => {
      event.preventDefault()
      setDragging(false)
      upload(Array.from(event.dataTransfer.files))
    },
  }

  const page = () => {
    const shared = publicPage(path, user)
    if (shared || !user) return shared
    if (path === '/cuenta') return <AccountPage user={user} />
    if (path === '/moderacion' && user.role === 'admin') return <AdminPage />
    return (
      <LibraryPage
        path={path}
        library={library}
        uploads={uploads}
        onDismiss={dismiss}
        onPick={() => fileInput.current?.click()}
      />
    )
  }

  return (
    <PlayerProvider
      items={library.data?.items ?? NO_ITEMS}
      saved={library.data?.saved}
      signedIn={user !== null}
    >
      <div className="min-h-dvh pb-44" {...drag}>
        <header className="mx-auto flex max-w-5xl items-center px-4 pt-4">
          <Link to={user ? '/' : '/explorar'} className="mr-auto text-xl font-bold tracking-tight">
            {BRAND}
          </Link>
          {!user && (
            <Link to="/" className="btn-main">
              Entrar
            </Link>
          )}
          {user?.role === 'admin' && (
            <>
              <button
                type="button"
                className="btn-icon"
                aria-label="Invitar"
                title="Invitar"
                onClick={() => setInviting(true)}
              >
                <UserPlus className="size-5" />
              </button>
              <Link
                to="/moderacion"
                className="btn-icon"
                aria-label="Moderación"
                title="Moderación"
              >
                <ShieldCheck className="size-5" />
              </Link>
            </>
          )}
          {user && (
            <>
              <Link to="/cuenta" className="btn-icon" aria-label="Tu canal" title="Tu canal">
                <CircleUserRound className="size-5" />
              </Link>
              <button
                type="button"
                className="btn-icon"
                aria-label="Cerrar sesión"
                title="Cerrar sesión"
                onClick={() => logout.mutate()}
              >
                <LogOut className="size-5" />
              </button>
            </>
          )}
        </header>
        <main className="mx-auto max-w-5xl px-4 pt-4">
          {user ? <Tabs path={path} /> : path === '/explorar' && <h1 className="tab">Explorar</h1>}
          {page()}
        </main>
        {!user && (
          <footer className="mx-auto mt-14 flex max-w-5xl gap-5 px-4 text-sm text-soft">
            <Link to="/terminos" className="underline">
              Reglas y términos
            </Link>
            <Link to="/privacidad" className="underline">
              Privacidad
            </Link>
          </footer>
        )}
      </div>
      {user && (
        <input
          ref={fileInput}
          type="file"
          accept={ACCEPT}
          multiple
          hidden
          data-testid="archivos"
          onChange={(event) => {
            upload(Array.from(event.target.files ?? []))
            event.target.value = ''
          }}
        />
      )}
      {dragging && (
        <div className="pointer-events-none fixed inset-3 z-20 grid place-items-center rounded-3xl border-4 border-dashed border-teal bg-shell/90 text-3xl font-bold">
          Soltá los archivos para subirlos
        </div>
      )}
      <PlayerBar />
      {inviting && <InviteDialog onClose={() => setInviting(false)} />}
    </PlayerProvider>
  )
}

const TABS = [
  { path: '/', label: 'Música' },
  { path: '/videos', label: 'Videos' },
  { path: '/listas', label: 'Listas' },
  { path: '/explorar', label: 'Explorar' },
]

function Tabs({ path }: { path: string }) {
  return (
    <nav aria-label="Secciones" className="flex gap-3 sm:gap-5">
      {TABS.map((tab) => {
        const active = tab.path === '/' ? path === '/' : path.startsWith(tab.path)
        return (
          <Link
            key={tab.path}
            to={tab.path}
            aria-current={active ? 'page' : undefined}
            className={`tab ${active ? '' : 'text-soft/70 hover:text-soft'}`}
          >
            {tab.label}
          </Link>
        )
      })}
    </nav>
  )
}
