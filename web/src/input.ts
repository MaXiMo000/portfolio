// Scroll position, in worlds: whole numbers are world starts. Wheel, swipe and pinch scrub a target
// that a critically damped spring follows, so the zoom glides with the hand. As soon as the hand lets
// go, the view goes on by itself, without a stop, to rest on a world, panel fully shown: the next one,
// or the last if it barely left it. Clicks, keys and the gauge glide from rest to rest, at an even
// pace. With reduced motion, input steps a whole world at a time and the view jumps. Going sideways
// looks round the world.
import { REST } from './camera.ts'

const RATE = 5.2 // spring rate, 1/s
const CARRY = 0.1 // how far a gesture goes (in worlds) to land on the next world rather than back
const THROWN = 0.15 // and it counts as going on for so many seconds more at the speed the hand let go at
const THROW = 0.6 // the view goes on at this share of that speed, if that is faster than it glides by itself
const NEAR = 0.15 // how near a world the view may still be on its way to for a new gesture to set out from that one
const LEAD = 1.4 // furthest the target may run ahead of the view, in worlds
// A trackpad's wheel events go on after the fingers have left it, slower and slower: that is not the
// hand any more. It is once they come faster again, or do not slow down as those would.
const SMOOTH = 0.08 // seconds over which the speed of wheel events is averaged
const SPENT = 0.8 // the hand has let go once they are slower than this share of their fastest
const PUSH = 1.3 // and is back once they are so many times as fast as they would be by then
const FADES = 1 // seconds in which they would slow down at the least, to a third
const FAINT = 0.05 // worlds a second below which they count as nothing
const QUIET = 0.05 // seconds without wheel events after which the hand has let go
const BACK = 0.4 // and before the view goes back where it came from, as a slow wheel may yet turn on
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

/** Follows wheel events, and tells those the hand sends from those that only run out after it. */
function createHand() {
  let top = 0, low = 0, way = 0 // the fastest of them, the slowest since the hand let go, and which way they turn
  const hand = {
    /** Whether the hand is on the wheel. */
    on: false,
    /** How fast they turn, in worlds a second. */
    speed: 0,
    /** An event turns by d worlds, so many seconds after the last one. */
    turn(d: number, after: number) {
      if (d * way < 0) hand.rest()
      way = Math.sign(d)
      hand.speed = hand.speed * Math.exp(-after / SMOOTH) + Math.abs(d) / SMOOTH
      low *= Math.exp(-after / FADES)
      hand.on = hand.speed > (hand.on ? SPENT * top : Math.max(PUSH * low, FAINT))
      top = hand.on ? Math.max(top, hand.speed) : 0
      low = hand.on ? hand.speed : Math.min(low, hand.speed)
    },
    /** The next event starts a new gesture. */
    rest() {
      hand.on = false
      hand.speed = top = low = 0
    },
  }
  return hand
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
  let vel = 0, quiet = 0, heading = 1 // quiet: seconds since the last input; heading: which way it went
  let held = false // whether the hand moves the view
  let fresh = true, from = REST, due = 0 // whether a gesture is still to set out, the resting point it does so from, and how many worlds on from there the view was going already
  let aim = REST, pace = Infinity // what the spring follows: the target, or on the way there at so many worlds per second
  let gone = 0, stepped = false, aimed = false // this gesture: how far it went, and whether it has stepped (a world, or aside) or told where it goes on
  const fingers = new Map<number, { x: number; y: number }>() // on the screen, by pointer: one swipes, two pinch
  let ours = false, axis = '', movedAt = 0, speed = 0 // ours: a finger came down on the stage, so a pinch is not the page's
  let wheelAt = -1e9, aside = 0
  const hand = createHand()

  const s: Scroll = {
    pos: REST,
    target: REST,
    velocity: 0,
    least: -Infinity,
    most: Infinity,
    update(dt) {
      quiet += dt
      if (held && !fingers.size && quiet > (lands(hand.speed) ? QUIET : BACK)) release(hand.speed)
      const to = Math.min(Math.max(s.target, s.least), s.most)
      if (reduced) { // it jumps all the way or, for now, stays
        const moved = s.pos !== s.target
        if (to === s.target) s.pos = to
        return moved || held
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
        return held
      }
      return true
    },
    go(target) {
      glide(target, 0)
      fresh = true
      hands.moved()
    },
    jump(to) {
      s.pos = s.target = aim = to
      s.velocity = vel = 0
      pace = Infinity
      held = false
      fresh = true
    },
  }

  /** Sets off by itself for a resting point at an even pace: slower for a deeper dive, quicker for one more than a world away or when `thrown` at so many worlds a second. */
  function glide(to: number, thrown: number) {
    held = false
    const far = Math.abs(to - s.pos), deep = Math.abs(hands.depth(to) - hands.depth(s.pos))
    s.target = to
    pace = Math.max(Math.max(far, 1) / (GLIDE + (DEEPER * deep) / Math.max(far, 1e-6)), THROW * thrown)
  }

  /** The hand moves the view on by d worlds: from where that is, or from as far as it has got on its way the same way. */
  function nudge(d: number) {
    if (!d) return
    if (fresh || d * heading < 0) {
      const gliding = !held && d * (s.target - s.pos) > 0
      heading = Math.sign(d)
      if (d * (aim - s.pos) < 0) aim = s.pos
      from = REST + heading * Math.floor(heading * (aim - REST) + NEAR)
      due = gliding ? heading * (s.target - from) : 0
      fresh = false
    }
    held = true
    s.target = aim = Math.min(Math.max(aim + d, s.pos - LEAD), s.pos + LEAD)
    pace = Infinity
    quiet = 0
    hands.moved()
  }

  /** How many worlds on from where the hand set out the view rests if let go at `speed` worlds a second: on the next one if it went anywhere, or on the one ahead. */
  function lands(speed: number) {
    const gone = heading * (s.target - from) + speed * THROWN, seen = heading * (s.pos + vel * THROWN - from)
    return Math.max(due, gone > CARRY ? 1 : 0, Math.ceil(seen - CARRY))
  }

  /** The hand lets go: the view goes on to rest on a world. */
  function release(speed: number) {
    glide(from + heading * lands(speed), speed)
  }

  function step(d: number) {
    const x = s.target - REST
    if (d * (s.target - s.pos) > LEAD) return // a key held down
    s.go(REST + (d > 0 ? Math.floor(x + 1e-6) + 1 : Math.ceil(x - 1e-6) - 1))
  }

  function begin() {
    gone = aside = 0
    stepped = aimed = false
    fresh = true
    hand.rest()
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
      const after = (e.timeStamp - wheelAt) / 1000, d = turned(e, e.deltaY) / (innerHeight * WHEEL)
      hand.turn(d, after)
      if (hand.on) move(d)
      else if (held) release(hand.speed)
      return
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
  const lift = (e: PointerEvent) => {
    if (!fingers.has(e.pointerId)) return
    fingers.clear() // lifting one finger ends a pinch: the other moves nothing any more
    const flung = e.timeStamp - movedAt < 80 ? speed : 0 // unless the finger rested before lifting
    if (axis === 'x') hands.look(gone + flung * 0.25, true)
    else if (axis === 'y' && held) release(Math.max(0, flung * heading))
    axis = ''
    hands.moved()
  }
  addEventListener('pointerup', lift)
  addEventListener('pointercancel', lift)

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
