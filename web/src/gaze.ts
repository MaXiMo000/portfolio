// What the view looks at while a world rests: its portal, unless a swipe, a key, a pinch or a door's
// button chose another of its openings. On a narrow screen, which shows only part of a room, the lens
// turns to it, and glances aside by itself the first few times, to show that there is more in the
// room. This also tells which opening lies under the mouse or a finger.
import type { Aim } from './camera.ts'
import type { Engine } from './engine.ts'

const TARGET = 22 // px: the least half size of an opening to a pointer, as some doors are small and fingers are not exact
const HOLD = 16 // px beyond its edge an open door stays under the pointer, as the view moves a little with it
const SWIPE = 0.3 // share of the way a swipe must go for the view to look at the next opening over once it is let go
const TURN = 14 // how fast the lens turns: the rate of its spring, 1/s
const GIVE = 0.12 // how far it gives, in NDC, to a swipe towards nothing
// A glance: after so many ms at rest, for so long and by this share of the way to what is furthest
// to the side, in the first few worlds, until someone has looked round.
const GLANCE_AFTER = 2600, GLANCE = 2400, GLANCE_BY = 0.35, GLANCES = 3

/** Follows the gaze through the worlds `engine` draws. Openings go by their exit, worlds by their index k on the path. */
export function createGaze(engine: Pick<Engine, 'doors' | 'turnTo'>, reduced: boolean) {
  const turn: Aim = { x: 0, y: 0 } // how far the lens is turned (see camera.ts viewAt)
  const pace: Aim = { x: 0, y: 0 } // and how fast it is turning, per second
  let at = 0, opening = 0 // the opening looked at, in world(at)
  let to = -1, share = 0, way = 0 // a swipe: the opening it goes towards (-1: none that way), how much of the way, and in which direction
  let turned = 0 // the k the turn belongs to
  let glances = reduced ? 0 : GLANCES, glanced = NaN // how many are left, and the k of the last one

  /** The opening looked at in world(k): its portal, unless another was chosen. */
  const looked = (k: number) => (k === at ? opening : 0)

  /** Looks at opening e of world(k). */
  function look(k: number, e: number) {
    at = k
    opening = e
    share = 0
  }

  /** Turns the lens along one axis for dt seconds, as a critically damped spring: no jerk as it sets off, no wobble as it stops. */
  function ease(axis: 'x' | 'y', goal: number, dt: number) {
    const off = turn[axis] - goal, push = (pace[axis] + TURN * off) * dt, left = Math.exp(-dt * TURN)
    turn[axis] = goal + (off + push) * left
    pace[axis] = (pace[axis] - TURN * push) * left
  }

  /** The next opening after opening e to the right (side 1) or left (-1), or -1. */
  function beside(e: number, side: number) {
    const doors = engine.doors(), from = doors[e].order
    return doors.reduce((best, { order }, j) => ((order - from) * side > 0 && (best < 0 || (order - doors[best].order) * side < 0) ? j : best), -1)
  }

  /** The opening furthest to either side of the portal, or 0 where there is only that. */
  function furthest() {
    const doors = engine.doors(), aside = (e: number) => Math.abs(doors[e].x - doors[0].x)
    return doors.reduce((far, _, e) => (aside(e) > aside(far) ? e : far), 0)
  }

  /** How far the view glances aside in world(k), at rest for so many ms, as a share of the way. */
  function glance(k: number, rested: number) {
    const t = (rested - GLANCE_AFTER) / GLANCE
    if (t <= 0 || !glances || glanced === k || looked(k) || !furthest()) return 0
    if (t < 1) return GLANCE_BY * Math.sin(Math.PI * t) ** 2
    glances--
    glanced = k
    return 0
  }

  return {
    turn,
    looked,
    look,

    /**
     * Follows a swipe in world(k) by d of the way to the next opening on that side (negative: to the
     * left). Once it is let go (done), returns the opening it went far enough towards, or else -1.
     */
    swipe(k: number, d: number, done: boolean) {
      glances = 0
      const next = beside(looked(k), Math.sign(d))
      look(k, looked(k))
      if (done) return Math.abs(d) > SWIPE ? next : -1
      to = next
      way = Math.sign(d)
      share = Math.min(Math.abs(d), 1)
      return -1
    },

    /** The opening of the world on screen at a point (NDC), the smallest if they overlap, or -1. The one held open reaches a little further, all of them `reach` times as far as a pointer needs. */
    under(x: number, y: number, held: number, reach = 1) {
      let best = -1, area = Infinity
      engine.doors().forEach((p, e) => {
        const hold = e === held ? 2 * HOLD : 0, least = 2 * TARGET * reach
        const rx = Math.max(p.rx, least / innerWidth) + hold / innerWidth, ry = Math.max(p.ry, least / innerHeight) + hold / innerHeight
        const dx = (x - p.x) / rx, dy = (y - p.y) / ry
        const inside = p.ellipse ? dx * dx + dy * dy < 1 : Math.abs(dx) < 1 && Math.abs(dy) < 1
        if (inside && rx * ry < area) [best, area] = [e, rx * ry]
      })
      return best
    },

    /**
     * Turns the lens towards what is looked at in world(k), which is world i; true while it is still
     * turning. `rested` is how long that world has been at rest, in ms (0 when it is not), and
     * `leaving` says that the view is on its way back out of it.
     */
    update(k: number, i: number, dt: number, rested: number, leaving: boolean) {
      if (k !== turned) { // each world starts straight ahead, and what was looked at in the last one is forgotten
        turn.x = turn.y = pace.x = pace.y = 0
        if (at !== k) look(k, 0)
        turned = k
      }
      const a = engine.turnTo(i, leaving ? 0 : looked(k)), aside = share || glance(k, rested)
      const next = share ? to : aside ? furthest() : -1
      let { x, y } = a
      if (next >= 0) {
        const b = engine.turnTo(i, next)
        x += (b.x - a.x) * aside
        y += (b.y - a.y) * aside
      } else x -= way * GIVE * share
      if (reduced) {
        turn.x = x
        turn.y = y
        return false
      }
      ease('x', x, dt)
      ease('y', y, dt)
      return Math.abs(x - turn.x) + Math.abs(y - turn.y) + Math.abs(pace.x) + Math.abs(pace.y) > 1e-4
    },
  }
}
