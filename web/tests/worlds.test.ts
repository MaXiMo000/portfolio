// Checks the endless zoom's geometry for every opening of every world and a range of screen shapes:
// each handoff is clean, each dive is smooth, and textures cover everything the camera can see.
import assert from 'node:assert/strict'
import test from 'node:test'
import { AHEAD, REST, cameraAt, cropAt, diveCenter, diveProgress, geometries, nest, plateHeight, plateWidth, viewAt, viewBounds, visibleRect, waysInto, waysWithin, type Aim, type Geom } from '../src/camera.ts'
import { WORLDS } from '../src/worlds.ts'

const ASPECTS = [0.46, 0.75, 1, 1.6, 1.78, 2.4]
// Where panels push portals on screen: none, above a phone's bottom sheet, beside a side panel, and the furthest reach.
const AIMS: (Aim | undefined)[] = [undefined, { x: 0, y: 0.5 }, { x: 0.35, y: 0 }, { x: -1, y: 1 }]
const shapes = () => ASPECTS.flatMap((aspect) => AIMS.map((aim) => ({ aspect, aims: WORLDS.map(() => aim) })))
const view = () => ({ x: 0, y: 0, z: 0, u: 0, v: 0 })
/** Every opening for a screen: the world, the exit, its geometry, the world it leads to and that world's openings. */
const openings = (geoms: Geom[][]) => geoms.flatMap((gs, i) => gs.map((g, e) => {
  const to = WORLDS[i].exits[e].to
  return { i, e, g, to, next: geoms[to], at: `${WORLDS[i].id} ${WORLDS[i].exits[e].name}` }
}))

test('at the handoff the whole view lies inside the opening', () => {
  for (const { aspect, aims } of shapes()) {
    for (const { i, e, g, at } of openings(geometries(WORLDS, aspect, aims))) {
      const p = WORLDS[i].exits[e].portal
      const r = p.r * (g.a / p.hw) // corner radius in world units
      for (let k = 0; k <= 64; k++) {
        const s = -1 + k / 32
        for (const [nu, nv] of [[s, 1], [s, -1], [1, s], [-1, s]]) {
          // a point on the screen's edge, on the portal plane, relative to the portal's centre
          const x = g.dh * g.vt * aspect * (nu - g.eu), y = g.dh * g.vt * (nv - g.ev)
          const inside = g.ellipse
            ? (x / g.a) ** 2 + (y / g.b) ** 2 < 1
            : Math.abs(x) <= g.a - r || Math.abs(y) <= g.b - r || Math.hypot(Math.abs(x) - (g.a - r), Math.abs(y) - (g.b - r)) < r
          assert.ok(inside && Math.abs(x) < g.a && Math.abs(y) < g.b, `${at} at ${aspect}: (${x}, ${y}) is outside`)
        }
      }
    }
  }
})

test('each world starts exactly where every opening into it hands off', () => {
  for (const { aspect, aims } of shapes()) {
    for (const { g, next, at } of openings(geometries(WORLDS, aspect, aims))) {
      const end = cameraAt(g, 1, 0, 0, view())
      const p = nest({ x: 0, y: 0, z: 0, s: 1 }, g, next[0], { x: 0, y: 0, z: 0, s: 1 })
      for (const ahead of next) { // whichever opening the next dive heads for, it starts from the same view
        const start = cameraAt(ahead, 0, 0, 0, view())
        for (const axis of ['x', 'y', 'z'] as const) {
          assert.ok(Math.abs(p[axis] + p.s * start[axis] - end[axis]) < 1e-12, `${at} at ${aspect}: ${axis} is off`)
        }
        assert.ok(Math.abs(end.u - start.u) < 1e-12 && Math.abs(end.v - start.v) < 1e-12, `${at} at ${aspect}: the lens shift jumps`)
      }
    }
  }
})

