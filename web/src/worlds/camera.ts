// Geometry and choreography of the endless zoom. Each world lives in its own space: its start
// camera sits at the origin looking down -Z, and its plates hang at depth z in front of it. The
// next world is its own space scaled down about the point where this world's portal first fills
// the screen, so both views match there and the engine can switch worlds without a seam.
import type { World } from './worlds.ts'

export const TAN = Math.tan((20 * Math.PI) / 180) // half of the 40° vertical field of view
/** Plate size in multiples of the start view's height: wide enough for 2.5:1 screens. */
const SPAN_X = 2.5
export const SPAN_Y = 1.15
export const PLATE_ASPECT = SPAN_X / SPAN_Y
export const plateWidth = (z: number) => 2 * z * TAN * SPAN_X
export const plateHeight = (z: number) => 2 * z * TAN * SPAN_Y
/** Largest pointer look, in view heights. */
export const LOOK = 0.03

export interface Vec { x: number; y: number; z: number }
/** Placement of a world inside the root world: its origin and scale. */
export interface Frame extends Vec { s: number }
/** A rectangle on a plate in uv (0..1 across, 0..1 down): top-left corner and size. */
export interface Rect { x: number; y: number; w: number; h: number }
/** A point on screen in normalised device coordinates (-1..1, y up). */
export interface Aim { x: number; y: number }

/** A world's portal and dive, measured for one screen aspect ratio. */
export interface Geom {
  x: number; y: number // portal centre
  a: number; b: number // portal half-width and half-height
  zp: number // portal depth
  sx: number; sy: number // start camera position
  dh: number // camera distance from the portal plane at the handoff
  near: number // depth of the nearest plate
  zoom: number // log-scale travelled from the start view to the handoff
}

export const wrap = (i: number, n: number) => ((i % n) + n) % n

const AIM_REACH = 0.5 // furthest the start view may move a portal from where it naturally sits, in NDC
const steer = (to: number | undefined, from: number) => (to === undefined ? from : Math.min(Math.max(to, from - AIM_REACH), from + AIM_REACH))

/** `aim` frames the start view so the portal sits there on screen, clear of the text panel. */
export function geometry(w: World, aspect: number, aim?: Aim): Geom {
  const p = w.portal
  const pw = plateWidth(p.z), ph = plateHeight(p.z)
  const a = p.hw * pw, b = p.hh * ph
  const fit = p.shape === 'ellipse'
    ? 1 / (TAN * Math.hypot(aspect / a, 1 / b))
    // insetting both sides by 0.3 r keeps the view's corners inside the rounded corners
    : Math.min((a - 0.3 * p.r * pw) / (TAN * aspect), (b - 0.3 * p.r * pw) / TAN)
  const dh = 0.98 * fit // a hair inside the opening, clear of its anti-aliased edge
  const near = Math.min(...w.layers.map((l) => l.z))
  const x = (p.cx - 0.5) * pw, y = (0.5 - p.cy) * ph
  const vx = p.z * TAN * aspect, vy = p.z * TAN // half the start view, at the portal's depth
  const sx = x - steer(aim?.x, x / vx) * vx, sy = y - steer(aim?.y, y / vy) * vy
  return { x, y, a, b, zp: p.z, sx, sy, dh, near, zoom: Math.log(p.z / dh) }
}

/**
 * Camera at dive progress t (0 = start view, 1 = handoff). The distance to the portal shrinks
 * exponentially, so the dive keeps a constant speed in scale, and the camera slides from its start
 * height onto the portal's axis. `lookX/lookY` nudge it by a fraction of the view's height.
 */
export function cameraAt(g: Geom, t: number, lookX: number, lookY: number, out: Vec): Vec {
  const dist = g.zp * Math.pow(g.dh / g.zp, t)
  const k = (g.zp - dist) / (g.zp - g.dh)
  const reach = g.near * Math.pow(g.dh / g.near, t)
  out.x = g.sx + (g.x - g.sx) * k + lookX * reach
  out.y = g.sy + (g.y - g.sy) * k + lookY * reach
  out.z = dist - g.zp
  return out
}

/**
 * Places the next world inside this one: scaled so its nearest plate lies on the portal plane, and
 * moved so its start camera sits exactly at this world's handoff camera.
 */
export function nest(parent: Frame, g: Geom, next: Geom, out: Frame): Frame {
  const s = g.dh / next.near
  out.x = parent.x + parent.s * (g.x - s * next.sx)
  out.y = parent.y + parent.s * (g.y - s * next.sy)
  out.z = parent.z + parent.s * (g.dh - g.zp)
  out.s = parent.s * s
  return out
}

