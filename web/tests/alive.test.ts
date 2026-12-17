// Checks the living layer: where each world's motes float (only in free air, nearest last), how the
// zoom reads, and that every world has its chord.
import assert from 'node:assert/strict'
import test from 'node:test'
import { moteData } from '../src/motes.ts'
import { magnification } from '../src/panels.ts'
import { CHORDS } from '../src/sound.ts'
import { WORLDS } from '../src/worlds.ts'

test('motes float in front of every plate or in the corridor to the portal, far to near', () => {
  WORLDS.forEach((w, i) => {
    const d = moteData(w, i), near = Math.min(...w.layers.map((l) => l.z))
    assert.equal(d.length, w.motes.count * 8, `${w.id}: one record per mote`)
    for (let k = 0; k < w.motes.count; k++) {
      const [, , hx, hy, u, v, z] = d.subarray(k * 8, k * 8 + 8)
      if (k) assert.ok(z <= d[(k - 1) * 8 + 6], `${w.id}: mote ${k} is out of depth order`)
      assert.ok(z > 0 && z < w.portal.z, `${w.id}: mote ${k} at ${z} is not in front of the portal`)
      if (z >= near) assert.ok(hx < 1 && hy < 1, `${w.id}: a mote beyond the nearest plate must stay in the corridor`)
      assert.ok(Math.abs(u) <= 1 && Math.abs(v) <= 1, `${w.id}: mote ${k} starts outside its region`)
    }
  })
})

test('the zoom reads as a magnification', () => {
  assert.equal(magnification(0), '×1.0')
  assert.equal(magnification(-1e-9), '×1.0')
  assert.equal(magnification(Math.log(0.5)), '×0.50')
  assert.equal(magnification(Math.log(24)), '×24')
  assert.equal(magnification(Math.log(3100)), '×3.1k')
  assert.equal(magnification(Math.log(8.6e8)), '×860M')
  assert.equal(magnification(Math.log(4.2e17)), '×420Q')
  assert.equal(magnification(Math.log(4e20)), '×4.0e20')
})

test('every world has a four-note chord', () => {
  for (const w of WORLDS) assert.equal(CHORDS[w.id]?.length, 4, `${w.id} has no chord`)
})

test('every project world has a case study that fits its layout', () => {
  for (const w of WORLDS) {
    const st = w.panel.story
    if (w.id === 'desk' || w.id === 'home') continue // the opening and the experience panel have none
    assert.ok(st, `${w.id} has no case study`)
    assert.equal(st.how.length, 3, `${w.id}: three steps`)
    assert.equal(st.stats.length, 3, `${w.id}: three numbers`)
    for (const t of st.stats) assert.ok(t.value.length <= 8, `${w.id}: ${t.value} is too long for its tile`)
  }
})