test('the lens centre carries across each handoff', () => {
  const origin = () => ({ x: 0, y: 0, z: 0, s: 1 })
  for (const { aspect, aims } of shapes()) {
    const geoms = geometries(WORLDS, aspect, aims)
    for (const { g, to, next, at } of openings(geoms)) {
      next.forEach((ahead, e) => { // whichever opening of the next world the path heads for
        const after = geoms[WORLDS[to].exits[e].to][0]
        // the lens has fully handed over (k = 1) at the end of one dive and not begun (k = 0) at the next's start
        const end = diveCenter(g, ahead, nest(origin(), g, next[0], origin()), 1, cameraAt(g, 1, 0, 0, view()), aspect, [0, 0])
        const start = diveCenter(ahead, after, nest(origin(), ahead, after, origin()), 0, cameraAt(ahead, 0, 0, 0, view()), aspect, [0, 0])
        assert.ok(Math.hypot(end[0] - start[0], end[1] - start[1]) < 1e-9, `${at} at ${aspect}: the lens centre jumps`)
      })
    }
  }
})

test('no plate in front of an opening is still in view at its handoff', () => {
  for (const { aspect, aims } of shapes()) {
    for (const { i, e, g, at } of openings(geometries(WORLDS, aspect, aims))) {
      const depth = g.zp - g.dh // how far in the camera is at the handoff, on the opening's axis
      for (const l of WORLDS[i].layers.slice(WORLDS[i].exits[e].portal.layer + 1)) {
        if (l.z - depth <= 0.15 * l.z) continue // the engine fades a foreground plate out once 85% of the way to it
        // still ahead of the camera: then nothing it draws may be in the view, pointer look included
        const W = plateWidth(l.z, l.span), H = plateHeight(l.z, l.span), far = l.z - depth, look = 0.03 * far
        const x0 = g.x + far * (-1 - g.eu) * g.vt * aspect - look, x1 = g.x + far * (1 - g.eu) * g.vt * aspect + look
        const y0 = g.y + far * (-1 - g.ev) * g.vt - look, y1 = g.y + far * (1 - g.ev) * g.vt + look
        const d = l.drawn!, dx0 = (d.x - 0.5) * W, dx1 = (d.x + d.w - 0.5) * W, dy1 = (0.5 - d.y) * H, dy0 = (0.5 - d.y - d.h) * H
        assert.ok(dx1 < x0 || dx0 > x1 || dy1 < y0 || dy0 > y1, `${at} at ${aspect}: the plate at ${l.z} is still in view`)
      }
    }
  }
})

test('every start view stays on all of its plates, also when it looks at a door', () => {
  for (const { aspect, aims } of shapes()) {
    geometries(WORLDS, aspect, aims).forEach((gs, i) => {
      for (const { su, sv, vt, turn } of gs) for (const l of WORLDS[i].layers) {
        const e = 1e-9, tan = Math.tan((20 * Math.PI) / 180)
        assert.ok(vt * aspect * (1 + Math.abs(su + turn.x)) <= tan * l.span[0] + e, `${WORLDS[i].id} at ${aspect}: start view runs off a plate across`)
        assert.ok(vt * (1 + Math.abs(sv + turn.y)) <= tan * l.span[1] + e, `${WORLDS[i].id} at ${aspect}: start view runs off a plate up or down`)
      }
    })
  }
})

test('a phone can look at every door, and keeps it in view on the way in; a wide screen, which shows them all, never turns', () => {
  for (const { aspect, aims } of shapes()) {
    for (const { i, e, g, at } of openings(geometries(WORLDS, aspect, aims)).filter((o) => o.e > 0)) {
      if (aspect >= 1.6) assert.ok(g.turn.x === 0 && g.turn.y === 0, `${at} at ${aspect}: turns`)
      if (aspect > 0.8 || aims[i]?.x === -1) continue // the furthest reach leaves the portal itself at the screen's edge
      const portal = geometries(WORLDS, aspect, aims)[i][0]
      for (let f = REST; f <= 1; f += 0.02) {
        const c = viewAt(portal, g, f, 0, 0, view(), g.turn), far = c.z + g.zp
        const x = (g.x - c.x) / (g.vt * aspect * far) + c.u, y = (g.y - c.y) / (g.vt * far) + c.v
        // its middle is on screen, or it reaches across the middle of the screen
        assert.ok(Math.abs(x) < Math.max(1, g.a / (g.vt * aspect * far)) && Math.abs(y) < Math.max(1, g.b / (g.vt * far)),
          `${at} (exit ${e}) at ${aspect}: out of view at ${f.toFixed(2)}, centred at (${x.toFixed(2)}, ${y.toFixed(2)})`)
      }
    }
  }
})

