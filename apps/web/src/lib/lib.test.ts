import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, type MediaItem } from './api.ts'
import { eggFor } from './egg.ts'
import { search } from './search.ts'
import { formatSize, formatTime } from './format.ts'

afterEach(() => vi.unstubAllGlobals())

describe('formato', () => {
  it('muestra los tiempos', () => {
    expect([null, 0, 65, 3725].map(formatTime)).toEqual(['0:00', '0:00', '1:05', '1:02:05'])
    expect(formatTime(Number.NaN)).toBe('0:00')
  })
  it('muestra el espacio con coma', () => {
    expect(formatSize(5 * 1024 ** 2)).toBe('5 MB')
    expect(formatSize(1.5 * 1024 ** 3)).toBe('1,5 GB')
  })
})

describe('huevos', () => {
  it('el mismo tema da siempre el mismo huevo', () => {
    expect(eggFor('abc')).toEqual(eggFor('abc'))
    expect(eggFor('abc')).not.toEqual(eggFor('abd'))
  })
  it('usa todos los colores', () => {
    const shells = new Set(Array.from({ length: 300 }, (_, i) => eggFor(`tema-${i}`).shell))
    expect(shells.size).toBe(6)
  })
})

describe('api', () => {
  it('pasa el mensaje del servidor', async () => {
    vi.stubGlobal('fetch', async () =>
      Response.json({ detail: 'No te queda espacio.' }, { status: 400 }),
    )
    await expect(api.library()).rejects.toThrow('No te queda espacio.')
  })
  it('explica cuando no hay conexión', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('failed')
    })
    await expect(api.library()).rejects.toThrow('No hay conexión')
  })
})

describe('búsqueda', () => {
  const item = (title: string, artist: string | null = null) =>
    ({ title, artist, album: null }) as MediaItem
  const all = [item('Canción del árbol', 'Dúo Ñandú'), item('Zamba'), item('100% real')]
  const find = (query: string) => search(all, query).map(({ title }) => title)

  it('no le importan tildes, mayúsculas ni el orden', () => {
    expect(find('nandu CANCION')).toEqual(['Canción del árbol'])
    expect(find('arb')).toEqual(['Canción del árbol'])
    expect(find('100%')).toEqual(['100% real'])
  })
  it('todas las palabras tienen que estar', () => {
    expect(find('zamba ñandu')).toEqual([])
    expect(find('  ')).toEqual([])
  })
})
