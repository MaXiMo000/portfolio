// Scroll position, in worlds: whole numbers are world starts. Wheel, swipe and pinch scrub a target
// that a critically damped spring follows, so the zoom glides with the hand. Once the hand rests it
// lands on a world, panel fully shown: soon on a nearby resting point, a little later from mid-dive,
// onwards or back by which way it was going. Clicks, keys and the gauge glide from rest to rest, at an
// even pace. With reduced motion, input steps a whole world at a time and the view jumps. Going
// sideways looks round the world.
import { REST } from './camera.ts'

const RATE = 5.2 // spring rate, 1/s
const SETTLE = 0.45 // seconds without input before easing onto a nearby resting point
const SNAP = 0.16 // how near a resting point (in worlds) counts as nearby
const LAND = 1.2 // seconds without input before landing on a world from mid-dive
const CARRY = 0.3 // how far into a dive (in worlds) going on lands on the next world rather than back
const LEAD = 1.4 // furthest the target may run ahead of the view, in worlds
const GLIDE = 1.3 // seconds the view takes to go a world by itself: where a click or a key sends it, or to land
const DEEPER = 0.35 // seconds more for each e-fold it zooms on the way
const WHEEL = 1.6 // wheel travel per world, in screen heights
const SWIPE = 1.1 // swipe travel per world, in screen heights
const PINCH = 0.5 // worlds a pinch goes for each e-fold it spreads the fingers
const PAUSE = 250 // ms without wheel events that end a gesture
const STEP = 0.035 // with reduced motion, how far a gesture goes, in worlds, to step a whole one
const SLOP = 8 // pixels a finger moves before it counts as a swipe, up and down or sideways
const ASIDE = 0.5 // sideways travel that looks at the next thing over, in screen widths

interface Scroll {
  pos: number
  target: number
  /** How fast pos is moving, in worlds per second. */
  velocity: number
  /** As far as pos may go for now, either way: it waits there while the target lies beyond. */
  least: number
  most: number
  /** Advances the spring by dt seconds; false once everything has come to rest. */
  update(dt: number): boolean
  /** Moves to a resting point (a world's REST plus any whole number of worlds). */
  go(target: number): void
  /** Puts the view at a position at once, at rest (for a warp, while the lens is shut). */
  jump(to: number): void
}

/**
 * Where a view resting at scroll position x lands, going `heading` (±1): on a nearby resting point,
 * or, once `late`, from mid-dive onto the world ahead or back by how far in it is. Null: not yet.
 */
export function landing(x: number, heading: number, late: boolean): number | null {
  const k = Math.floor(x - REST), f = x - REST - k
  if (f < SNAP) return REST + k
  if (f > 1 - SNAP) return REST + k + 1
  if (!late) return null
  return REST + k + Number(heading > 0 ? f > CARRY : f > 1 - CARRY)
}

/** Input inside a dialog (the index) or a popover (the contact card) belongs to it, not to the dive. */
const inDialog = (e: Event) => (e.target as Element | null)?.closest?.('dialog, [popover]') != null

/** What else the page does with input. */
interface Hands {
  /** There was some. */
  moved(): void
  /** A gesture or key starts to go on, further in. */
  onward(): void
  /** A pinch starts to zoom in, around this point of the page. */
  zoom(x: number, y: number): void
  /** A gesture or key goes sideways: d is how far to the next thing on the right (1) or left (-1); done once it is let go. */
  look(d: number, done: boolean): void
  /** How deep scroll position u lies, in e-folds zoomed. */
  depth(u: number): number
}

/**
 * Follows the wheel, touch and keys. Pinching zooms the worlds over the `stage`, and the page anywhere
 * else, so the words can still be enlarged.
 */
