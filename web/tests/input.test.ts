// Where the scroll lands once the hand rests.
import assert from 'node:assert/strict'
import test from 'node:test'
import { REST } from '../src/camera.ts'
import { landing } from '../src/input.ts'

const near = (a: number | null, b: number) => assert.ok(a !== null && Math.abs(a - b) < 1e-9, `${a} is not ${b}`)

test('a view near a resting point eases onto it straight away', () => {
  near(landing(REST + 2.05, 1, false), REST + 2)
  near(landing(REST + 2.95, -1, false), REST + 3)
})

test('mid-dive it waits, then lands onwards or back by which way it was going', () => {
  assert.equal(landing(REST + 2.5, 1, false), null)
  near(landing(REST + 2.4, 1, true), REST + 3) // well into the dive going on: the next world
  near(landing(REST + 2.2, 1, true), REST + 2) // barely in: back
  near(landing(REST + 2.6, -1, true), REST + 2) // going back past the carry: the world it came from
  near(landing(REST + 2.8, -1, true), REST + 3) // barely back: onwards again
})

test('it lands the same below the first world', () => {
  near(landing(REST - 0.6, 1, true), REST)
  near(landing(REST - 0.6, -1, true), REST - 1)
})
