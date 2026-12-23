// Which worlds are kept painted, and with which close-up crops.
import assert from 'node:assert/strict'
import test from 'node:test'
import type { Engine } from '../src/engine.ts'
import { createResidency } from '../src/residency.ts'
import { WORLDS } from '../src/worlds.ts'

/** An engine with everything painted already but the `missing` worlds, which records the crops each world is left with and the themes the first one loses. */
function painted(missing: number[] = []) {
  const crops = new Map<number, number>(), lost: string[] = []
  const engine = {
    layout: () => {},
    shaped: () => false,
    stale: (i: number) => missing.includes(i),
    release: (i: number, theme: string) => { if (!i) lost.push(theme) },
    trim: (i: number, _theme: string, _sharpness: number, e: number) => { crops.set(i, e) },
  }
  return { crops, lost, residency: createResidency(engine as unknown as Engine, WORLDS, 'night', 0, () => {}) }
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

test('the theme that shows is not let go while the view is to switch back from it', async () => {
  const { lost, residency } = painted()
  residency.relayout()
  void residency.switchTo('day')
  void residency.switchTo('night') // pressed again as day spreads
  await settled()
  lost.length = 0
  residency.settle('day')
  await settled()
  assert.deepEqual(lost, [])
  residency.settle('night')
  await settled()
  assert.deepEqual(lost, ['day'])
})