export function createScroll(stage: HTMLElement, reduced: boolean, hands: Hands): Scroll {
  let vel = 0, quiet = 0, settled = true, heading = 1 // heading: which way the last input went
  let aim = REST, pace = Infinity // what the spring follows: the target, or on the way there at so many worlds per second
  let gone = 0, stepped = false, aimed = false // this gesture: how far it went, and whether it has stepped (a world, or aside) or told where it goes on
  const fingers = new Map<number, { x: number; y: number }>() // on the screen, by pointer: one swipes, two pinch
  let ours = false, axis = '', movedAt = 0, speed = 0 // ours: a finger came down on the stage, so a pinch is not the page's
  let wheelAt = -1e9, aside = 0

  const s: Scroll = {
    pos: REST,
    target: REST,
    velocity: 0,
    least: -Infinity,
    most: Infinity,
    update(dt) {
      quiet += dt
      if (!settled && !fingers.size && quiet > SETTLE) {
        const to = landing(s.target, heading, quiet > LAND)
        if (to !== null) {
          settled = true
          glide(to)
        }
      }
      const to = Math.min(Math.max(s.target, s.least), s.most)
      if (reduced) { // it jumps all the way or, for now, stays
        const moved = s.pos !== s.target
        if (to === s.target) s.pos = to
        return moved || !settled
      }
      for (let left = dt; left > 0; left -= 1 / 120) {
        const h = Math.min(left, 1 / 120)
        aim = Math.min(Math.max(to, aim - pace * h), aim + pace * h)
        vel += (RATE * RATE * (aim - s.pos) - 2 * RATE * vel) * h
        s.pos += vel * h
      }
      if (aim === s.target) pace = Infinity
      s.velocity = vel
      if (Math.abs(s.target - s.pos) < 1e-5 && Math.abs(vel) < 1e-4) {
        s.pos = s.target
        s.velocity = vel = 0
        return !settled
      }
      return true
    },
    go(target) {
      glide(target)
      quiet = 0
      settled = true
      hands.moved()
    },
    jump(to) {
      s.pos = s.target = aim = to
      s.velocity = vel = 0
      pace = Infinity
      settled = true
    },
  }

  /** Sets off for a resting point at an even pace: slower for a deeper dive, quicker for one more than a world away. */
  function glide(to: number) {
    const far = Math.abs(to - s.pos), deep = Math.abs(hands.depth(to) - hands.depth(s.pos))
    s.target = to
    pace = Math.max(far, 1) / (GLIDE + (DEEPER * deep) / Math.max(far, 1e-6))
  }

  function nudge(d: number) {
    if (!d) return
    heading = Math.sign(d)
    if (pace < Infinity) { // it is gliding: the hand adds to that, or, going the other way, takes over
      if (d * (s.target - s.pos) > 0) aim += d
      else {
        s.target = aim = s.pos
        pace = Infinity
      }
    }
    s.target = Math.min(Math.max(s.target + d, s.pos - LEAD), s.pos + LEAD)
    quiet = 0
    settled = false
    hands.moved()
  }

  function step(d: number) {
    const x = s.target - REST
    if (d * (s.target - s.pos) > LEAD) return // a key held down
    s.go(REST + (d > 0 ? Math.floor(x + 1e-6) + 1 : Math.ceil(x - 1e-6) - 1))
  }

  function begin() {
    gone = aside = 0
    stepped = aimed = false
  }

  /** A gesture moves on by d worlds; with reduced motion it steps a whole world, once. */
  function move(d: number) {
    if (d > 0 && !aimed) {
      aimed = true
      hands.onward()
    }
    if (!reduced) return nudge(d)
    gone += d
    if (stepped || Math.abs(gone) < STEP) return
    stepped = true
    step(gone)
  }

  /** A pinch around (x, y) spreads by a factor of e^grow. */
  function pinch(grow: number, x: number, y: number) {
    if (grow > 0 && !aimed) {
      aimed = true
      hands.zoom(x, y)
    }
    move(grow * PINCH)
  }

  /** While the page itself is enlarged, pinches are left to the browser, so it can always be made small again. */
  const enlarged = () => (visualViewport?.scale ?? 1) > 1.01

  /** How far a wheel event turns, in pixels. A pause is all that ends a wheel's gesture. */
  function turned(e: WheelEvent, delta: number) {
    if (e.timeStamp - wheelAt > PAUSE) begin()
    wheelAt = e.timeStamp
    const px = e.deltaMode === 1 ? delta * 16 : e.deltaMode === 2 ? delta * innerHeight : delta
    return Math.max(-innerHeight, Math.min(innerHeight, px))
  }
  addEventListener('wheel', (e) => {
    if (e.ctrlKey || inDialog(e)) return
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) {
      aside = 0
      return move(turned(e, e.deltaY) / (innerHeight * WHEEL))
    }
    const d = turned(e, e.deltaX) / (innerWidth * ASIDE) // sideways, each gesture looks one thing along
    aside += d
    if (stepped || Math.abs(aside) < 0.1) return
    stepped = true
    hands.look(Math.sign(aside), true)
  }, { passive: true })
  stage.addEventListener('wheel', (e) => { // a trackpad's pinch comes as a wheel with ctrl held, 100 pixels to an e-fold
    if (!e.ctrlKey || enlarged()) return
    e.preventDefault()
    pinch(Math.max(-0.5, Math.min(0.5, -turned(e, e.deltaY) / 100)), e.clientX, e.clientY)
  }, { passive: false })

  let scale = 1
  for (const type of ['gesturestart', 'gesturechange']) { // Safari's events for a trackpad's pinch; from a touch screen, they repeat the fingers
    stage.addEventListener(type, (event) => {
      if (enlarged()) return
      const e = event as MouseEvent & { scale: number }
      e.preventDefault()
      if (fingers.size) return
      if (type === 'gesturestart') begin()
      else pinch(Math.log(e.scale / scale), e.clientX, e.clientY)
      scale = e.scale
    })
  }

  const claim = () => { stage.style.touchAction = enlarged() ? '' : 'none' }
  claim()
  visualViewport?.addEventListener('resize', claim)

  /** Two fingers' middle, and how far apart they are. */
  function between() {
    const [a, b] = fingers.values()
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, spread: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) }
  }
  addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || fingers.size === 2 || inDialog(e)) return
    ours = e.target === stage || (ours && fingers.size > 0)
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    movedAt = e.timeStamp
    speed = 0
    if (axis === 'x') hands.look(0, true) // a second finger: the swipe is a pinch after all
    axis = ''
    begin()
  })
  addEventListener('pointermove', (e) => {
    const f = fingers.get(e.pointerId)
    if (!f) return
    const was = fingers.size === 2 ? between().spread : 0, dx = f.x - e.clientX, dy = f.y - e.clientY
    if (!was && !axis) {
      if (Math.hypot(dx, dy) < SLOP) return
      axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
    }
    f.x = e.clientX
    f.y = e.clientY
    if (was) {
      const { x, y, spread } = between()
      if (ours && !enlarged()) pinch(Math.log(spread / was), x, y)
      return
    }
    const d = axis === 'x' ? dx / (innerWidth * ASIDE) : dy / (innerHeight * SWIPE)
    speed = 0.7 * (d / (Math.max(e.timeStamp - movedAt, 1) / 1000)) + 0.3 * speed
    movedAt = e.timeStamp
    if (axis === 'y') return move(d)
    gone += d
    hands.look(gone, false)
  })
  const release = (e: PointerEvent) => {
    if (!fingers.has(e.pointerId)) return
    fingers.clear() // lifting one finger ends a pinch: the other moves nothing any more
    const fling = e.timeStamp - movedAt < 80 ? speed * 0.25 : 0 // unless the finger rested before lifting
    if (axis === 'x') hands.look(gone + fling, true)
    else if (axis === 'y' && !reduced) nudge(fling)
    axis = ''
    quiet = 0
    hands.moved()
  }
  addEventListener('pointerup', release)
  addEventListener('pointercancel', release)

  addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || inDialog(e)) return
    const onControl = (e.target as Element | null)?.closest?.('a, button')
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') hands.look(e.key === 'ArrowLeft' ? -1 : 1, true)
    else if (e.key === 'ArrowDown' || e.key === 'PageDown' || (e.key === ' ' && !e.shiftKey && !onControl)) {
      hands.onward()
      step(1)
    }
    else if (e.key === 'ArrowUp' || e.key === 'PageUp' || (e.key === ' ' && e.shiftKey && !onControl)) step(-1)
    else return
    e.preventDefault()
  })

  return s
}
