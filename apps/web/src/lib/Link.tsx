import type { ReactNode } from 'react'
import { navigate } from './router.ts'

/** Un enlace adentro de la app: no recarga la página, así no se corta lo que está sonando. */
export function Link({
  to,
  onNavigate,
  children,
  ...rest
}: {
  to: string
  onNavigate?: () => void
  children: ReactNode
  className?: string
  title?: string
  'aria-label'?: string
  'aria-current'?: 'page'
}) {
  return (
    <a
      {...rest}
      href={to}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey) return
        event.preventDefault()
        onNavigate?.()
        navigate(to)
      }}
    >
      {children}
    </a>
  )
}
