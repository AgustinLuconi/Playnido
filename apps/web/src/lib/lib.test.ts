import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, type MediaItem } from './api.ts'
import { eggFor } from './egg.ts'
import { moodFor } from './mood.ts'
import { pulseAt } from './rhythm.ts'
import { lineAt, parseLyrics } from './lrc.ts'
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

describe('ánimo de cada tema', () => {
  it('es siempre el mismo y sus colores acompañan al huevo', () => {
    expect(moodFor('abc')).toEqual(moodFor('abc'))
    expect(moodFor('abc').colors[0]).toBe(eggFor('abc').shell)
  })
  it('reparte todos los colores y movimientos', () => {
    const moods = Array.from({ length: 400 }, (_, i) => moodFor(`tema-${i}`))
    expect(new Set(moods.map((mood) => mood.colors.join())).size).toBe(18)
    expect(new Set(moods.map((mood) => mood.move)).size).toBe(4)
    expect(moods.every(({ tempo }) => tempo >= 1.8 && tempo <= 3.2)).toBe(true)
  })
  it('coincide con la app del teléfono', () => {
    // Los mismos valores están en `units_test.dart`.
    expect(['a', 'tema-1', 'tema-2'].map((id) => moodFor(id))).toEqual([
      { colors: ['#2f9c8b', '#f08a6c', '#f6d98a'], move: 'salto', tempo: 1.8 },
      { colors: ['#a8a065', '#6fbcb0', '#c4cf6a'], move: 'salto', tempo: 3 },
      { colors: ['#9fcfc4', '#f4a98c', '#f5dc8c'], move: 'vaiven', tempo: 2.2 },
    ])
  })
})

describe('ritmo', () => {
  const rhythm = { beats: [1, 1.5, 2, 6], force: [9, 9, 0, 9] }
  it('antes del primer golpe y en un silencio no se mueve', () => {
    for (const time of [0, 0.99, 5]) {
      const { beat, sway, hop, waves } = pulseAt(rhythm, time)
      expect(Math.abs(beat) + Math.abs(sway) + hop + (waves[0]?.glow ?? 0)).toBeCloseTo(0)
    }
  })
  it('golpea justo a tiempo y va de un lado al otro', () => {
    expect(pulseAt(rhythm, 1)).toMatchObject({ beat: 1, sway: 1 })
    expect(pulseAt(rhythm, 1.25).hop).toBeCloseTo(1)
    expect(pulseAt(rhythm, 1.4999).sway).toBeCloseTo(-1)
    expect(pulseAt(rhythm, 1.5)).toMatchObject({ beat: 1, sway: -1 })
  })
  it('coincide con la app del teléfono', () => {
    // Los mismos valores están en `units_test.dart`.
    const { beat, sway, hop, waves } = pulseAt({ beats: [0.4, 0.9, 1.5], force: [8, 5, 7] }, 1.1)
    const values = [beat, sway, hop, ...waves.flatMap(({ size, glow }) => [size, glow])]
    expect(values.map((value) => value.toFixed(4)).join(' ')).toBe(
      '0.1464 -0.3148 0.5453 0.1667 0.4630 0.5833 0.3704',
    )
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

describe('letras', () => {
  it('lee los tiempos, los repetidos y el desfase', () => {
    const lines = parseLyrics(
      '[ti:Tema]\n[offset:+500]\n[00:10.50][01:00]Estribillo\n[00:02:00]Uno <00:02.50>dos\n[00:20.00]',
    )
    expect(lines).toEqual([
      { at: 1.5, text: 'Uno dos' },
      { at: 10, text: 'Estribillo' },
      { at: 19.5, text: '' },
      { at: 59.5, text: 'Estribillo' },
    ])
    expect([0, 1.5, 12, 100].map((time) => lineAt(lines, time))).toEqual([-1, 0, 1, 3])
  })
  it('deja el texto común como está', () => {
    const lines = parseLyrics('\nUna\n\n[Estribillo]\nDos\n')
    expect(lines.map(({ text }) => text)).toEqual(['Una', '', '[Estribillo]', 'Dos'])
    expect(lineAt(lines, 50)).toBe(-1)
    expect(parseLyrics('')).toEqual([])
  })
})
