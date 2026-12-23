import { expect, it } from 'vitest'
import {
  createQueue,
  currentEntry,
  insert,
  keepOnly,
  moveUp,
  neighbor,
  remove,
  setShuffled,
  type Queue,
} from './queue.ts'

const ids = (queue: Queue) => queue.entries.map((entry) => entry.id).join('')
const abcd = () => createQueue(['a', 'b', 'c', 'd'], 'b', false)
const key = (queue: Queue, id: string) => queue.entries.find((entry) => entry.id === id)!.key

it('empieza por el tema elegido y conserva lo anterior', () => {
  const queue = abcd()
  expect([ids(queue), queue.index]).toEqual(['abcd', 1])
})

it('mezclar no corta lo que suena, y al sacarla vuelve el orden', () => {
  const mixed = setShuffled(abcd(), true, () => 0)
  expect(currentEntry(mixed)?.id).toBe('b')
  expect(mixed.index).toBe(0)
  expect([...ids(mixed)].toSorted().join('')).toBe('abcd')
  const back = setShuffled(mixed, false)
  expect([ids(back), back.index]).toEqual(['abcd', 1])
})

it('agregar a continuación o al final, y se mantiene después de mezclar', () => {
  let queue = insert(abcd(), ['x', 'y'], 'next')
  queue = insert(queue, ['z'], 'last')
  expect(ids(queue)).toBe('abxycdz')
  expect(ids(setShuffled(setShuffled(queue, true), false))).toBe('abxycdz')
})

it('agregar con la cola vacía la arma', () => {
  const queue = insert({ entries: [], index: -1, shuffled: false }, ['x'], 'next')
  expect(currentEntry(queue)?.id).toBe('x')
})

it('quitar y adelantar no tocan lo que suena', () => {
  const queue = abcd()
  expect(remove(queue, key(queue, 'b'))).toBe(queue)
  expect(currentEntry(remove(queue, key(queue, 'a')))?.id).toBe('b')
  expect(ids(moveUp(queue, key(queue, 'd')))).toBe('abdc')
  expect(moveUp(queue, key(queue, 'c'))).toBe(queue)
})

it('si se borra algo de la biblioteca sale de la cola', () => {
  const queue = keepOnly(abcd(), new Set(['b', 'd']))
  expect([ids(queue), queue.index]).toEqual(['bd', 0])
  const same = abcd()
  expect(keepOnly(same, new Set('abcd'))).toBe(same)
})

it('el final depende de si se repite', () => {
  const end = createQueue(['a', 'b'], 'b', false)
  expect(neighbor(end, 1, 'off')).toBeNull()
  expect(neighbor(end, 1, 'all')).toBe(0)
  const start = createQueue(['a', 'b'], 'a', false)
  expect(neighbor(start, -1, 'off')).toBeNull()
  expect(neighbor(start, -1, 'all')).toBe(1)
})
