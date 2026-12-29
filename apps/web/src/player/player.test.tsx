import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { api, type MediaItem } from '../lib/api.ts'
import { PlayerBar } from './PlayerBar.tsx'
import { PlayerProvider, usePlayer } from './PlayerContext.tsx'
import { startPosition } from './resume.ts'

const item = (
  id: string,
  status: MediaItem['status'] = 'ready',
  kind: MediaItem['kind'] = 'audio',
): MediaItem => ({
  id,
  kind,
  progress: 100,
  favorite: false,
  position_seconds: kind === 'video' ? 30 : 0,
  title: `Tema ${id}`,
  artist: null,
  album: null,
  duration_seconds: 60,
  status,
  error: null,
  cover_url: null,
  visibility: 'private',
  mine: true,
  channel: null,
  published_at: null,
  description: null,
  license: null,
  license_author: null,
  license_source_url: null,
  has_lyrics: false,
  has_rhythm: false,
  removal_reason: null,
  claim: null,
})

const items = [
  item('a'),
  item('v', 'ready', 'video'),
  item('b', 'processing'),
  item('c'),
  item('w', 'ready', 'video'),
]
const playUrl = vi.spyOn(api, 'play')

function Buttons() {
  const player = usePlayer()
  return items.map((i) => (
    <button
      key={i.id}
      onClick={() =>
        player.play(
          items.filter((other) => other.kind === i.kind),
          i,
        )
      }
    >
      {i.id}
    </button>
  ))
}

const view = (list: MediaItem[]) => (
  <QueryClientProvider client={new QueryClient()}>
    <PlayerProvider items={list}>
      <Buttons />
      <PlayerBar />
    </PlayerProvider>
  </QueryClientProvider>
)

const audio = () => document.querySelector('video')!

const save = vi.spyOn(api, 'savePosition').mockResolvedValue(undefined)

const addPlay = vi.spyOn(api, 'addPlay').mockResolvedValue(undefined)

beforeEach(() => {
  addPlay.mockClear()
  save.mockClear()
  localStorage.clear()
  history.replaceState(null, '')
  playUrl.mockReset().mockImplementation(async (id) => ({
    type: 'file',
    url: `/archivo/${id}`,
    audio_url: 'vw'.includes(id) ? `/audio/${id}` : null,
  }))
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined)
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(async function (
    this: HTMLMediaElement,
  ) {
    fireEvent.play(this)
  })
})

const click = (name: string) =>
  act(async () => fireEvent.click(screen.getByRole('button', { name })))

it('al terminar pasa al siguiente que esté listo', async () => {
  render(view(items))
  await click('a')
  expect(audio().src).toContain('/archivo/a')
  await act(async () => fireEvent.ended(audio()))
  expect(audio().src).toContain('/archivo/c')
  expect(screen.getByRole('button', { name: 'Siguiente' })).toBeDisabled()
})

it('si se elige otro tema enseguida, gana el último', async () => {
  let release = () => {}
  playUrl.mockImplementationOnce(
    () =>
      new Promise(
        (resolve) =>
          (release = () => resolve({ type: 'file', url: '/archivo/lento', audio_url: null })),
      ),
  )
  render(view(items))
  await click('a')
  await click('c')
  await act(async () => release())
  expect(audio().src).toContain('/archivo/c')
})

it('si el enlace venció pide otro una sola vez y después avisa', async () => {
  render(view(items))
  await click('a')
  await act(async () => fireEvent.error(audio()))
  expect(playUrl).toHaveBeenCalledTimes(2)
  await act(async () => fireEvent.error(audio()))
  expect(playUrl).toHaveBeenCalledTimes(2)
  expect(screen.getByRole('alert')).toHaveTextContent('No pudimos reproducir')
})

it('si borran el tema que suena, el reproductor se va', async () => {
  const { rerender } = render(view(items))
  await click('a')
  rerender(view([item('c')]))
  expect(screen.queryByRole('region', { name: 'Reproductor' })).toBeNull()
  expect(audio().getAttribute('src')).toBeNull()
})

