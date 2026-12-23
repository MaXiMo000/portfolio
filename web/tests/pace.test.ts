// How the drawing adapts to a screen that cannot keep up.
import assert from 'node:assert/strict'
import test from 'node:test'
import { createPace } from '../src/pace.ts'

type Pace = ReturnType<typeof createPace>
/** Lets n frames pass that take `dt` seconds each (or by index); returns the share the last is drawn with. */
const pass = (pace: Pace, n: number, dt: number | ((i: number) => number), moves = false, counts = true) => {
  let share = 1
  for (let i = 0; i < n; i++) share = pace.frame(typeof dt === 'number' ? dt : dt(i), moves, counts)
  return share
}

test('a screen that keeps up is drawn in full', () => {
  for (const hz of [60, 120]) {
    const pace = createPace()
    pass(pace, 60, 1 / hz, false, false)
    assert.equal(pass(pace, 600, 1 / 60, true), 1, `${hz} Hz`)
    assert.equal(pass(pace, 600, 1 / 60), 1)
    assert.equal(pace.light, false)
  }
})

test('a few late frames change nothing', () => {
  const pace = createPace()
  pass(pace, 60, 1 / 60, false, false)
  assert.equal(pass(pace, 600, (i) => (i % 5 ? 1 / 60 : 0.1), true), 1)
})

test('dives that are too much for it are drawn with fewer pixels, and the view sharpens again at rest', () => {
  const pace = createPace()
  pass(pace, 60, 1 / 60)
  assert.equal(pass(pace, 30, 1 / 30, true), 0.8)
  assert.equal(pass(pace, 60, 1 / 60, true), 0.8, 'no fewer than it takes')
  assert.equal(pass(pace, 60, 1 / 60), 1)
  assert.equal(pass(pace, 60, 1 / 60, true), 0.8, 'the next dive starts out with as few')
  assert.equal(pace.light, false)
})

test('one that cannot keep up at rest has fewer pixels all along, then a plainer drawing', () => {
  const pace = createPace()
  pass(pace, 60, 1 / 60, false, false)
  assert.equal(pass(pace, 200, 1 / 20), 0.64)
  assert.equal(pace.light, false)
  assert.equal(pass(pace, 10, 1 / 20, true), 0.64)
  pass(pace, 90, 1 / 20)
  assert.equal(pace.light, true)
})

test('a screen that shows only 30 frames a second is not slow', () => {
  const pace = createPace()
  pass(pace, 30, 1 / 30, false, false)
  assert.equal(pass(pace, 600, 1 / 30, true), 1)
  assert.equal(pass(pace, 600, 1 / 30), 1)
})

test('after a slow spell it is drawn in full again, a step at a time', () => {
  const pace = createPace()
  pass(pace, 60, 1 / 60)
  assert.equal(pass(pace, 400, 1 / 20), 0.64)
  assert.equal(pace.light, true)
  pass(pace, 800, 1 / 60)
  assert.equal(pace.light, false)
  assert.equal(pass(pace, 2000, 1 / 60), 1)
  assert.equal(pass(pace, 60, 1 / 60, true), 1)
})

test('what was too much is tried ever less often', () => {
  const pace = createPace()
  pass(pace, 60, 1 / 60, false, false)
  let tries = 0, light = false
  for (let i = 0; i < 60_000; i++) { // a quarter of an hour on a screen that only keeps up when drawn plainly
    pace.frame(pace.light ? 1 / 60 : 1 / 20, false, true)
    if (light && !pace.light) tries++
    light = pace.light
  }
  assert.ok(tries > 1 && tries < 8, `${tries} tries`)
})

test('a screen that comes to show only 30 frames a second, to save power, is not slow for long', () => {
  const pace = createPace()
  pass(pace, 600, 1 / 60)
  assert.equal(pass(pace, 3600, 1 / 30), 1)
  assert.equal(pace.light, false)
})
