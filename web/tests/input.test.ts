// What gestures do, where the view lands after them, and how it waits.
import assert from 'node:assert/strict'
import test from 'node:test'
import { panelIn, panelOut, REST } from '../src/camera.ts'
import { createScroll } from '../src/input.ts'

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

/** The wheel events of a trackpad that is flicked, 60 a second: the fingers push up to `px` pixels each, then they run out by themselves. */
const flick = (px: number) => Array.from({ length: 160 }, (_, i) => Math.round(px * (i < 6 ? (i + 1) / 6 : Math.exp((6 - i) / 20))))

test('one flick goes to the next world in one go, however hard it is', () => {
  for (const px of [16, 30, 60, 120]) {
    const { scroll, send, run } = page()
    let slowest = Infinity, words = 0, least = 1
    for (const deltaY of [...flick(px), ...Array(200).fill(0)]) {
      if (deltaY) send('wheel', 1000 / 60, { deltaY })
      run(1 / 60)
      if (scroll.pos > REST + 0.1 && scroll.pos < REST + 0.8) slowest = Math.min(slowest, scroll.velocity)
      const world = Math.floor(scroll.pos), f = scroll.pos - world
      if (world < 1) continue
      words = Math.max(words, panelIn(f) * (1 - panelOut(f)))
      if (words > 0.95) least = Math.min(least, panelIn(f) * (1 - panelOut(f)))
    }
    near(scroll.pos, REST + 1)
    assert.ok(slowest > 0.15, `slowed down to ${slowest} on the way`)
    assert.ok(least > 0.9, `the words were there, then faded to ${least}`)
  }
})

test('a hand that hardly moves the wheel leaves the view where it was', () => {
  const { scroll, send, run } = page()
  for (let i = 0; i < 8; i++) send('wheel', 16, { deltaY: 3 })
  run(0.2)
  assert.ok(scroll.target > REST, 'it waits for more')
  run(4)
  near(scroll.pos, REST)
})

test('a hand that keeps on goes through world after world, and lands on the one ahead', () => {
  const { scroll, send, run } = page()
  for (let i = 0; i < 180; i++) {
    send('wheel', 1000 / 60, { deltaY: 18 })
    run(1 / 60)
  }
  assert.ok(scroll.pos > REST + 2.1 && scroll.pos < REST + 2.6, `${scroll.pos}`)
  run(4)
  near(scroll.pos, REST + 3)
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

test('while it glides, a hand going the same way hurries it on and the other way takes it back', () => {
  const { scroll, send, run } = page()
  scroll.go(REST + 1)
  run(1)
  const at = scroll.pos
  send('wheel', 1000, { deltaY: 64 })
  assert.ok(scroll.target > at + 0.05 && scroll.target < REST + 0.9, `${scroll.target}`)
  run(0.2)
  assert.equal(scroll.target, REST + 1)
  const then = scroll.pos
  send('wheel', 1000, { deltaY: -64 })
  near(scroll.target, then - 0.05)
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
