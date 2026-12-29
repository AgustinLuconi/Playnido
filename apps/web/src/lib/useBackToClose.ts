import { useEffect } from 'react'

const openLayer = () => (history.state as { layer?: string } | null)?.layer

/** El botón atrás del celular cierra lo que está abierto en vez de salir de la página. */
export function useBackToClose(name: string, open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) {
      // Se espera un instante: si otra cosa se abre en su lugar, se queda con esta entrada.
      const timer = setTimeout(() => openLayer() === name && history.back())
      return () => clearTimeout(timer)
    }
    const other = openLayer()
    if (other === undefined) history.pushState({ layer: name }, '', location.href)
    else if (other !== name) history.replaceState({ layer: name }, '', location.href)
    const onBack = () => openLayer() !== name && close()
    window.addEventListener('popstate', onBack)
    return () => window.removeEventListener('popstate', onBack)
  }, [name, open, close])
}
