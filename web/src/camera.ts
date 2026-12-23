// Geometry and choreography of the endless zoom. Each world lives in its own space: its start
// camera sits at the origin looking down -Z, and its plates hang at depth z in front of it. The
// world an opening (its portal or a door) leads to is its own space scaled down about the point
// where that opening first fills the screen, so both views match there and the engine can switch
// worlds without a seam.
import type { Portal, World } from './worlds.ts'

export const TAN = Math.tan((20 * Math.PI) / 180) // half of the plate camera's 40° vertical field of view
/** The view's half field of view (as a tangent) on a screen: tall screens see up to a fifth wider. */
export const viewTan = (aspect: number) => TAN * (1 + 0.2 * Math.min(Math.max((0.75 - aspect) / 0.3, 0), 1))
/** A plate's size in view heights at its own depth: across, then down. */
export type Span = readonly [number, number]
export const plateWidth = (z: number, span: Span) => 2 * z * TAN * span[0]
export const plateHeight = (z: number, span: Span) => 2 * z * TAN * span[1]
/** Largest pointer look, in view heights. */
export const LOOK = 0.03

export interface Vec { x: number; y: number; z: number }
/** Placement of a world inside the root world: its origin and scale. */
export interface Frame extends Vec { s: number }
/** A rectangle on a plate in uv (0..1 across, 0..1 down): top-left corner and size. */
export interface Rect { x: number; y: number; w: number; h: number }
/** A point on screen in normalised device coordinates (-1..1, y up). */
export interface Aim { x: number; y: number }
export const AHEAD: Aim = { x: 0, y: 0 }

/** A camera: where it is, and how far its lens is shifted (the view's centre, in NDC). */
export interface View extends Vec { u: number; v: number }

/**
 * A world's portal and dive, measured for one screen. Each start view is the plate camera's own
 * view with its lens shifted so the portal sits clear of the panel; during the dive the lens shift
 * turns into the next world's, so the handoff matches exactly.
 */
export interface Geom {
  x: number; y: number // portal centre
  a: number; b: number // portal half-width and half-height
  zp: number // portal depth
  vt: number // the view's half field of view (viewTan)
  ellipse: boolean
  inset: number // how far rounded corners eat into a rectangular opening
  su: number; sv: number // lens shift at the start view
  eu: number; ev: number // lens shift at the handoff: the next world's start shift
  dh: number // camera distance from the portal plane at the handoff
  near: number // depth of the nearest plate
  zoom: number // log-scale travelled from the start view to the handoff
  turn: Aim // lens shift that brings a door to where the portal rests: none on a wide screen, where every opening shows
}

const AIM_REACH = 0.75 // furthest a lens shift may move a portal from where it naturally sits, in NDC
const within = (x: number, reach: number) => Math.min(Math.max(x, -reach), reach)

/**
 * Every world's geometry for a screen, one per exit (its portal first, then its doors). A world has
 * one start view, framed by `aims` so that its portal sits there, clear of the panel; diving through
 * any exit, the lens shift turns into the start shift of the world it leads to.
 */
export function geometries(worlds: World[], aspect: number, aims?: Aim[]): Geom[][] {
  const vt = viewTan(aspect), narrow = 1 - smooth(0.8, 1.5, aspect)
  const starts = worlds.map((w, i) => {
    const p = w.portal, span = w.layers[p.layer].span
    const x = (p.cx - 0.5) * plateWidth(p.z, span), y = (0.5 - p.cy) * plateHeight(p.z, span)
    const aim = aims?.[i]
    // a shifted start view must stay on every plate, so the narrowest plate limits the shift
    const reachU = Math.max(0, Math.min(...w.layers.map((l) => (TAN * l.span[0]) / (vt * aspect) - 1 - 2 * LOOK)))
    const reachV = Math.max(0, Math.min(...w.layers.map((l) => (TAN * l.span[1]) / vt - 1 - 2 * LOOK)))
    return {
      su: aim ? within(aim.x - x / (p.z * vt * aspect), Math.min(AIM_REACH, reachU)) : 0,
      sv: aim ? within(aim.y - y / (p.z * vt), Math.min(AIM_REACH, reachV)) : 0,
      reachU, reachV,
      near: Math.min(...w.layers.map((l) => l.z)),
    }
  })
  const geoms = worlds.map((w, i) => w.exits.map(({ portal: p, to }): Geom => {
    const span = w.layers[p.layer].span, pw = plateWidth(p.z, span), ph = plateHeight(p.z, span)
    const g: Geom = {
      x: (p.cx - 0.5) * pw, y: (0.5 - p.cy) * ph, a: p.hw * pw, b: p.hh * ph, zp: p.z, vt,
      ellipse: p.shape === 'ellipse',
      inset: 0.3 * p.r * pw, // keeps the view's corners inside the rounded corners
      su: starts[i].su, sv: starts[i].sv, eu: starts[to].su, ev: starts[to].sv, dh: 0, zoom: 0, near: starts[i].near,
      turn: AHEAD,
    }
    const fu = 1 + Math.abs(g.eu), fv = 1 + Math.abs(g.ev) // the shifted view reaches this far either side
    const fit = g.ellipse
      ? 1 / (vt * Math.hypot((fu * aspect) / g.a, fv / g.b))
      : Math.min((g.a - g.inset) / (vt * aspect * fu), (g.b - g.inset) / (vt * fv))
    // a hair inside the opening, clear of its anti-aliased edge; further in through a wide one, whose
    // dive would otherwise be too short to meet the next world at its speed (see EDGE)
    g.dh = Math.min(0.98 * fit, g.zp * Math.exp(-EDGE / STEEPEST))
    g.zoom = Math.log(g.zp / g.dh)
    return g
  }))
  const rest: View = { x: 0, y: 0, z: 0, u: 0, v: 0 }
  for (const [i, [portal, ...doors]] of geoms.entries()) {
    const { su, sv, reachU, reachV } = starts[i]
    cameraAt(portal, diveProgress(REST, portal), 0, 0, rest)
    const p = vt * (rest.z + portal.zp)
    for (const g of doors) {
      const d = vt * (rest.z + g.zp)
      const x = (portal.x - rest.x) / p - (g.x - rest.x) / d, y = (portal.y - rest.y) / p - (g.y - rest.y) / d
      g.turn = { x: narrow * (within(su + x / aspect, reachU) - su), y: narrow * (within(sv + y, reachV) - sv) }
    }
  }
  return geoms
}