it('después de un video viene otro video, no un tema', async () => {
  render(view(items))
  await click('v')
  await act(async () => fireEvent.ended(audio()))
  expect(audio().src).toContain('/archivo/w')
})

it('el video sigue donde había quedado y pasa a solo audio en el mismo punto', async () => {
  render(view(items))
  await click('v')
  expect(audio().currentTime).toBe(30)
  expect(screen.getByRole('region', { name: 'Video' })).toBeVisible()

  audio().currentTime = 42
  await click('Solo audio')
  expect(audio().src).toContain('/audio/v')
  expect(audio().currentTime).toBe(42)
  expect(screen.queryByRole('region', { name: 'Video' })).toBeNull()

  await act(async () => fireEvent.click(screen.getAllByRole('button', { name: 'Ver video' })[0]!))
  expect(audio().src).toContain('/archivo/v')
  expect(audio().currentTime).toBe(42)
})

it('al pausar un video guarda la posición; en un tema corto, no', async () => {
  vi.spyOn(HTMLMediaElement.prototype, 'readyState', 'get').mockReturnValue(4)
  render(view(items))
  await click('v')
  audio().currentTime = 50
  await act(async () => fireEvent.pause(audio()))
  expect(save).toHaveBeenLastCalledWith('v', 50)
  save.mockClear()
  await click('a')
  audio().currentTime = 20
  await act(async () => fireEvent.pause(audio()))
  expect(save).not.toHaveBeenCalled()
})

it('un video casi terminado arranca de nuevo', () => {
  const long = { ...item('v', 'ready', 'video'), duration_seconds: 600 }
  expect([2, 100, 584, 590].map((s) => startPosition(long, s))).toEqual([0, 100, 584, 0])
  expect(startPosition(item('a'), 40)).toBe(0)
})

it('queda en el historial recién después de escuchar diez segundos', async () => {
  vi.spyOn(HTMLMediaElement.prototype, 'readyState', 'get').mockReturnValue(4)
  render(view(items))
  await click('a')
  const listenTo = (second: number) =>
    act(async () => {
      audio().currentTime = second
      fireEvent.timeUpdate(audio())
    })
  await listenTo(1)
  await listenTo(40) // Adelantar no cuenta.
  for (let second = 41; second <= 48; second++) await listenTo(second)
  expect(addPlay).not.toHaveBeenCalled()
  for (let second = 49; second <= 60; second++) await listenTo(second)
  expect(addPlay.mock.calls).toEqual([['a']])
})

it('repetir todo vuelve al primero', async () => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true
  }
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.open = false
  }
  render(view(items))
  await click('c')
  await click('Cola')
  await click('Sin repetir')
  await act(async () => fireEvent.ended(audio()))
  expect(audio().src).toContain('/archivo/a')
})

it('reproduce lo publicado por otras personas sin tenerlo en la biblioteca', async () => {
  const foreign = { ...item('ajeno'), mine: false }
  const Play = () => {
    const player = usePlayer()
    return <button onClick={() => player.play([foreign], foreign)}>ajeno</button>
  }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PlayerProvider items={[]} signedIn={false}>
        <Play />
        <PlayerBar />
      </PlayerProvider>
    </QueryClientProvider>,
  )
  await act(async () => fireEvent.click(screen.getByText('ajeno')))
  expect(playUrl).toHaveBeenCalledWith('ajeno')
  fireEvent.click(screen.getByRole('button', { name: 'Agrandar reproductor' }))
  expect(screen.getByRole('link', { name: 'Tema ajeno' })).toHaveAttribute('href', '/ver/ajeno')
  // Sin cuenta no se guarda el historial.
  await act(async () => fireEvent.ended(audio()))
  expect(addPlay).not.toHaveBeenCalled()
})

