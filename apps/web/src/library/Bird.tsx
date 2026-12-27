import { useEffect, useRef } from 'react'
import { birdFor, type BirdName } from '../lib/bird.ts'
import { STILL, steadyPulse, type Pulse } from '../lib/rhythm.ts'
import frames from '../birds/frames.json'

const files = import.meta.glob<string>('../birds/*/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
})
const url = (name: BirdName, part: string) => files[`../birds/${name}/${part}.webp`] ?? ''

/** El ave de un id, quieta: de cerca, para lo chico, o entera. */
export function Bird({
  id,
  whole = false,
  className,
}: {
  id: string
  whole?: boolean
  className: string
}) {
  const { name } = birdFor(id)
  return (
    <img
      src={url(name, whole ? 'whole' : 'bust')}
      alt=""
      loading="lazy"
      className={`${className} object-contain`}
    />
  )
}

// Las láminas que arman el movimiento: 14 poses del cuerpo; 17 giros de la cabeza por cada una de
// las 3 aperturas del pico, y 5 más con los ojos cerrados.
const PARTS = ['branch', 'body', 'head'] as const
// Los píxeles que ocupa cada unidad del modelo.
const PIXELS = 240
// Lo que el lienzo sobresale arriba y abajo, para que las ondas no se corten.
const MARGIN = 80
const BODY = { columns: 5, poses: 14 }
const HEAD = { columns: 8, turns: 17, shut: 51 }

/** El centro y el tamaño de un cuadro, en la medida del modelo. */
type Frame = number[]
type Sheets = Record<(typeof PARTS)[number] | 'whole', HTMLImageElement>

/**
 * El ave en grande, parada en su rama. Con cada golpe se agacha, abre el pico y levanta las alas;
 * entre un golpe y otro salta y mira para el otro lado.
 */
export function DancingBird({
  id,
  playing,
  pulse,
  tempo,
}: {
  id: string
  playing: boolean
  pulse: (() => Pulse) | null
  /** Lo que tarda en ir y volver si el tema no tiene un ritmo claro. */
  tempo: number
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const elapsed = useRef(0)
  const { name } = birdFor(id)
  useEffect(() => {
    const canvas = ref.current
    const pen = canvas?.getContext('2d')
    if (!canvas || !pen) return
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const moving = playing && !still
    const sheets = Object.fromEntries(
      [...PARTS, 'whole' as const].map((part) => {
        const image = new Image()
        image.onload = () => paint()
        image.src = url(name, part)
        return [part, image]
      }),
    ) as Sheets
    const paint = () => {
      const { clientWidth: width, clientHeight: height } = canvas
      const ratio = Math.min(window.devicePixelRatio, 3)
      if (canvas.width !== Math.round(width * ratio)) canvas.width = Math.round(width * ratio)
      if (canvas.height !== Math.round(height * ratio)) canvas.height = Math.round(height * ratio)
      pen.setTransform(ratio, 0, 0, ratio, 0, 0)
      pen.clearRect(0, 0, width, height)
      const now = elapsed.current
      const felt = still ? STILL : (pulse?.() ?? steadyPulse(now, tempo / 2))
      draw(pen, width, height, sheets, frames[name], felt, moving && now % 4.3 > 4.17)
    }
    let frame = 0
    let last = 0
    const step = (time: number) => {
      if (last) elapsed.current += Math.min(0.1, (time - last) / 1000)
      last = time
      paint()
      frame = requestAnimationFrame(step)
    }
    if (moving) frame = requestAnimationFrame(step)
    const resized = new ResizeObserver(() => paint())
    resized.observe(canvas)
    return () => {
      cancelAnimationFrame(frame)
      resized.disconnect()
      for (const image of Object.values(sheets)) image.onload = null
    }
  }, [name, playing, pulse, tempo])
  return (
    <div className="relative h-full max-h-[34rem] min-h-0 w-full">
      {/* En el celular la rama llega a los bordes de la pantalla; en grande se desvanece. */}
      <canvas
        ref={ref}
        aria-hidden="true"
        className="branch-fade pointer-events-none absolute -top-20 -left-6 h-[calc(100%+10rem)] w-[calc(100%+3rem)] text-ink"
      />
    </div>
  )
}

const between = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value))