/**
 * Camera at dive progress t (0 = start view, 1 = handoff). The distance to the portal shrinks
 * exponentially, so the dive keeps a constant speed in scale; the camera slides from the plate
 * camera's place onto the portal's axis while its lens shift turns into the next world's.
 * `lookX/lookY` nudge it by a fraction of the view's height.
 */
export function cameraAt(g: Geom, t: number, lookX: number, lookY: number, out: View): View {
  const dist = g.zp * Math.pow(g.dh / g.zp, t)
  const k = (g.zp - dist) / (g.zp - g.dh)
  const reach = g.near * Math.pow(g.dh / g.near, t)
  out.x = g.x * k + lookX * reach
  out.y = g.y * k + lookY * reach
  out.z = dist - g.zp
  out.u = g.su + (g.eu - g.su) * k
  out.v = g.sv + (g.ev - g.sv) * k
  return out
}

/**
 * Places the next world inside this one: scaled so its nearest plate lies on the portal plane, and
 * moved so its plate camera sits exactly at this world's handoff camera.
 */
export function nest(parent: Frame, g: Geom, next: Geom, out: Frame): Frame {
  const s = g.dh / next.near
  out.x = parent.x + parent.s * g.x
  out.y = parent.y + parent.s * g.y
  out.z = parent.z + parent.s * (g.dh - g.zp)
  out.s = parent.s * s
  return out
}

/**
 * Where the dive heads on screen, in NDC, for camera `cam` in world g: g's portal centre, handed over
 * by share k to the next world's portal (placed at F, see nest). At k = 1 on the handoff camera it is
 * exactly where the next world's own dive starts from, so the lens centre never jumps between worlds.
 */
export function diveCenter(g: Geom, next: Geom, F: Frame, k: number, cam: View, aspect: number, out: [number, number]) {
  const w = cam.z + g.zp, wn = cam.z - F.z + F.s * next.zp
  out[0] = cam.u + ((1 - k) * (g.x - cam.x) / w + (k * (F.x + F.s * next.x - cam.x)) / wn) / (g.vt * aspect)
  out[1] = cam.v + ((1 - k) * (g.y - cam.y) / w + (k * (F.y + F.s * next.y - cam.y)) / wn) / g.vt
  return out
}

const ORIGIN: Frame = { x: 0, y: 0, z: 0, s: 1 }

/** A way the camera looks at a world: a dive through [world, exit], then down through further [world, exit] hops. */
export type Way = (readonly [number, number])[]

/** The ways the camera looks at world j from within it: diving through any of its own exits. */
export const waysWithin = (worlds: World[], j: number): Way[] => worlds[j].exits.map((_, e) => [[j, e] as const])

/** Every way the camera can look at world j: from within it, or from one or two worlds up, looking in through each opening that leads to it. */
export function waysInto(worlds: World[], j: number): Way[] {
  const into = (t: number) => worlds.flatMap((w, i) => w.exits.flatMap((x, e) => (x.to === t ? [[i, e] as const] : [])))
  const ways = waysWithin(worlds, j)
  for (const hop of into(j)) {
    ways.push([hop])
    for (const up of into(hop[0])) ways.push([up, hop])
  }
  return ways
}

