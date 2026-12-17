// Checks the endless zoom's geometry for every world and a range of screen shapes: each handoff is
// clean, each dive is smooth, and textures cover everything the camera can see.
import assert from 'node:assert/strict'
import test from 'node:test'
import { cameraAt, diveCenter, diveProgress, geometries, nest, plateHeight, plateWidth, visibleRect, type Aim } from '../src/camera.ts'
import { WORLDS } from '../src/worlds.ts'

const ASPECTS = [0.46, 0.75, 1, 1.6, 1.78, 2.4]
// Where panels push portals on screen: none, above a phone's bottom sheet, beside a side panel, and the furthest reach.
const AIMS: (Aim | undefined)[] = [undefined, { x: 0, y: 0.5 }, { x: 0.35, y: 0 }, { x: -1, y: 1 }]
const shapes = () => ASPECTS.flatMap((aspect) => AIMS.map((aim) => ({ aspect, aims: WORLDS.map(() => aim) })))
const view = () => ({ x: 0, y: 0, z: 0, u: 0, v: 0 })

test('at the handoff the whole view lies inside the opening', () => {
  for (const { aspect, aims } of shapes()) {
    geometries(WORLDS, aspect, aims).forEach((g, i) => {
      const w = WORLDS[i], p = w.portal
      const r = p.r * (g.a / p.hw) // corner radius in world units
      for (let k = 0; k <= 64; k++) {
        const s = -1 + k / 32
        for (const [nu, nv] of [[s, 1], [s, -1], [1, s], [-1, s]]) {
          // a point on the screen's edge, on the portal plane, relative to the portal's centre
          const x = g.dh * g.vt * aspect * (nu - g.eu), y = g.dh * g.vt * (nv - g.ev)
          const inside = g.ellipse
            ? (x / g.a) ** 2 + (y / g.b) ** 2 < 1
            : Math.abs(x) <= g.a - r || Math.abs(y) <= g.b - r || Math.hypot(Math.abs(x) - (g.a - r), Math.abs(y) - (g.b - r)) < r
          assert.ok(inside && Math.abs(x) < g.a && Math.abs(y) < g.b, `${w.id} at ${aspect}: (${x}, ${y}) is outside`)
        }
      }
    })
  }
})

test('each world starts exactly where the one before it hands off', () => {
  for (const { aspect, aims } of shapes()) {
    const geoms = geometries(WORLDS, aspect, aims)
    geoms.forEach((g, i) => {
      const next = geoms[(i + 1) % geoms.length]
      const end = cameraAt(g, 1, 0, 0, view())
      const p = nest({ x: 0, y: 0, z: 0, s: 1 }, g, next, { x: 0, y: 0, z: 0, s: 1 })
      const start = cameraAt(next, 0, 0, 0, view())
      for (const axis of ['x', 'y', 'z'] as const) {
        assert.ok(Math.abs(p[axis] + p.s * start[axis] - end[axis]) < 1e-12, `${WORLDS[i].id} at ${aspect}: ${axis} is off`)
      }
      assert.ok(Math.abs(end.u - start.u) < 1e-12 && Math.abs(end.v - start.v) < 1e-12, `${WORLDS[i].id} at ${aspect}: the lens shift jumps`)
    })
  }
})

test('the lens centre carries across each handoff', () => {
  const origin = () => ({ x: 0, y: 0, z: 0, s: 1 })
  for (const { aspect, aims } of shapes()) {
    const geoms = geometries(WORLDS, aspect, aims), n = geoms.length
    geoms.forEach((g, i) => {
      const next = geoms[(i + 1) % n], after = geoms[(i + 2) % n]
      // the lens has fully handed over (k = 1) at the end of one dive and not begun (k = 0) at the next's start
      const end = diveCenter(g, next, nest(origin(), g, next, origin()), 1, cameraAt(g, 1, 0, 0, view()), aspect, [0, 0])
      const start = diveCenter(next, after, nest(origin(), next, after, origin()), 0, cameraAt(next, 0, 0, 0, view()), aspect, [0, 0])
      assert.ok(Math.hypot(end[0] - start[0], end[1] - start[1]) < 1e-9, `${WORLDS[i].id} at ${aspect}: the lens centre jumps`)
    })
  }
})

