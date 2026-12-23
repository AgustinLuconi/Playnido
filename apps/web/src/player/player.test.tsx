import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { api, type MediaItem } from '../lib/api.ts'
import { PlayerBar } from './PlayerBar.tsx'
import { PlayerProvider, usePlayer } from './PlayerContext.tsx'

const item = (id: string, status: MediaItem['status'] = 'ready'): MediaItem => ({
  id,
  title: `Tema ${id}`,
  artist: null,
  album: null,
  duration_seconds: 60,
  status,
  error: null,
  cover_url: null,
})

const items = [item('a'), item('b', 'processing'), item('c')]
const playUrl = vi.spyOn(api, 'play')

function Buttons() {
  const player = usePlayer()
  return items.map((i) => (
    <button key={i.id} onClick={() => player.play(i)}>
      {i.id}
    </button>
  ))
}

const view = (list: MediaItem[]) => (
  <PlayerProvider items={list}>
    <Buttons />
    <PlayerBar />
  </PlayerProvider>
)

const audio = () => document.querySelector('audio')!

beforeEach(() => {
  localStorage.clear()
  playUrl.mockReset().mockImplementation(async (id) => ({ url: `/archivo/${id}` }))
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined)
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(async function (
    this: HTMLMediaElement,
  ) {
    fireEvent.play(this)
  })
})

const click = (name: string) => act(async () => fireEvent.click(screen.getByRole('button', { name })))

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
    () => new Promise((resolve) => (release = () => resolve({ url: '/archivo/lento' }))),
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