/**
 * How far across a plate of world j the camera sees along the given ways, in the plate's uv (not
 * clamped to it): from 0..1 the plate has pixels, past them its edge pixels repeat. The plate reaches
 * from depth z to far; what shows of anything between them lies within what shows at these two.
 */
export function viewBounds(worlds: World[], geoms: Geom[][], j: number, z: number, far: number, span: Span, aspect: number, ways: Way[]) {
  const g = geoms[j][0], TA = g.vt * aspect, depths = far > z ? [z, far] : [z]
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
  const c: View = { x: 0, y: 0, z: 0, u: 0, v: 0 }
  const place: Frame = { x: 0, y: 0, z: 0, s: 1 }
  const steps = 24
  for (const way of ways) {
    const [i0, e0] = way[0], own = way.length === 1 && i0 === j, first = geoms[i0][e0]
    const looks = first.turn.x || first.turn.y ? 8 : 4 // the corners of the pointer's look, straight ahead and turned to the door
    // looking in from above, only what the cone through the last opening reaches
    const last = geoms[way[way.length - 1][0]][way[way.length - 1][1]]
    const ax = (last.a * g.near) / last.dh, ay = (last.b * g.near) / last.dh // the opening, in this world's units
    for (let i = 0; i < (steps + 1) * looks; i++) {
      viewAt(geoms[i0][0], first, Math.floor(i / looks) / steps, i & 1 ? LOOK : -LOOK, i & 2 ? LOOK : -LOOK, c, i & 4 ? first.turn : AHEAD)
      if (!own) {
        for (const [w, e] of way) {
          nest(ORIGIN, geoms[w][e], geoms[worlds[w].exits[e].to][0], place) // where the world beyond sits inside this one
          c.x = (c.x - place.x) / place.s
          c.y = (c.y - place.y) / place.s
          c.z = (c.z - place.z) / place.s
        }
      }
      for (const d of depths) {
        const ahead = d + c.z // how far from this camera
        if (ahead <= 0) continue
        let lx = c.x + ahead * (-1 - c.u) * TA, hx = c.x + ahead * (1 - c.u) * TA
        let ly = c.y + ahead * (-1 - c.v) * g.vt, hy = c.y + ahead * (1 - c.v) * g.vt
        if (!own) {
          const spread = ahead / (g.near + c.z)
          lx = Math.max(lx, c.x - (ax + c.x) * spread)
          hx = Math.min(hx, c.x + (ax - c.x) * spread)
          ly = Math.max(ly, c.y - (ay + c.y) * spread)
          hy = Math.min(hy, c.y + (ay - c.y) * spread)
        }
        if (lx >= hx || ly >= hy) continue
        const W = plateWidth(d, span), H = plateHeight(d, span)
        x0 = Math.min(x0, 0.5 + lx / W); x1 = Math.max(x1, 0.5 + hx / W)
        y0 = Math.min(y0, 0.5 - hy / H); y1 = Math.max(y1, 0.5 - ly / H)
      }
    }
  }
  return { x0, x1, y0, y1 }
}

/** The part of a plate that is ever on screen along the given ways, and `pad` more (a share of the plate) on each side. */
export function visibleRect(worlds: World[], geoms: Geom[][], j: number, z: number, far: number, span: Span, aspect: number, ways: Way[], pad: number): Rect {
  const { x0, x1, y0, y1 } = viewBounds(worlds, geoms, j, z, far, span, aspect, ways)
  const u0 = Math.max(0, x0 - pad), v0 = Math.max(0, y0 - pad)
  return { x: u0, y: v0, w: Math.min(1, x1 + pad) - u0, h: Math.min(1, y1 + pad) - v0 }
}

// Choreography: scroll progress f through a world (0..1) drives everything on screen.

/** Where a world rests, its panel fully shown. */
export const REST = 0.12
const DWELL = 0.2 // scroll spent drifting near the start view, while the panel reads
// Zoom speed (log-scale per world of scroll) at both ends, the same for every world so speed carries
// across each handoff. Close to the average dive, so the zoom answers every scroll from the start.
const EDGE = 1.3
const STEEPEST = 1.7 // most of a dive a unit of scroll may cover at its ends: past about 2.1 it would run backwards midway

/** Dive progress for scroll progress f: a steady drift while the panel reads, then the dive. */
export function diveProgress(f: number, g: Geom): number {
  const m = Math.min(EDGE / g.zoom, STEEPEST) // slope in t per unit f at both ends, so speed carries across the handoff
  if (f <= DWELL) return m * f
  const s = (f - DWELL) / (1 - DWELL), p = m * DWELL, v = m * (1 - DWELL)
  const s2 = s * s, s3 = s2 * s
  return p * (2 * s3 - 3 * s2 + 1) + v * (s3 - 2 * s2 + s) + (3 * s2 - 2 * s3) + v * (s3 - s2)
}

