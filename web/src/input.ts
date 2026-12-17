// Scroll position, in worlds: whole numbers are world starts. Wheel and touch scrub a target that a
// critically damped spring follows, so the zoom glides with the hand and stops where it stops; near
// a world's resting point it eases onto it, panel fully shown. Keys and the gauge move from rest to
// rest. With reduced motion, input steps a whole world at a time and the view jumps.
import { REST } from './camera.ts'

const RATE = 5.2 // spring rate, 1/s
const SETTLE = 0.45 // seconds without input before easing onto a nearby resting point
const SNAP = 0.16 // how near a resting point (in worlds) the view must stop to ease onto it
const LEAD = 1.4 // furthest the target may run ahead of the view, in worlds
const WHEEL = 1.6 // wheel travel per world, in screen heights
const SWIPE = 1.1 // swipe travel per world, in screen heights

interface Scroll {
  pos: number
  target: number
  /** How fast pos is moving, in worlds per second. */
  velocity: number
  /** Advances the spring by dt seconds; false once everything has come to rest. */
  update(dt: number): boolean
  /** Moves to a resting point (a world's REST plus any whole number of worlds). */
  go(target: number): void
}

/** Input inside a dialog (the index) belongs to it, not to the dive. */
const inDialog = (e: Event) => (e.target as Element | null)?.closest?.('dialog') != null

export function createScroll(reduced: boolean, onInput: () => void): Scroll {
  let vel = 0, quiet = 0, settled = true
  let dragging = false, pointer = -1, lastY = 0, lastT = 0, swipeVel = 0, swiped = 0
  let wheelAt = -1e9, wheelSum = 0, wheelDone = false

  const s: Scroll = {
    pos: REST,
    target: REST,
    velocity: 0,
    update(dt) {
      quiet += dt
      if (!settled && !dragging && quiet > SETTLE) {
        settled = true
        const x = s.target - REST, k = Math.round(x)
        if (Math.abs(x - k) < SNAP) s.target = REST + k
      }
      if (reduced) {
        const moved = s.pos !== s.target
        s.pos = s.target
        return moved || !settled
      }
      for (let left = dt; left > 0; left -= 1 / 120) {
        const h = Math.min(left, 1 / 120)
        vel += (RATE * RATE * (s.target - s.pos) - 2 * RATE * vel) * h
        s.pos += vel * h
      }
      s.velocity = vel
      if (Math.abs(s.target - s.pos) < 1e-5 && Math.abs(vel) < 1e-4) {
        s.pos = s.target
        s.velocity = vel = 0
        return !settled
      }
      return true
    },
    go(target) {
      s.target = target
      quiet = 0
      settled = true
      onInput()
    },
  }

  function nudge(d: number) {
    if (!d) return
    s.target = Math.min(Math.max(s.target + d, s.pos - LEAD), s.pos + LEAD)
    quiet = 0
    settled = false
    onInput()
  }

  function step(d: number) {
    const x = s.target - REST
    s.go(REST + (d > 0 ? Math.floor(x + 1e-6) + 1 : Math.ceil(x - 1e-6) - 1))
  }

  addEventListener('wheel', (e) => {
    if (e.ctrlKey || inDialog(e)) return // pinch-zoom on a trackpad belongs to the browser
    const px = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * innerHeight : e.deltaY
    if (!reduced) return nudge(Math.max(-innerHeight, Math.min(innerHeight, px)) / (innerHeight * WHEEL))
    if (e.timeStamp - wheelAt > 250) { wheelSum = 0; wheelDone = false } // a new gesture
    wheelAt = e.timeStamp
    wheelSum += px
    if (!wheelDone && Math.abs(wheelSum) > 40) { wheelDone = true; step(Math.sign(wheelSum)) }
  }, { passive: true })

  addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || dragging || inDialog(e)) return
    dragging = true
    pointer = e.pointerId
    lastY = e.clientY
    lastT = e.timeStamp
    swipeVel = 0
    swiped = 0
  })
  addEventListener('pointermove', (e) => {
    if (!dragging || e.pointerId !== pointer) return
    const d = (lastY - e.clientY) / (innerHeight * SWIPE), dt = Math.max(e.timeStamp - lastT, 1) / 1000
    lastY = e.clientY
    lastT = e.timeStamp
    swiped += d
    swipeVel = 0.7 * (d / dt) + 0.3 * swipeVel
    if (!reduced) nudge(d)
  })
  const release = (e: PointerEvent) => {
    if (!dragging || e.pointerId !== pointer) return
    dragging = false
    if (reduced) {
      if (Math.abs(swiped) > 0.04) step(Math.sign(swiped))
      return
    }
    if (e.timeStamp - lastT < 80) nudge(swipeVel * 0.25) // fling, unless the finger rested before lifting
    quiet = 0
    onInput()
  }
  addEventListener('pointerup', release)
  addEventListener('pointercancel', release)

  addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || inDialog(e)) return
    const onControl = (e.target as Element | null)?.closest?.('a, button')
    if (e.key === 'ArrowDown' || e.key === 'PageDown' || (e.key === ' ' && !e.shiftKey && !onControl)) step(1)
    else if (e.key === 'ArrowUp' || e.key === 'PageUp' || (e.key === ' ' && e.shiftKey && !onControl)) step(-1)
    else return
    e.preventDefault()
  })

  return s
}