const ORIGIN: Frame = { x: 0, y: 0, z: 0, s: 1 }

/**
 * The part of a plate that can ever be on screen: this world's own start view (its dive only
 * narrows inside it), and every view from the two worlds above it, looking in through the portal.
 * Textures only need to cover this; past it they repeat their edge pixels.
 */
export function visibleRect(geoms: Geom[], j: number, z: number, aspect: number): Rect {
  const n = geoms.length, g = geoms[j]
  let x1 = g.sx + TAN * aspect * z + LOOK * g.near, y1 = g.sy + TAN * z + LOOK * g.near
  let x0 = 2 * g.sx - x1, y0 = 2 * g.sy - y1
  const parent = geoms[wrap(j - 1, n)]
  const ax = (parent.a * g.near) / parent.dh, ay = (parent.b * g.near) / parent.dh // the opening, in this world's units
  const c: Vec = { x: 0, y: 0, z: 0 }
  const place: Frame = { x: 0, y: 0, z: 0, s: 1 }
  const steps = 24
  for (let up = 1; up <= 2; up++) {
    for (let i = 0; i <= steps * 4 + 3; i++) {
      let k = wrap(j - up, n)
      cameraAt(geoms[k], (i >> 2) / steps, i & 1 ? LOOK : -LOOK, i & 2 ? LOOK : -LOOK, c)
      for (; k !== j; k = wrap(k + 1, n)) {
        nest(ORIGIN, geoms[k], geoms[wrap(k + 1, n)], place) // where world k+1 sits inside world k
        c.x = (c.x - place.x) / place.s
        c.y = (c.y - place.y) / place.s
        c.z = (c.z - place.z) / place.s
      }
      // At depth z this camera sees its frustum, clipped to the cone through the opening.
      const far = z + c.z, spread = far / (g.near + c.z)
      const lx = Math.max(c.x - far * TAN * aspect, c.x - (ax + c.x) * spread)
      const hx = Math.min(c.x + far * TAN * aspect, c.x + (ax - c.x) * spread)
      const ly = Math.max(c.y - far * TAN, c.y - (ay + c.y) * spread)
      const hy = Math.min(c.y + far * TAN, c.y + (ay - c.y) * spread)
      if (lx >= hx || ly >= hy) continue
      x0 = Math.min(x0, lx); x1 = Math.max(x1, hx)
      y0 = Math.min(y0, ly); y1 = Math.max(y1, hy)
    }
  }
  const W = plateWidth(z), H = plateHeight(z), pad = 0.01
  const u0 = Math.max(0, x0 / W + 0.5 - pad), u1 = Math.min(1, x1 / W + 0.5 + pad)
  const v0 = Math.max(0, 0.5 - y1 / H - pad), v1 = Math.min(1, 0.5 - y0 / H + pad)
  return { x: u0, y: v0, w: u1 - u0, h: v1 - v0 }
}

// Choreography: scroll progress f through a world (0..1) drives everything on screen.

/** Where a world rests, its panel fully shown. */
export const REST = 0.12
const DWELL = 0.3 // scroll spent near the start view, while the panel reads
const EDGE = 0.3 // zoom speed (log-scale per world of scroll) at both ends: the same for every world

/** Dive progress for scroll progress f: a slow drift while the panel reads, then the dive. */
export function diveProgress(f: number, g: Geom): number {
  const m = Math.min(EDGE / g.zoom, 0.9) // slope in t per unit f at both ends, so speed carries across the handoff
  if (f <= DWELL) return m * f
  const s = (f - DWELL) / (1 - DWELL), p = m * DWELL, v = m * (1 - DWELL)
  const s2 = s * s, s3 = s2 * s
  return p * (2 * s3 - 3 * s2 + 1) + v * (s3 - 2 * s2 + s) + (3 * s2 - 2 * s3) + v * (s3 - s2)
}

const smooth = (a: number, b: number, x: number) => {
  const k = Math.min(Math.max((x - a) / (b - a), 0), 1)
  return k * k * (3 - 2 * k)
}

/** How far the pointer may steer the camera: only while resting, and never at a handoff. */
export const lookWeight = (f: number) => smooth(0, 0.08, f) * (1 - smooth(DWELL - 0.06, DWELL + 0.12, f))

/** Panel visibility: in on arrival, out as the dive starts. */
export const panelOpacity = (f: number) => smooth(0, 0.05, f) * (1 - smooth(0.2, 0.32, f))
