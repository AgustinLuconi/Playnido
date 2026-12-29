import { useEffect, useRef, type ReactNode } from 'react'

export function Dialog({
  title,
  onClose,
  children,
}: {
  title: string
  onClose: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onClick={(event) => {
        // Tocar afuera cierra. Afuera es el fondo, que para el navegador también es el <dialog>.
        const box = event.currentTarget.getBoundingClientRect()
        const { clientX: x, clientY: y, target, currentTarget } = event
        const inside = x >= box.left && x <= box.right && y >= box.top && y <= box.bottom
        if (target === currentTarget && !inside) onClose()
      }}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      className="sheet m-auto max-h-[85dvh] w-full max-w-none overflow-y-auto rounded-t-3xl bg-lift p-6 pb-[calc(1.5rem+var(--safe))] text-ink max-sm:mb-0 sm:w-[26rem] sm:rounded-2xl"
    >
      <h2 className="text-xl font-semibold wrap-anywhere">{title}</h2>
      {children}
    </dialog>
  )
}