test('dives rise steadily and carry their speed across each handoff', () => {
  const h = 1e-6
  for (const { aspect, aims } of shapes()) {
    for (const { g, next, at } of openings(geometries(WORLDS, aspect, aims))) {
      assert.equal(diveProgress(0, g), 0)
      assert.ok(Math.abs(diveProgress(1, g) - 1) < 1e-12)
      for (let f = 0; f < 1; f += 0.01) assert.ok(diveProgress(f + 0.01, g) > diveProgress(f, g), `${at}: not rising at ${f}`)
      for (const ahead of next) {
        const out = (g.zoom * (diveProgress(1, g) - diveProgress(1 - h, g))) / h
        const into = (ahead.zoom * (diveProgress(h, ahead) - diveProgress(0, ahead))) / h
        assert.ok(Math.abs(out - into) < 1e-3 * into, `${at}: speed jumps ${out} → ${into}`)
      }
    }
  }
})

test('textures cover the whole start view, as far as the plate reaches', () => {
  for (const { aspect, aims } of shapes()) {
    const geoms = geometries(WORLDS, aspect, aims)
    WORLDS.forEach((w, j) => {
      const g = geoms[j][0]
      for (const { z, span, depth } of w.layers) for (const ways of [waysInto(WORLDS, j), waysWithin(WORLDS, j)]) {
        const r = visibleRect(WORLDS, geoms, j, z, depth?.far ?? z, span, aspect, ways, 0), W = plateWidth(z, span), H = plateHeight(z, span), e = 1e-12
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

test('a close-up crop holds all that shows around its opening once it is at its sharpest, and little more', () => {
  for (const { aspect, aims } of shapes()) {
    const geoms = geometries(WORLDS, aspect, aims)
    for (const { i, e, g, at } of openings(geoms)) {
      const p = WORLDS[i].exits[e].portal, span = WORLDS[i].layers[p.layer].span
      const W = plateWidth(p.z, span), H = plateHeight(p.z, span), TA = g.vt * aspect
      for (const k of p.detail ?? [3, 1.3]) {
        const { fill, rect: r } = cropAt(geoms[i][0], g, p, span, k, aspect, 0.2)
        for (let f = 0; f <= 1; f += 0.01) for (const turn of [AHEAD, g.turn]) {
          const c = viewAt(geoms[i][0], g, f, 0, 0, view(), turn), far = p.z + c.z, e2 = 1e-6
          if (far > fill) continue
          const u0 = Math.max(0, p.cx - k * p.hw, 0.5 + (c.x + far * (-1 - c.u) * TA) / W), u1 = Math.min(1, p.cx + k * p.hw, 0.5 + (c.x + far * (1 - c.u) * TA) / W)
          const v0 = Math.max(0, p.cy - k * p.hh, 0.5 - (c.y + far * (1 - c.v) * g.vt) / H), v1 = Math.min(1, p.cy + k * p.hh, 0.5 - (c.y + far * (-1 - c.v) * g.vt) / H)
          assert.ok(r.x <= u0 + e2 && r.x + r.w >= u1 - e2 && r.y <= v0 + e2 && r.y + r.h >= v1 - e2, `${at} (exit ${e}) at ${aspect}: the ${k}x crop misses part of the view at ${f.toFixed(2)}`)
        }
        const screens = (r.w * W * r.h * H) / (4 * fill * fill * TA * g.vt)
        assert.ok(screens > 0.2 && screens < 2, `${at} (exit ${e}) at ${aspect}: the ${k}x crop is ${screens.toFixed(2)} screens large`)
      }
    }
  }
})

test('every door shows at rest on a desktop: at least half of it on screen, and clear of the side panel', () => {
  for (const aim of [undefined, { x: 0.35, y: 0 }]) { // centred, and beside a side panel
    const aspect = 16 / 9, geoms = geometries(WORLDS, aspect, WORLDS.map(() => aim))
    for (const { e, g, at } of openings(geoms).filter((o) => o.e > 0)) {
      // at the start view the camera sits at the origin, the opening's plane at its depth
      const x = g.x / (g.vt * aspect * g.zp) + g.su, y = g.y / (g.vt * g.zp) + g.sv
      const rx = g.a / (g.vt * aspect * g.zp), ry = g.b / (g.vt * g.zp)
      const shown = (c: number, r: number) => Math.max(0, Math.min(1, c + r) - Math.max(-1, c - r)) / (2 * r)
      const seen = shown(x, rx) * shown(y, ry)
      if (aim) assert.ok(x >= -0.15 || y >= 0.15, `${at} (exit ${e}): sits under the side panel, centred at (${x.toFixed(2)}, ${y.toFixed(2)})`)
      assert.ok(Math.abs(x) < 1 && Math.abs(y) < 1 && seen >= 0.5, `${at} (exit ${e}): only ${(seen * 100).toFixed(0)}% shows, centred at (${x.toFixed(2)}, ${y.toFixed(2)})`)
    }
  }
})

test('a dive through a door stays on the plates as well as the dive through the portal does', () => {
  for (const { aspect, aims } of shapes()) {
    const geoms = geometries(WORLDS, aspect, aims)
    for (const { i, e, at } of openings(geoms).filter((o) => o.e > 0)) {
      for (const { z, span } of WORLDS[i].layers) {
        // how far the portal's dive already reaches past the plate's edges, and the door's
        const p = viewBounds(WORLDS, geoms, i, z, z, span, aspect, [[[i, 0]]]), d = viewBounds(WORLDS, geoms, i, z, z, span, aspect, [[[i, e]]])
        const e2 = 0.02
        assert.ok(d.x0 >= Math.min(p.x0, 0) - e2 && d.x1 <= Math.max(p.x1, 1) + e2 && d.y0 >= Math.min(p.y0, 0) - e2 && d.y1 <= Math.max(p.y1, 1) + e2,
          `${at} at ${aspect}: the dive sees past plate z=${z} (${[d.x0, d.x1, d.y0, d.y1].map((v) => v.toFixed(2))})`)
      }
    }
  }
})

test('a world rests framed the same whichever opening comes next, and a door dive turns smoothly onto its own path', () => {
  for (const { aspect, aims } of shapes()) {
    const geoms = geometries(WORLDS, aspect, aims)
    for (const { i, e, g, at } of openings(geoms).filter((o) => o.e > 0)) {
      const portal = geoms[i][0], same = (f: number, a: Geom, b: Geom) => {
        const p = viewAt(portal, a, f, 0, 0, view()), q = viewAt(portal, b, f, 0, 0, view())
        return Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z, p.u - q.u, p.v - q.v)
      }
      assert.ok(same(0, g, portal) < 1e-12 && same(REST, g, portal) < 1e-12, `${at} (exit ${e}) at ${aspect}: rests off the portal's framing`)
      const end = viewAt(portal, g, 1, 0, 0, view()), own = cameraAt(g, 1, 0, 0, view())
      assert.ok(Math.hypot(end.x - own.x, end.y - own.y, end.z - own.z) < 1e-12, `${at} at ${aspect}: does not end at its handoff`)
      let was = view()
      for (let f = 0; f <= 1.0001; f += 0.005) { // no jump anywhere along the way
        const v = viewAt(portal, g, Math.min(f, 1), 0, 0, view()), d = Math.hypot(v.x - was.x, v.y - was.y, v.z - was.z) / Math.max(1e-6, v.z + g.zp)
        assert.ok(f === 0 || d < 0.1, `${at} at ${aspect}: jumps by ${d.toFixed(3)} of the distance left at ${f.toFixed(3)}`)
        was = v
      }
    }
  }
})