const BEND = DWELL + 0.15 // by here a dive through a door has turned from the portal's path onto its own
const aside: View = { x: 0, y: 0, z: 0, u: 0, v: 0 }

/**
 * The camera at scroll progress f on the way through opening g of a world. A world rests framed on
 * its portal, whichever opening comes next, so a dive through a door sets out along the portal's
 * path and bends onto the door's own once it leaves the resting point. `turn` is how far the lens
 * looks aside at rest, towards an opening (its Geom's turn); it comes back over the length of the
 * dive, which keeps that opening in view as it grows, and is gone at the handoffs.
 */
export function viewAt(portal: Geom, g: Geom, f: number, lookX: number, lookY: number, out: View, turn: Aim = AHEAD): View {
  cameraAt(g, diveProgress(f, g), lookX, lookY, out)
  if (g !== portal && f < BEND) toward(out, cameraAt(portal, diveProgress(f, portal), lookX, lookY, aside), 1 - smooth(REST, BEND, f))
  const w = f < REST ? smooth(0, REST, f) : 1 - smooth(REST, 1, f)
  out.u += turn.x * w
  out.v += turn.y * w
  return out
}

/**
 * A close-up crop around opening p of a world, k times its size, for the dive through it (g; `first`
 * is the world's portal): the camera distance at which it fills the screen, from where it should be
 * fully sharp, and its part of the plate. That is cut down to what still shows from there on, and
 * `pad` more (a share of the view): further out, where the rest is in view, coarser textures do.
 */
export function cropAt(first: Geom, g: Geom, p: Portal, span: Span, k: number, aspect: number, pad: number): { fill: number; rect: Rect } {
  const TA = g.vt * aspect, fill = Math.min((k * g.a) / TA, (k * g.b) / g.vt), t = Math.log(g.zp / fill) / g.zoom
  let from = 0, to = 1 // the scroll progress there, by bisection
  for (let n = 0; n < 20; n++) {
    const f = (from + to) / 2
    if (diveProgress(f, g) < t) from = f
    else to = f
  }
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
  const c: View = { x: 0, y: 0, z: 0, u: 0, v: 0 }, steps = 8, reach = 1 + pad
  for (let i = 0; i < 2 * (steps + 1); i++) { // straight ahead, and turned to a door
    viewAt(first, g, from + ((1 - from) * (i >> 1)) / steps, 0, 0, c, i & 1 ? g.turn : AHEAD)
    const far = p.z + c.z
    x0 = Math.min(x0, c.x + far * (-reach - c.u) * TA); x1 = Math.max(x1, c.x + far * (reach - c.u) * TA)
    y0 = Math.min(y0, c.y + far * (-reach - c.v) * g.vt); y1 = Math.max(y1, c.y + far * (reach - c.v) * g.vt)
  }
  const W = plateWidth(p.z, span), H = plateHeight(p.z, span)
  const u0 = Math.max(0, p.cx - p.hw * k, x0 / W + 0.5), u1 = Math.min(1, p.cx + p.hw * k, x1 / W + 0.5)
  const v0 = Math.max(0, p.cy - p.hh * k, 0.5 - y1 / H), v1 = Math.min(1, p.cy + p.hh * k, 0.5 - y0 / H)
  return { fill, rect: { x: u0, y: v0, w: u1 - u0, h: v1 - v0 } }
}

/** Moves view a share w of the way to view b. */
export function toward(a: View, b: View, w: number): View {
  a.x += (b.x - a.x) * w
  a.y += (b.y - a.y) * w
  a.z += (b.z - a.z) * w
  a.u += (b.u - a.u) * w
  a.v += (b.v - a.v) * w
  return a
}

/** How fast the dive zooms at f, in log-scale per world of scroll. */
export function zoomRate(f: number, g: Geom): number {
  const h = 1e-3, a = Math.max(0, f - h), b = Math.min(1, f + h)
  return (g.zoom * (diveProgress(b, g) - diveProgress(a, g))) / (b - a)
}

/** Smoothstep: 0 at or before a, 1 at or after b. */
export const smooth = (a: number, b: number, x: number) => {
  const k = Math.min(Math.max((x - a) / (b - a), 0), 1)
  return k * k * (3 - 2 * k)
}

/** How far the pointer may steer the camera: only while resting, and never at a handoff. */
export const lookWeight = (f: number) => smooth(0, 0.08, f) * (1 - smooth(DWELL - 0.06, DWELL + 0.12, f))

/** A panel's arrival (0 → 1 as its world comes in) and exit (0 → 1 as the dive starts). */
export const panelIn = (f: number) => smooth(0, 0.1, f)
export const panelOut = (f: number) => smooth(DWELL - 0.04, DWELL + 0.1, f)
