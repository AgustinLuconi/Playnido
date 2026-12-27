import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Clapperboard, Compass, ListMusic, Music, type LucideIcon } from 'lucide-react'
import { useRef, useState, type DragEvent, type ReactNode } from 'react'
import { BRAND } from './brand.ts'
import { api, type MediaItem, type User } from './lib/api.ts'
import { Link } from './lib/Link.tsx'
import { refreshEvery } from './library/waiting.ts'
import { navigate, usePath } from './lib/router.ts'
import { AccountMenu, Storage } from './library/AccountMenu.tsx'
import { Bird } from './library/Bird.tsx'
import { birdTint } from './library/Cover.tsx'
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
  const [showAccount, setShowAccount] = useState(false)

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
      <div
        className={`min-h-dvh pb-[calc(var(--nav-h)+var(--bar-h)+var(--safe)+2.5rem)] ${user ? 'md:pl-60' : ''}`}
        {...drag}
      >
        <header
          className={`mx-auto flex max-w-6xl items-center justify-between px-4 pt-3 md:px-8 ${user ? 'md:hidden' : ''}`}
        >
          <Brand to={user ? '/' : '/explorar'} />
          {user ? (
            <AccountButton user={user} onClick={() => setShowAccount(true)} />
          ) : (
            <Link to="/" className="btn-main">
              Entrar
            </Link>
          )}
        </header>
        {user && (
          <Sections path={path}>
            {library.data && <Storage library={library.data} className="px-3" />}
            <AccountButton user={user} onClick={() => setShowAccount(true)} showName />
          </Sections>
        )}
        <main className="mx-auto max-w-6xl px-4 pt-3 md:px-8 md:pt-8">{page()}</main>
        {!user && (
          <footer className="mx-auto mt-14 flex max-w-6xl gap-5 px-4 text-sm md:px-8 text-soft">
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
      {user && showAccount && (
        <AccountMenu
          user={user}
          library={library.data}
          onInvite={() => {
            setShowAccount(false)
            setInviting(true)
          }}
          onLogout={() => logout.mutate()}
          onClose={() => setShowAccount(false)}
        />
      )}
      {inviting && <InviteDialog onClose={() => setInviting(false)} />}
    </PlayerProvider>
  )
}

const SECTIONS: { path: string; label: string; icon: LucideIcon }[] = [
  { path: '/', label: 'Música', icon: Music },
  { path: '/videos', label: 'Videos', icon: Clapperboard },
  { path: '/listas', label: 'Listas', icon: ListMusic },
  { path: '/explorar', label: 'Explorar', icon: Compass },
]

/** Las secciones: abajo y al alcance del pulgar en el celular, al costado en la compu. */
function Sections({ path, children }: { path: string; children: ReactNode }) {
  return (
    <div
      data-nav
      className="fixed inset-x-0 bottom-0 z-11 border-t border-line bg-lift pb-(--safe) md:inset-y-0 md:z-1 md:right-auto md:flex md:w-60 md:flex-col md:border-t-0 md:border-r md:bg-shell md:px-3 md:pt-6 md:pb-[calc(var(--bar-h)+1rem)]"
    >
      <div className="hidden px-3 pb-6 md:block">
        <Brand to="/" />
      </div>
      <nav
        aria-label="Secciones"
        className="grid h-(--nav-h) grid-cols-4 md:flex md:h-auto md:flex-col md:gap-1"
      >
        {SECTIONS.map(({ path: to, label, icon: Icon }) => {
          const active = to === '/' ? path === '/' : path.startsWith(to)
          return (
            <Link key={to} to={to} aria-current={active ? 'page' : undefined} className="nav-item">
              <Icon className={`size-6 md:size-5 ${active ? 'text-teal' : ''}`} aria-hidden="true" />
              {label}
            </Link>
          )
        })}
      </nav>
      <div className="mt-auto hidden space-y-4 md:block">{children}</div>
    </div>
  )
}

function Brand({ to }: { to: string }) {
  return (
    <Link to={to} className="inline-flex items-center gap-2 text-xl font-bold tracking-tight">
      <img src="/icon.svg" alt="" className="size-8" />
      {BRAND}
    </Link>
  )
}

/** Cada persona es un ave, la misma que se ve en su canal. */
function AccountButton({
  user,
  onClick,
  showName = false,
}: {
  user: User
  onClick: () => void
  showName?: boolean
}) {
  return (
    <button
      type="button"
      aria-label="Tu cuenta"
      onClick={onClick}
      className={
        showName
          ? 'flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left font-medium hover:bg-line/60'
          : 'btn-icon -mr-1.5'
      }
    >
      <span
        className="bird-tint size-10 shrink-0 overflow-hidden rounded-full"
        style={birdTint(user.handle ?? user.id)}
      >
        <Bird id={user.handle ?? user.id} className="size-10" />
      </span>
      {showName && <span className="truncate">{user.name}</span>}
    </button>
  )
}
