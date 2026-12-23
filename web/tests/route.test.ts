// The worlds' links and the path the view follows through them.
import assert from 'node:assert/strict'
import test from 'node:test'
import { createRoute } from '../src/route.ts'
import { connect, countOf, type Portal } from '../src/worlds.ts'

const P: Portal = { layer: 0, z: 1, cx: 0.5, cy: 0.5, hw: 0.1, hh: 0.1, r: 0, shape: 'rect' }
const door = (name: string) => ({ name, portal: P })
// a ring a → b → c → a; b has a door into pocket p, whose portal leads to c; c has a door across to a
const entry = (id: string, more: object = {}) => ({ id, portal: P, doors: [], ...more }) as never
const graph = () => connect([
  entry('a'),
  entry('b', { doors: [door('hatch')], opens: { hatch: 'p' } }),
  entry('c', { doors: [door('window')], opens: { window: 'a' } }),
  entry('p', { host: 'b', to: 'c' }),
])

test('worlds link into a ring, doors lead off it, and every world has a way back in', () => {
  const [a, b, c, p] = graph()
  assert.deepEqual(a.exits.map((x) => x.to), [1])
  assert.deepEqual(b.exits.map((x) => [x.name, x.to]), [['portal', 2], ['hatch', 3]])
  assert.deepEqual(c.exits.map((x) => [x.name, x.to]), [['portal', 0], ['window', 0]])
  assert.deepEqual(p.exits.map((x) => x.to), [2], 'a pocket leads where it says')
  assert.deepEqual([a.parent, b.parent, c.parent, p.parent], [[2, 0], [0, 0], [1, 0], [1, 1]])
  assert.ok(p.pocket && !a.pocket)
})

test('main worlds are counted along the ring, pocket worlds inside their host', () => {
  const worlds = graph()
  assert.deepEqual(worlds.map((_, i) => countOf(worlds, i)), ['01 / 03', '02 / 03', '03 / 03', '02.1'])
})

test('links that go nowhere are refused', () => {
  assert.throws(() => connect([entry('a', { opens: { hatch: 'b' } })]), /no door called hatch/)
  assert.throws(() => connect([entry('a', { doors: [door('hatch')], opens: { hatch: 'zzz' } })]), /not a world/)
  assert.throws(() => connect([entry('a'), entry('p', { host: 'a' })]), /no way into p/)
})

test('the path follows the ring both ways, endlessly', () => {
  const r = createRoute(graph(), 0)
  assert.deepEqual([-4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6].map((k) => r.world(k)), [2, 0, 1, 2, 0, 1, 2, 0, 1, 2, 0])
  assert.equal(r.exit(1), 0)
})

test('a door branches the path, and zooming back out retraces it', () => {
  const r = createRoute(graph(), 0)
  r.world(5) // walked on ahead once
  r.branch(1, 1) // at b, through the hatch
  assert.deepEqual([0, 1, 2, 3, 4].map((k) => r.world(k)), [0, 1, 3, 2, 0], 'a, b, the pocket, then on through its portal to c and round')
  assert.deepEqual([0, 1, 2, 3].map((k) => r.exit(k)), [0, 1, 0, 0])
  assert.deepEqual([3, 2, 1, 0, -1].map((k) => r.world(k)), [2, 3, 1, 0, 2], 'back out the way it came: c, the pocket, b, a')
  r.branch(1, 1)
  assert.equal(r.world(3), 2, 'taking the same door again keeps the path ahead')
})

test('a path that starts inside a pocket zooms out through its host', () => {
  assert.equal(createRoute(graph(), 3).exit(-1), 1, 'out of the pocket through the door it opens from')
  const r = createRoute(graph(), 3)
  assert.deepEqual([-2, -1, 0, 1].map((k) => r.world(k)), [0, 1, 3, 2])
})

test('a world next to this one is reached along the path, any other is not', () => {
  const r = createRoute(graph(), 0)
  r.branch(1, 1) // a, b, the pocket, c
  assert.deepEqual(r.way(2, 3, -1, 2), { k: 2, exit: -1 }, 'the pocket itself')
  assert.deepEqual(r.way(2, 1, -1, 2), { k: 1, exit: -1 }, 'back to b')
  assert.deepEqual(r.way(2, 2, -1, 2), { k: 3, exit: -1 }, 'on to c')
  assert.equal(r.way(2, 0, -1, 2), null, 'nothing in the pocket leads to a')
  assert.deepEqual(r.way(1, 2, -1, 1), { k: 2, exit: 0 }, 'the opening that leads there')
  assert.deepEqual(r.way(3, 0, 1, 3), { k: 4, exit: 1 }, 'or the very one that was chosen')
})

test('no way leads off the path short of the world on screen, which would change under the view', () => {
  const r = createRoute(graph(), 0)
  r.branch(1, 1) // a, b, the pocket, c
  assert.equal(r.way(1, 2, -1, 2), null, 'on the way out of the pocket to b, whose portal leads to c')
  assert.deepEqual(r.way(1, 3, -1, 2), { k: 2, exit: -1 }, 'the pocket again: back in')
  assert.deepEqual(r.way(0, 3, -1, 2), { k: 2, exit: -1 }, 'from further out, too')
  assert.deepEqual([0, 1, 2, 3].map((k) => r.world(k)), [0, 1, 3, 2])
})

test('a world has no openings but its own', () => {
  const r = createRoute(graph(), 0)
  assert.throws(() => r.branch(0, 1))
  assert.deepEqual([0, 1, 2].map((k) => r.world(k)), [0, 1, 2], 'and the path stays as it was')
})

test('a warp starts the path afresh, at an index that is new to the view and of the other parity', () => {
  for (const at of [-4, 0, 1, 7]) {
    const r = createRoute(graph(), 0)
    r.world(at + 9)
    const k = r.restart(at, 2)
    assert.ok(k > at + 1 && (k - at) % 2, `from ${at} to ${k}`)
    assert.deepEqual([k - 1, k, k + 1].map((j) => r.world(j)), [1, 2, 0])
  }
})
