import { Check } from 'lucide-react'
import { Dialog } from '../library/Dialog.tsx'
import { usePlayer } from './PlayerContext.tsx'
import { useMinutesLeft } from './useSleep.ts'

const MINUTES = [15, 30, 45, 60]

/** Para dormirse escuchando: en cuánto se apaga sola. */
export function SleepDialog({ onClose }: { onClose: () => void }) {
  const { sleep, setSleep, current } = usePlayer()
  const left = useMinutesLeft(sleep)
  const choose = (minutes: number | 'end' | null) => () => {
    setSleep(minutes)
    onClose()
  }
  const style =
    'flex min-h-12 w-full items-center justify-between rounded-lg px-3 text-left font-medium hover:bg-line'

  return (
    <Dialog title="Temporizador" onClose={onClose}>
      <p className="mt-1 text-soft">
        {left !== null
          ? `Se apaga en ${left} min.`
          : 'La música baja de a poco y se apaga sola.'}
      </p>
      <div className="-mx-3 mt-3 flex flex-col">
        {MINUTES.map((minutes) => (
          <button key={minutes} type="button" className={style} onClick={choose(minutes)}>
            {minutes === 60 ? 'En 1 hora' : `En ${minutes} minutos`}
          </button>
        ))}
        <button
          type="button"
          className={style}
          aria-pressed={sleep === 'end'}
          onClick={choose('end')}
        >
          {current?.kind === 'video' ? 'Al terminar este video' : 'Al terminar este tema'}
          {sleep === 'end' && <Check className="size-5 text-teal" aria-hidden="true" />}
        </button>
        {sleep !== null && (
          <button type="button" className={`${style} text-alert`} onClick={choose(null)}>
            Quitar el temporizador
          </button>
        )}
      </div>
    </Dialog>
  )
}
