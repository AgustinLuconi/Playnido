import { useCallback, useEffect, useState, type RefObject } from 'react'

/** Cuándo apagarse: en un momento (en milisegundos) o al terminar lo que suena. */
export type Sleep = number | 'end' | null

/** Cuánto tarda en bajar el volumen antes de apagarse. */
const FADE_MS = 10_000

/** Apaga la música sola después de un rato, bajando de a poco. */
export function useSleep(media: RefObject<HTMLMediaElement | null>, volume: number) {
  const [sleep, setSleep] = useState<Sleep>(null)
  const sleepIn = useCallback(
    (minutes: number | 'end' | null) =>
      setSleep(typeof minutes === 'number' ? Date.now() + minutes * 60_000 : minutes),
    [],
  )

  useEffect(() => {
    if (typeof sleep !== 'number') return
    const element = media.current
    const check = () => {
      const left = sleep - Date.now()
      if (left <= 0) {
        clearInterval(timer)
        element?.pause()
        setSleep(null)
      } else if (element && left < FADE_MS) element.volume = volume * (left / FADE_MS)
    }
    const timer = setInterval(check, 250)
    return () => {
      clearInterval(timer)
      // Al apagarse, o si se arrepiente, vuelve a como estaba.
      if (element) element.volume = volume
    }
  }, [sleep, media, volume])

  return { sleep, setSleep: sleepIn }
}

/** Los minutos que faltan, para arriba: "1" durante el último. */
export function useMinutesLeft(sleep: Sleep): number | null {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (typeof sleep !== 'number') return
    const update = () => setNow(Date.now())
    update()
    const timer = setInterval(update, 1000)
    return () => clearInterval(timer)
  }, [sleep])
  return typeof sleep === 'number' ? Math.max(1, Math.ceil((sleep - now) / 60_000)) : null
}
