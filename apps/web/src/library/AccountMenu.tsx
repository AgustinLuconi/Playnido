import { Bird, LogOut, ShieldCheck, UserPlus, type LucideIcon } from 'lucide-react'
import type { Library, User } from '../lib/api.ts'
import { formatSize } from '../lib/format.ts'
import { Link } from '../lib/Link.tsx'
import { Dialog } from './Dialog.tsx'

const ROW = 'flex min-h-12 w-full items-center gap-3 rounded-lg px-3 text-left font-medium hover:bg-line'

/** Lo de la cuenta y lo de quien administra, con su nombre y no solo con un ícono. */
export function AccountMenu({
  user,
  library,
  onInvite,
  onLogout,
  onClose,
}: {
  user: User
  library: Library | undefined
  onInvite: () => void
  onLogout: () => void
  onClose: () => void
}) {
  return (
    <Dialog title={user.name} onClose={onClose}>
      <p className="truncate text-soft">{user.email}</p>
      {library && <Storage library={library} className="mt-4" />}
      <div className="-mx-3 mt-4">
        <Link to="/cuenta" className={ROW} onNavigate={onClose}>
          <Label icon={Bird} text="Tu canal" />
        </Link>
        {user.role === 'admin' && (
          <>
            <button type="button" className={ROW} onClick={onInvite}>
              <Label icon={UserPlus} text="Invitar" />
            </button>
            <Link to="/moderacion" className={ROW} onNavigate={onClose}>
              <Label icon={ShieldCheck} text="Moderación" />
            </Link>
          </>
        )}
        <button type="button" className={ROW} onClick={onLogout}>
          <Label icon={LogOut} text="Cerrar sesión" />
        </button>
      </div>
    </Dialog>
  )
}

function Label({ icon: Icon, text }: { icon: LucideIcon; text: string }) {
  return (
    <>
      <Icon className="size-5 text-soft" aria-hidden="true" />
      {text}
    </>
  )
}

export function Storage({ library, className = '' }: { library: Library; className?: string }) {
  return (
    <div className={`text-sm text-soft ${className}`}>
      <progress
        className="block h-1.5 w-full"
        max={library.quota_bytes || 1}
        value={library.used_bytes}
        aria-label="Espacio usado"
      />
      <p className="mt-1.5">
        Usás {formatSize(library.used_bytes)} de {formatSize(library.quota_bytes)}
      </p>
    </div>
  )
}
