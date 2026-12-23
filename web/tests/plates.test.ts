// Which images a world loads: its plates, and the close-up crops around the one opening a dive needs.
import assert from 'node:assert/strict'
import test from 'node:test'
import { scene, type Manifest } from '../src/plates.ts'

const image = (src: string) => ({ src, rect: [0, 0, 1, 1] as [number, number, number, number] })
const opening = { layer: 0, z: 1, cx: 0.5, cy: 0.5, hw: 0.1, hh: 0.1, r: 0, shape: 'rect' as const }
const manifest: Manifest = {
  portal: { ...opening, layer: 1 },
  doors: [{ name: 'window', ...opening }, { name: 'back-door', ...opening }],
  layers: [
    { name: 'room', z: 1, span: [1, 1], depth: null, images: { night: ['night/room.webp', 'night/room.window.x3.webp', 'night/room.window.x1.3.webp', 'night/room.back-door.x3.webp'].map(image) } },
    { name: 'tv', z: 1, span: [1, 1], depth: null, images: { night: ['night/tv.webp', 'night/tv.x21.87.webp', 'night/tv.x1.3.webp'].map(image) } },
  ],
}

test('a world loads its plates and only the crops around the opening it needs', () => {
  const { layers, doors } = scene('w', manifest)
  const files = (crops: string) => layers.flatMap((l) => l.images!('night', crops)).map((u) => u.replace('/worlds/w/night/', ''))
  assert.deepEqual(doors.map((d) => d.name), ['window', 'back-door'])
  assert.deepEqual(files(''), ['room.webp', 'tv.webp'])
  assert.deepEqual(files('portal'), ['room.webp', 'tv.webp', 'tv.x21.87.webp', 'tv.x1.3.webp'])
  assert.deepEqual(files('window'), ['room.webp', 'room.window.x3.webp', 'room.window.x1.3.webp', 'tv.webp'])
  assert.deepEqual(files('back-door'), ['room.webp', 'room.back-door.x3.webp', 'tv.webp'])
})
