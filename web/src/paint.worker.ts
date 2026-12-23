// Decodes and composes plate textures, and decodes depth maps, off the page's thread; their pixels go
// back as ImageBitmaps, which the page uploads to the GPU without drawing them again.
import { createComposer, cut, readDepth, type Pixels, type Reply, type Request } from './compose.ts'

const composer = createComposer((w, h) => new OffscreenCanvas(w, h))
const scope = self as unknown as {
  onmessage: (e: MessageEvent<Request>) => void
  postMessage(reply: Reply, transfer?: Transferable[]): void
}
const parts = (p: Pixels) => p.strips as ImageBitmap[]

scope.onmessage = async ({ data: m }) => {
  if (m.op === 'preload') return composer.preload(m.urls)
  if (m.op === 'unload') return composer.unload(m.urls)
  try {
    if (m.op === 'load') return scope.postMessage({ id: m.id, result: await composer.load(m.urls) })
    if (m.op === 'depth') {
      const depth = await readDepth(m.url)
      return scope.postMessage({ id: m.id, result: depth }, [...parts(depth.map), ...parts(depth.mesh)])
    }
    const canvas = composer.paint(m.job)
    const pixels = await cut(canvas, 0, canvas.width, canvas.height) // not transferToImageBitmap(): Safari uploads what that makes with its alpha divided out
    canvas.width = canvas.height = 0 // its memory goes at once
    scope.postMessage({ id: m.id, result: pixels }, parts(pixels))
  } catch (e) {
    scope.postMessage({ id: m.id, error: String(e) })
  }
}
