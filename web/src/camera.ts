// Geometry and choreography of the endless zoom. Each world lives in its own space: its start
// camera sits at the origin looking down -Z, and its plates hang at depth z in front of it. The
// next world is its own space scaled down about the point where this world's portal first fills
// the screen, so both views match there and the engine can switch worlds without a seam.
import type { World } from './worlds.ts'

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
}

export const wrap = (i: number, n: number) => ((i % n) + n) % n

const AIM_REACH = 0.75 // furthest a lens shift may move a portal from where it naturally sits, in NDC
const clampShift = (to: number | undefined, from: number, reach: number) => (to === undefined ? 0 : Math.min(Math.max(to - from, -reach), reach))

/** Every world's geometry for a screen; `aims` frames each start view so its portal sits there, clear of the panel. */
export function geometries(worlds: World[], aspect: number, aims?: Aim[]): Geom[] {
  const vt = viewTan(aspect)
  const gs = worlds.map((w, i): Geom => {
    const p = w.portal, span = w.layers[p.layer].span
    const pw = plateWidth(p.z, span), ph = plateHeight(p.z, span)
    const x = (p.cx - 0.5) * pw, y = (0.5 - p.cy) * ph
    const aim = aims?.[i]
    // a shifted start view must stay on every plate, so the narrowest plate limits the shift
    const reachU = Math.min(AIM_REACH, ...w.layers.map((l) => (TAN * l.span[0]) / (vt * aspect) - 1 - 2 * LOOK))
    const reachV = Math.min(AIM_REACH, ...w.layers.map((l) => (TAN * l.span[1]) / vt - 1 - 2 * LOOK))
    return {
      x, y, a: p.hw * pw, b: p.hh * ph, zp: p.z, vt,
      ellipse: p.shape === 'ellipse',
      inset: 0.3 * p.r * pw, // keeps the view's corners inside the rounded corners
      su: clampShift(aim?.x, x / (p.z * vt * aspect), Math.max(0, reachU)),
      sv: clampShift(aim?.y, y / (p.z * vt), Math.max(0, reachV)),
      eu: 0, ev: 0, dh: 0, zoom: 0,
      near: Math.min(...w.layers.map((l) => l.z)),
    }
  })
  gs.forEach((g, i) => {
    const next = gs[wrap(i + 1, gs.length)]
    g.eu = next.su
    g.ev = next.sv
    const fu = 1 + Math.abs(g.eu), fv = 1 + Math.abs(g.ev) // the shifted view reaches this far either side
    const fit = g.ellipse
      ? 1 / (vt * Math.hypot((fu * aspect) / g.a, fv / g.b))
      : Math.min((g.a - g.inset) / (vt * aspect * fu), (g.b - g.inset) / (vt * fv))
    g.dh = 0.98 * fit // a hair inside the opening, clear of its anti-aliased edge
    g.zoom = Math.log(g.zp / g.dh)
  })
  return gs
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

/**
 * The part of a plate that can ever be on screen: this world's own views from start to handoff,
 * and every view from the two worlds above it, looking in through the portal. Textures only need
 * to cover this; past it they repeat their edge pixels.
 */
export function visibleRect(geoms: Geom[], j: number, z: number, span: Span, aspect: number): Rect {
  const n = geoms.length, g = geoms[j], TA = g.vt * aspect
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
  const parent = geoms[wrap(j - 1, n)]
  const ax = (parent.a * g.near) / parent.dh, ay = (parent.b * g.near) / parent.dh // the opening, in this world's units
  const c: View = { x: 0, y: 0, z: 0, u: 0, v: 0 }
  const place: Frame = { x: 0, y: 0, z: 0, s: 1 }
  const steps = 24
  for (let up = 0; up <= 2; up++) {
    for (let i = 0; i <= steps * 4 + 3; i++) {
      let k = wrap(j - up, n)
      cameraAt(geoms[k], (i >> 2) / steps, i & 1 ? LOOK : -LOOK, i & 2 ? LOOK : -LOOK, c)
      for (; k !== j; k = wrap(k + 1, n)) {
        nest(ORIGIN, geoms[k], geoms[wrap(k + 1, n)], place) // where world k+1 sits inside world k
        c.x = (c.x - place.x) / place.s
        c.y = (c.y - place.y) / place.s
        c.z = (c.z - place.z) / place.s
      }
      const far = z + c.z // the plate's distance ahead of this camera
      if (far <= 0) continue
      let lx = c.x + far * (-1 - c.u) * TA, hx = c.x + far * (1 - c.u) * TA
      let ly = c.y + far * (-1 - c.v) * g.vt, hy = c.y + far * (1 - c.v) * g.vt
      if (up > 0) { // looking in from above: only what the cone through the opening reaches
        const spread = far / (g.near + c.z)
        lx = Math.max(lx, c.x - (ax + c.x) * spread)
        hx = Math.min(hx, c.x + (ax - c.x) * spread)
        ly = Math.max(ly, c.y - (ay + c.y) * spread)
        hy = Math.min(hy, c.y + (ay - c.y) * spread)
      }
      if (lx >= hx || ly >= hy) continue
      x0 = Math.min(x0, lx); x1 = Math.max(x1, hx)
      y0 = Math.min(y0, ly); y1 = Math.max(y1, hy)
    }
  }
  const W = plateWidth(z, span), H = plateHeight(z, span), pad = 0.01
  const u0 = Math.max(0, x0 / W + 0.5 - pad), u1 = Math.min(1, x1 / W + 0.5 + pad)
  const v0 = Math.max(0, 0.5 - y1 / H - pad), v1 = Math.min(1, 0.5 - y0 / H + pad)
  return { x: u0, y: v0, w: u1 - u0, h: v1 - v0 }
}

// Choreography: scroll progress f through a world (0..1) drives everything on screen.

/** Where a world rests, its panel fully shown. */
export const REST = 0.12
const DWELL = 0.2 // scroll spent drifting near the start view, while the panel reads
// Zoom speed (log-scale per world of scroll) at both ends, the same for every world so speed carries
// across each handoff. Close to the average dive, so the zoom answers every scroll from the start.
const EDGE = 1.3

/** Dive progress for scroll progress f: a steady drift while the panel reads, then the dive. */
export function diveProgress(f: number, g: Geom): number {
  const m = Math.min(EDGE / g.zoom, 0.9) // slope in t per unit f at both ends, so speed carries across the handoff
  if (f <= DWELL) return m * f
  const s = (f - DWELL) / (1 - DWELL), p = m * DWELL, v = m * (1 - DWELL)
  const s2 = s * s, s3 = s2 * s
  return p * (2 * s3 - 3 * s2 + 1) + v * (s3 - 2 * s2 + s) + (3 * s2 - 2 * s3) + v * (s3 - s2)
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
