// Checks the endless zoom's geometry for every world and a range of screen shapes: each handoff is
// clean, each dive is smooth, and textures cover everything the camera can see.
import assert from 'node:assert/strict'
import test from 'node:test'
import { TAN, cameraAt, diveProgress, geometry, nest, plateHeight, plateWidth, visibleRect } from '../src/worlds/camera.ts'
import { WORLDS } from '../src/worlds/worlds.ts'

const ASPECTS = [0.46, 0.75, 1, 1.6, 1.78, 2.4]
// Where panels push portals on screen: none, above a phone's bottom sheet, beside a side panel, and the furthest reach.
const AIMS = [undefined, { x: 0, y: 0.5 }, { x: 0.35, y: 0 }, { x: -1, y: 1 }]
const shapes = () => ASPECTS.flatMap((aspect) => AIMS.map((aim) => ({ aspect, aim })))

test('at the handoff the whole view lies inside the opening', () => {
  for (const aspect of ASPECTS) {
    for (const w of WORLDS) {
      const g = geometry(w, aspect), p = w.portal
      const r = p.r * (g.a / p.hw) // corner radius in world units
      const X = g.dh * TAN * aspect, Y = g.dh * TAN // the view's half size on the portal plane
      const edge: [number, number][] = []
      for (let i = 0; i <= 16; i++) {
        const s = -1 + i / 8
        edge.push([s * X, Y], [s * X, -Y], [X, s * Y], [-X, s * Y])
      }
      for (const [x, y] of edge) {
        const inside = p.shape === 'ellipse'
          ? (x / g.a) ** 2 + (y / g.b) ** 2 < 1
          : Math.abs(x) <= g.a - r || Math.abs(y) <= g.b - r || Math.hypot(Math.abs(x) - (g.a - r), Math.abs(y) - (g.b - r)) < r
        assert.ok(inside && Math.abs(x) < g.a && Math.abs(y) < g.b, `${w.id} at ${aspect}: (${x}, ${y}) is outside`)
      }
    }
  }
})

test('each world starts exactly where the one before it hands off', () => {
  for (const { aspect, aim } of shapes()) {
    const geoms = WORLDS.map((w) => geometry(w, aspect, aim))
    geoms.forEach((g, i) => {
      const next = geoms[(i + 1) % geoms.length]
      const end = cameraAt(g, 1, 0, 0, { x: 0, y: 0, z: 0 })
      const p = nest({ x: 0, y: 0, z: 0, s: 1 }, g, next, { x: 0, y: 0, z: 0, s: 1 })
      const start = cameraAt(next, 0, 0, 0, { x: 0, y: 0, z: 0 })
      for (const axis of ['x', 'y', 'z'] as const) {
        assert.ok(Math.abs(p[axis] + p.s * start[axis] - end[axis]) < 1e-12, `${WORLDS[i].id} at ${aspect} aim ${JSON.stringify(aim)}: ${axis} is off`)
      }
    })
  }
})

test('every foreground plate is behind the camera at the handoff', () => {
  for (const aspect of ASPECTS) {
    for (const w of WORLDS) {
      const g = geometry(w, aspect)
      assert.ok(g.zp - g.dh > g.near, `${w.id} at ${aspect}: the nearest plate is still in view`)
    }
  }
})

test('dives rise steadily and carry their speed across each handoff', () => {
  const h = 1e-6
  for (const { aspect, aim } of shapes()) {
    const geoms = WORLDS.map((w) => geometry(w, aspect, aim))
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
  for (const { aspect, aim } of shapes()) {
    const geoms = WORLDS.map((w) => geometry(w, aspect, aim))
    WORLDS.forEach((w, j) => {
      for (const { z } of w.layers) {
        const r = visibleRect(geoms, j, z, aspect), W = plateWidth(z), H = plateHeight(z), e = 1e-12
        const sx = geoms[j].sx
        const u0 = Math.max(0, 0.5 + (sx - TAN * aspect * z) / W), u1 = Math.min(1, 0.5 + (sx + TAN * aspect * z) / W)
        const v0 = Math.max(0, 0.5 - (geoms[j].sy + TAN * z) / H), v1 = Math.min(1, 0.5 - (geoms[j].sy - TAN * z) / H)
        const at = `${w.id} z=${z} at ${aspect} aim ${JSON.stringify(aim)}`
        assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= 1 + e && r.y + r.h <= 1 + e, `${at} leaves the plate`)
        assert.ok(r.x <= u0 + e && r.x + r.w >= u1 - e && r.y <= v0 + e && r.y + r.h >= v1 - e, `${at} misses part of the view`)
      }
    })
  }
})