/** Igual que en la app del teléfono (`bird.dart`). */
function draw(
  pen: CanvasRenderingContext2D,
  width: number,
  height: number,
  sheets: Sheets,
  at: Record<(typeof PARTS)[number] | 'whole', Frame>,
  { beat, sway, hop, waves }: Pulse,
  blinking: boolean,
) {
  // De la punta de la cola a la del pico: así entran las dos y queda en el medio.
  const [bodyX = 0, , bodyWidth = 0] = at.body
  const [headX = 0, , headWidth = 0] = at.head
  const [tail, beak] = [bodyX - bodyWidth / 2, headX + headWidth / 2]
  const unit = Math.min(width / Math.max(3.3, beak - tail + 0.3), (height - 2 * MARGIN) / 3.35)
  const loaded = (image: HTMLImageElement) => image.complete && image.naturalWidth > 0
  pen.imageSmoothingQuality = 'high'
  pen.save()
  pen.translate(width / 2, height / 2)

  const circle = (radius: number) => {
    pen.beginPath()
    pen.arc(0, 0, radius * unit, 0, 2 * Math.PI)
  }
  pen.fillStyle = '#fff'
  pen.globalAlpha = 0.2
  for (const radius of [1.5 + 0.1 * beat, 1.15 + 0.08 * beat]) {
    circle(radius)
    pen.fill()
  }
  pen.strokeStyle = getComputedStyle(pen.canvas).color
  pen.lineWidth = 2.5
  for (const { size, glow } of waves) {
    pen.globalAlpha = 0.3 * glow
    circle(1.5 + 0.7 * size)
    pen.stroke()
  }
  pen.globalAlpha = 1

  pen.translate((-(tail + beak) / 2) * unit, 0)
  /** Dibuja el cuadro `index` de una lámina en su lugar. */
  const put = (image: HTMLImageElement, [x = 0, y = 0, w = 0, h = 0]: Frame, columns = 1, index = 0) => {
    const [cellWidth, cellHeight] = [Math.round(w * PIXELS), Math.round(h * PIXELS)]
    pen.drawImage(
      image,
      (index % columns) * cellWidth,
      Math.floor(index / columns) * cellHeight,
      cellWidth,
      cellHeight,
      (x - w / 2) * unit,
      -(y + h / 2) * unit,
      w * unit,
      h * unit,
    )
  }
  if (!PARTS.every((part) => loaded(sheets[part]))) {
    // Mientras bajan las láminas se ve quieta.
    if (loaded(sheets.whole)) {
      const [x = 0, y = 0, w = 0, h = 0] = at.whole
      pen.drawImage(sheets.whole, (x - w / 2) * unit, -(y + h / 2) * unit, w * unit, h * unit)
    }
    pen.restore()
    return
  }
  // La rama se dobla con el golpe.
  const dip = 0.07 * beat * unit
  pen.save()
  pen.translate(0, dip + 1.4 * unit)
  pen.rotate(0.006 * sway)
  pen.translate(0, -1.4 * unit)
  put(sheets.branch, at.branch)
  pen.restore()

  const squash = 0.035 * beat - 0.015 * hop
  pen.translate(0, dip - 0.13 * hop * unit + 0.8 * unit)
  pen.scale(1 + squash * 0.8, 1 - squash)
  pen.translate(0, -0.8 * unit)
  const pose = Math.round(between(beat * 1.12, 0, 1) * (BODY.poses - 1))
  put(sheets.body, at.body, BODY.columns, pose)
  const turn = Math.round(between(8 + 8.8 * sway, 0, HEAD.turns - 1))
  const open = Math.round(between(beat * 2.4, 0, 2))
  const face = blinking && !open ? HEAD.shut + Math.round(turn / 4) : open * HEAD.turns + turn
  put(sheets.head, at.head, HEAD.columns, face)
  pen.restore()
}
