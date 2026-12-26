import { useEffect, useRef } from 'react'

const EVERY = 200

/**
 * La luz del video sobre las franjas negras. Cada tanto se copia el cuadro en un lienzo diminuto,
 * que al agrandarse queda como una mancha con sus colores.
 */
export function VideoLight({
  video,
  playing,
}: {
  video: () => HTMLVideoElement | null
  playing: boolean
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const videoRef = useRef(video)
  useEffect(() => {
    videoRef.current = video
  })
  useEffect(() => {
    const paint = () => {
      const source = videoRef.current()
      const canvas = ref.current
      if (!source || !canvas || source.readyState < 2 || document.hidden) return
      const pen = canvas.getContext('2d')
      if (!pen) return
      // Un poco transparente: así los colores pasan de uno a otro sin saltos.
      pen.globalAlpha = 0.25
      pen.drawImage(source, 0, 0, canvas.width, canvas.height)
    }
    paint()
    if (!playing) return
    const timer = setInterval(paint, EVERY)
    return () => clearInterval(timer)
  }, [playing])
  return (
    <canvas
      ref={ref}
      width={16}
      height={9}
      aria-hidden="true"
      className="absolute inset-0 h-full w-full scale-125 opacity-55 blur-2xl"
    />
  )
}
