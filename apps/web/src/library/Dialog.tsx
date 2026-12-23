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
      className="m-auto w-[min(100%-2rem,26rem)] max-h-[85dvh] overflow-y-auto rounded-2xl bg-lift p-6 text-ink"
    >
      <h2 className="text-xl font-semibold">{title}</h2>
      {children}
    </dialog>
  )
}