test('every plate in front of the portal has faded out by the handoff', () => {
  for (const { aspect, aims } of shapes()) {
    geometries(WORLDS, aspect, aims).forEach((g, i) => {
      const w = WORLDS[i]
      for (const l of w.layers.slice(w.portal.layer + 1)) {
        // the engine fades a foreground plate out once 85% of the way to it
        assert.ok(l.z - (g.zp - g.dh) <= 0.15 * l.z, `${w.id} at ${aspect}: a plate at ${l.z} still shows`)
      }
    })
  }
})

test('every start view stays on all of its plates', () => {
  for (const { aspect, aims } of shapes()) {
    geometries(WORLDS, aspect, aims).forEach((g, i) => {
      for (const l of WORLDS[i].layers) {
        const e = 1e-9, tan = Math.tan((20 * Math.PI) / 180)
        assert.ok(g.vt * aspect * (1 + Math.abs(g.su)) <= tan * l.span[0] + e, `${WORLDS[i].id} at ${aspect}: start view runs off a plate across`)
        assert.ok(g.vt * (1 + Math.abs(g.sv)) <= tan * l.span[1] + e, `${WORLDS[i].id} at ${aspect}: start view runs off a plate up or down`)
      }
    })
  }
})

test('dives rise steadily and carry their speed across each handoff', () => {
  const h = 1e-6
  for (const { aspect, aims } of shapes()) {
    const geoms = geometries(WORLDS, aspect, aims)
    geoms.forEach((g, i) => {
      assert.equal(diveProgress(0, g), 0)
      assert.ok(Math.abs(diveProgress(1, g) - 1) < 1e-12)
      for (let f = 0; f < 1; f += 0.01) assert.ok(diveProgress(f + 0.01, g) > diveProgress(f, g), `${WORLDS[i].id}: not rising at ${f}`)
      const next = geoms[(i + 1) % geoms.length]
      const out = (g.zoom * (diveProgress(1, g) - diveProgress(1 - h, g))) / h
      const into = (next.zoom * (diveProgress(h, next) - diveProgress(0, next))) / h
      assert.ok(Math.abs(out - into) < 1e-3 * into, `${WORLDS[i].id} → ${WORLDS[(i + 1) % WORLDS.length].id}: speed jumps ${out} → ${into}`)
    })
  }
})

test('textures cover the whole start view, as far as the plate reaches', () => {
  for (const { aspect, aims } of shapes()) {
    const geoms = geometries(WORLDS, aspect, aims)
    WORLDS.forEach((w, j) => {
      const g = geoms[j]
      for (const { z, span } of w.layers) {
        const r = visibleRect(geoms, j, z, span, aspect), W = plateWidth(z, span), H = plateHeight(z, span), e = 1e-12
        // the start view: the plate camera's own view, lens shifted
        const u0 = Math.max(0, 0.5 + (z * g.vt * aspect * (-1 - g.su)) / W), u1 = Math.min(1, 0.5 + (z * g.vt * aspect * (1 - g.su)) / W)
        const v0 = Math.max(0, 0.5 - (z * g.vt * (1 - g.sv)) / H), v1 = Math.min(1, 0.5 - (z * g.vt * (-1 - g.sv)) / H)
        const at = `${w.id} z=${z} at ${aspect}`
        assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= 1 + e && r.y + r.h <= 1 + e, `${at} leaves the plate`)
        assert.ok(r.x <= u0 + e && r.x + r.w >= u1 - e && r.y <= v0 + e && r.y + r.h >= v1 - e, `${at} misses part of the view`)
      }
    })
  }
})
