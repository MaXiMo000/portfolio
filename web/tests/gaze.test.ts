// Checks what the view looks at: swipes from opening to opening, the one under a finger, and glances aside.
import assert from 'node:assert/strict'
import test from 'node:test'
import { createGaze } from '../src/gaze.ts'

Object.assign(globalThis, { innerWidth: 400, innerHeight: 800 })

// A portal in the middle, a door on either side and a small one in front of the portal. The lens turns by as much as a door is aside.
const room = [
  { x: 0, y: 0.4, rx: 0.5, ry: 0.2, ellipse: false, order: 0 },
  { x: -1.4, y: 0.4, rx: 0.3, ry: 0.2, ellipse: false, order: -1 },
  { x: 2, y: 0.4, rx: 0.3, ry: 0.2, ellipse: true, order: 2 },
  { x: 0.3, y: 0.4, rx: 0.02, ry: 0.01, ellipse: false, order: 1 },
]
const look = (reduced = false, doors = room) => createGaze({ doors: () => doors, turnTo: (_, e) => ({ x: -doors[e].x, y: 0 }) }, reduced)
/** Lets a second go by in world(k), at rest for `rested` ms. */
const settle = (gaze: ReturnType<typeof look>, k = 0, rested = 0) => {
  for (let i = 0; i < 60; i++) gaze.update(k, 0, 1 / 60, rested, false)
  return gaze.turn.x
}

test('a swipe looks at the next opening over once it is let go far enough along', () => {
  const gaze = look()
  assert.equal(gaze.swipe(0, 0.5, false), -1)
  assert.ok(Math.abs(settle(gaze) + 0.15) < 1e-3, 'the lens goes half the way along with it')
  assert.equal(gaze.swipe(0, 0.2, true), -1)
  assert.ok(Math.abs(settle(gaze)) < 1e-3, 'a short one springs back')
  assert.equal(gaze.swipe(0, 0.5, true), 3)
  gaze.look(0, 3)
  assert.equal(gaze.swipe(0, 0.5, true), 2)
  assert.equal(gaze.swipe(0, -0.5, true), 0)
  gaze.look(0, 2)
  assert.ok(Math.abs(settle(gaze) + 2) < 0.01, 'the lens turns to what is looked at')
  assert.equal(gaze.swipe(0, 1, true), -1, 'nothing further that way')
  gaze.swipe(0, 1, false)
  assert.ok(settle(gaze) < -2.05, 'though the lens gives a little')
})

test('the lens sets off gently and does not swing past what it turns to', () => {
  const gaze = look(), steps: number[] = []
  gaze.look(0, 2)
  for (let i = 0; i < 60; i++) {
    const from = gaze.turn.x
    gaze.update(0, 0, 1 / 60, 0, false)
    steps.push(from - gaze.turn.x)
  }
  assert.ok(steps[0] < 0.4 * Math.max(...steps), 'the first frame is not the fastest')
  assert.ok(Math.min(...steps) >= 0)
})

test('a swipe that is broken off leaves the view as it was', () => {
  const gaze = look()
  gaze.swipe(0, 0.8, false)
  assert.equal(gaze.swipe(0, 0, true), -1)
  assert.ok(Math.abs(settle(gaze)) < 1e-3)
})

test('openings keep their order while the view sways', () => {
  const [portal, left, right] = room
  const gaze = look(false, [portal, { ...left, x: 0.01 }, right]) // the door on the left has swayed past the portal
  assert.equal(gaze.swipe(0, 1, true), 2)
  assert.equal(gaze.swipe(0, -1, true), 1)
})

test('every world starts straight ahead', () => {
  const gaze = look()
  gaze.look(0, 1)
  settle(gaze)
  gaze.update(1, 0, 1 / 60, 0, false)
  assert.equal(gaze.turn.x, 0)
  assert.equal(gaze.looked(1), 0)
  assert.equal(gaze.looked(0), 0, 'and what was looked at in the last one is forgotten')
})

test('the smallest opening under a finger is the one meant, and small ones reach further than they look', () => {
  const gaze = look()
  assert.equal(gaze.under(0, 0.4, -1), 0)
  assert.equal(gaze.under(0.25, 0.4, -1), 3)
  assert.equal(gaze.under(0.15, 0.4, -1), 0)
  assert.equal(gaze.under(0.15, 0.4, 3), 3, 'one held open keeps the pointer a little longer')
  assert.equal(gaze.under(0.15, 0.4, -1, 2), 3, 'a pinch is less exact')
  assert.equal(gaze.under(1.75, 0.56, -1), -1, 'the corner outside an ellipse')
  assert.equal(gaze.under(0, -0.4, -1), -1)
})

test('at rest the view glances aside, once in each of the first few worlds, until someone looks round', () => {
  const most = (gaze: ReturnType<typeof look>, k: number) => {
    let furthest = 0
    for (let ms = 0; ms < 8000; ms += 16) {
      gaze.update(k, 0, 0.016, ms, false)
      furthest = Math.max(furthest, Math.abs(gaze.turn.x))
    }
    assert.ok(Math.abs(gaze.turn.x) < 0.01, 'it ends straight ahead')
    return furthest
  }
  let doors = room.slice(0, 1)
  const gaze = createGaze({ doors: () => doors, turnTo: (_, e) => ({ x: -doors[e].x, y: 0 }) }, false)
  for (const k of [-3, -2, -1]) assert.equal(most(gaze, k), 0, 'there is nothing but the portal to look at')
  doors = room
  for (const k of [0, 1, 2]) assert.ok(most(gaze, k) > 0.4, `world ${k}: it glances at the furthest door`)
  assert.equal(most(gaze, 3), 0, 'a few times are enough')
  const swiped = look()
  swiped.swipe(0, 0.1, true)
  assert.ok(most(swiped, 0) < 0.01, 'someone who swipes knows')
  assert.equal(most(look(true), 0), 0, 'not where motion is unwelcome')
})
