// Which worlds are kept painted, and with which close-up crops.
import assert from 'node:assert/strict'
import test from 'node:test'
import type { Engine } from '../src/engine.ts'
import { createResidency } from '../src/residency.ts'
import { WORLDS } from '../src/worlds.ts'

/** An engine with everything painted already but the `missing` worlds, which records the crops each world is left with and how often it was settled. */
function painted(missing: number[] = [], more = {}) {
  const crops = new Map<number, number>(), count = { settled: 0 }
  const engine = {
    layout: () => {},
    shapeless: () => [],
    flatten: () => {},
    release: () => {},
    settle: () => { count.settled++ },
    stale: (i: number) => missing.includes(i),
    trim: (i: number, _theme: string, _sharpness: number, e: number) => { crops.set(i, e) },
    ...more,
  }
  return { crops, count, residency: createResidency(engine as unknown as Engine, WORLDS, 'night', 0, () => {}) }
}

test('a world kept for two reasons has the crops asked for first', () => {
  const { crops, residency } = painted()
  residency.keep([[0, 1, 1], [3, 1, 0], [2, 0.5, -1], [3, 0.5, 2], [2, 0.25, 0]])
  residency.relayout()
  assert.deepEqual([...crops], [[0, 1], [3, 0], [2, 0]])
})

test('nothing counts as painted before the canvas has a size', async () => {
  const { crops, residency } = painted()
  let ready = false
  void residency.ready.then(() => { ready = true })
  residency.keep([[0, 1, 0], [1, 1, 0]]) // a touch while the page still loads
  await null
  assert.ok(!ready && crops.size === 0)
  residency.relayout()
  await null
  assert.ok(ready)
  assert.deepEqual([...crops], [[0, 0], [1, 0]])
})

/** Lets everything that waits on nothing outside go on. */
const settled = () => new Promise(setImmediate)

test('a world that fails to load does not hold up the next ones', async () => {
  Object.assign(globalThis, { document: { createElement: () => ({}) }, fetch: () => Promise.reject(new Error('offline')) })
  const { crops, residency } = painted([3])
  residency.keep([[3, 1, 0], [0, 1, 0]])
  residency.relayout()
  await settled()
  assert.deepEqual([...crops.keys()], [3, 0])
  residency.keep([[5, 1, 0]])
  await settled()
  assert.ok(crops.has(5))
})

test('a theme that has spread does not have the other let go while the view is to switch back to that', async () => {
  const { count, residency } = painted()
  residency.relayout()
  void residency.switchTo('day')
  void residency.switchTo('night') // pressed again as day spreads
  await settled()
  residency.settle('day')
  assert.equal(count.settled, 0)
  residency.settle('night')
  assert.equal(count.settled, 1)
})

test('a new theme may spread once the world on screen shows in it, but the first view opens only once that is sharp', async () => {
  Object.assign(globalThis, {
    document: { createElement: () => ({}) },
    fetch: async () => ({ ok: true, blob: async () => null }),
    createImageBitmap: async () => ({ height: 1, close: () => {} }),
  })
  let done = 0 // of the three textures a world has here, the first of them all of it, but soft
  const at = { first: 0, switched: 0 }
  const { residency } = painted([], {
    stale: (_i: number, _theme: string, sharpness: number) => done < (sharpness === 1 ? 3 : 1),
    paint: async () => done < 3 && ++done > 0,
  })
  void residency.ready.then(() => { at.first = done })
  residency.relayout()
  await settled()
  assert.equal(at.first, 3)
  done = 0
  void residency.switchTo('day').then(() => { at.switched = done })
  await settled()
  assert.equal(done, 3)
  assert.ok(at.switched < 3, `it waited for ${at.switched}`)
})