it('al llegar a lo último sigue con cosas parecidas, salvo que se apague', async () => {
  const related = vi
    .spyOn(api, 'related')
    .mockResolvedValue([item('w', 'ready', 'video'), { ...item('ajeno'), mine: false }, item('c')])
  render(view(items))
  await act(async () => fireEvent.click(screen.getByText('c')))
  expect(related).toHaveBeenCalledWith('c')
  await act(async () => fireEvent.click(screen.getByLabelText('Siguiente')))
  await act(async () => fireEvent.click(screen.getByLabelText('Siguiente')))
  expect(playUrl.mock.lastCall).toEqual(['ajeno'])

  await act(async () => fireEvent.click(screen.getByLabelText('Cola')))
  related.mockClear()
  fireEvent.click(screen.getByRole('checkbox', { hidden: true }))
  await act(async () => fireEvent.click(screen.getByText('c')))
  expect(related).not.toHaveBeenCalled()
  expect(localStorage.getItem('seguir')).toBe('no')
  related.mockRestore()
})

it('el temporizador baja el volumen, apaga y deja todo como estaba', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause')
  const Sleep = () => {
    const player = usePlayer()
    return (
      <>
        <button onClick={() => player.setSleep(15)}>quince</button>
        <button onClick={() => player.setSleep('end')}>al terminar</button>
        <output>{String(player.sleep !== null)}</output>
      </>
    )
  }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PlayerProvider items={items}>
        <Buttons />
        <Sleep />
      </PlayerProvider>
    </QueryClientProvider>,
  )
  await click('a')
  await click('quince')
  pause.mockClear()
  await act(async () => vi.advanceTimersByTime(14 * 60_000))
  expect(audio().volume).toBe(1)
  await act(async () => vi.advanceTimersByTime(55_000))
  expect(audio().volume).toBeLessThan(0.6)
  expect(pause).not.toHaveBeenCalled()
  await act(async () => vi.advanceTimersByTime(6_000))
  expect(pause).toHaveBeenCalledOnce()
  expect(audio().volume).toBe(1)
  expect(screen.getByText('false')).toBeInTheDocument()
  vi.useRealTimers()

  await click('al terminar')
  await act(async () => fireEvent.ended(audio()))
  expect(audio().src).toContain('/archivo/a')
  // Fue por esa vez: después sigue como siempre.
  await act(async () => fireEvent.ended(audio()))
  expect(audio().src).toContain('/archivo/c')
})

it('antes del final prepara lo que sigue y no lo vuelve a pedir', async () => {
  const createUrl = vi.fn(() => 'blob:tema-c')
  const revokeUrl = vi.fn()
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: createUrl, revokeObjectURL: revokeUrl }))
  const download = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('sonido'))
  render(view(items))
  await click('a')
  Object.defineProperties(audio(), {
    readyState: { value: 4, configurable: true },
    duration: { value: 60, configurable: true },
  })
  const at = async (seconds: number) => {
    audio().currentTime = seconds
    await act(async () => fireEvent.timeUpdate(audio()))
  }
  await at(20)
  expect(playUrl).toHaveBeenCalledTimes(1)
  await at(40)
  await at(41)
  expect(playUrl).toHaveBeenCalledTimes(2)
  expect(playUrl).toHaveBeenLastCalledWith('c')
  await vi.waitFor(() => expect(createUrl).toHaveBeenCalledOnce())
  expect(download).toHaveBeenCalledOnce()

  await act(async () => fireEvent.ended(audio()))
  expect(audio().src).toBe('blob:tema-c')
  expect(playUrl).toHaveBeenCalledTimes(2)

  // Si ese archivo falla, pide uno nuevo.
  await act(async () => fireEvent.error(audio()))
  expect(revokeUrl).toHaveBeenCalledWith('blob:tema-c')
  expect(playUrl).toHaveBeenCalledTimes(3)
  expect(audio().src).toContain('/archivo/c')
  download.mockRestore()
})
