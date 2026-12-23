// Where the scroll lands once the hand rests, what gestures do, and how the view waits.
import assert from 'node:assert/strict'
import test from 'node:test'
import { REST } from '../src/camera.ts'
import { createScroll, landing } from '../src/input.ts'

const near = (a: number | null, b: number) => assert.ok(a !== null && Math.abs(a - b) < 1e-9, `${a} is not ${b}`)

/** A scroll on a page of its own, through worlds two e-folds deep, which notes what its gestures look at, where they zoom in and how often they go on. */
function page(reduced = false) {
  const events = new EventTarget(), stage = Object.assign(new EventTarget(), { style: {} })
  Object.assign(globalThis, { innerWidth: 1000, innerHeight: 800, visualViewport: null, addEventListener: events.addEventListener.bind(events) })
  const looks: [number, boolean][] = [], zooms: number[] = [], count = { onward: 0 }
  const scroll = createScroll(stage as unknown as HTMLElement, reduced, {
    moved() {},
    onward() { count.onward++ },
    zoom: (x) => zooms.push(x),
    look: (d, done) => looks.push([Math.round(d * 100) / 100, done]),
    depth: (u) => 2 * u,
  })
  let at = 0
  /** Sends an event `after` ms after the last one, to the stage first, as it would bubble. */
  const send = (type: string, after: number, more: object) => {
    at += after
    for (const to of [stage, events]) {
      const e = Object.assign(new Event(type, { cancelable: true }), { ctrlKey: false, deltaX: 0, deltaY: 0, deltaMode: 0, pointerType: 'touch', pointerId: 1, ...more })
      to.dispatchEvent(Object.defineProperties(e, { timeStamp: { value: at }, target: { value: stage } }))
    }
  }
  /** Lets time go by, and returns the fastest the view went, in worlds per second. */
  const run = (seconds: number) => {
    let fastest = 0
    for (let t = 0; t < seconds; t += 1 / 60) {
      scroll.update(1 / 60)
      fastest = Math.max(fastest, Math.abs(scroll.velocity))
    }
    return fastest
  }
  return { scroll, looks, zooms, count, send, run }
}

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

test('each sideways gesture of a trackpad looks one thing along, whichever way the last one went', () => {
  const { looks, send, scroll } = page()
  for (let i = 0; i < 10; i++) send('wheel', 16, { deltaX: 30 })
  for (let i = 0; i < 10; i++) send('wheel', i ? 16 : 600, { deltaX: -30 })
  assert.deepEqual(looks, [[1, true], [-1, true]])
  assert.equal(scroll.target, REST, 'and dives nowhere')
})

test('a swipe up dives, a swipe aside looks, a pinch zooms in where it starts', () => {
  const { looks, zooms, send, run, scroll } = page()
  const finger = (type: string, id: number, clientX: number, clientY: number) => send(type, 16, { pointerId: id, clientX, clientY })
  finger('pointerdown', 1, 500, 600)
  for (let y = 600; y >= 200; y -= 20) finger('pointermove', 1, 500, y)
  finger('pointerup', 1, 500, 200)
  run(4)
  near(scroll.pos, REST + 1)
  finger('pointerdown', 1, 500, 400)
  for (let x = 500; x >= 350; x -= 25) finger('pointermove', 1, x, 400)
  finger('pointerup', 1, 350, 400)
  assert.deepEqual(looks[looks.length - 2], [0.3, false], 'by as far as the finger went')
  assert.ok(looks[looks.length - 1][0] > 0.3 && looks[looks.length - 1][1], 'and further with a flick')
  assert.equal(scroll.target, REST + 1)
  finger('pointerdown', 1, 400, 400)
  finger('pointerdown', 2, 500, 400)
  for (let x = 500; x <= 800; x += 50) finger('pointermove', 2, x, 400)
  assert.equal(zooms.length, 1)
  assert.ok(scroll.target > REST + 1.5)
})

test('a click glides to the next world at an even pace, slower than a hand would', () => {
  const { scroll, run } = page()
  scroll.go(REST + 1)
  const fastest = run(1)
  assert.ok(fastest < 0.55 && scroll.pos > REST + 0.3 && scroll.pos < REST + 0.5, `at ${scroll.pos} after a second, by ${fastest}`)
  run(1.8)
  assert.ok(Math.abs(scroll.pos - REST - 1) < 0.02, `${scroll.pos}`)
  run(2)
  near(scroll.pos, REST + 1)
})

test('while it glides, a hand going the same way adds to it and the other way takes over', () => {
  const { scroll, send, run } = page()
  scroll.go(REST + 1)
  run(1)
  send('wheel', 1000, { deltaY: 64 })
  near(scroll.target, REST + 1.05)
  const at = scroll.pos
  send('wheel', 1000, { deltaY: -64 })
  near(scroll.target, at - 0.05)
  run(6)
  near(scroll.pos, REST)
})

test('a gesture tells once that it goes on, before it does, and one going back does not', () => {
  const { count, send } = page()
  for (let i = 0; i < 5; i++) send('wheel', 16, { deltaY: 30 })
  assert.equal(count.onward, 1)
  for (let i = 0; i < 5; i++) send('wheel', i ? 16 : 600, { deltaY: -30 })
  assert.equal(count.onward, 1)
  for (let i = 0; i < 5; i++) send('wheel', i ? 16 : 600, { deltaY: 30 })
  assert.equal(count.onward, 2)
  send('keydown', 600, { key: 'ArrowDown' })
  assert.equal(count.onward, 3)
})

test('a key held down goes on for no more than a couple of worlds once it is let go', () => {
  const { scroll, send } = page()
  for (let i = 0; i < 60; i++) {
    send('keydown', 33, { key: 'ArrowDown' })
    scroll.update(1 / 30)
  }
  assert.ok(scroll.pos > REST + 1 && scroll.target - scroll.pos < 2.5, `${scroll.pos} to ${scroll.target}`)
})

test('the view waits short of its target for as long as it is held back', () => {
  const { scroll, run } = page()
  scroll.most = 0.85
  scroll.go(REST + 1)
  run(5)
  assert.ok(Math.abs(scroll.pos - 0.85) < 1e-4 && scroll.pos < 1, `${scroll.pos}`)
  scroll.most = Infinity
  run(5)
  near(scroll.pos, REST + 1)
  const still = page(true).scroll // where the view jumps, it stays where it is meanwhile
  still.most = 0.85
  still.go(REST + 1)
  still.update(1 / 60)
  assert.equal(still.pos, REST)
  still.most = Infinity
  still.update(1 / 60)
  assert.equal(still.pos, REST + 1)
})
