// Decodes and composes plate textures off the page's thread; each painted texture goes back as an
// ImageBitmap, which the page uploads to the GPU without drawing it again.
import { createComposer, type Reply, type Request } from './compose.ts'

const composer = createComposer((w, h) => new OffscreenCanvas(w, h))
const scope = self as unknown as {
  onmessage: (e: MessageEvent<Request>) => void
  postMessage(reply: Reply, transfer?: Transferable[]): void
}

scope.onmessage = async ({ data: m }) => {
  if (m.op === 'preload') return composer.preload(m.urls)
  if (m.op === 'unload') return composer.unload(m.urls)
  try {
    if (m.op === 'load') return scope.postMessage({ id: m.id, result: await composer.load(m.urls) })
    const canvas = composer.paint(m.job)
    const bitmap = await createImageBitmap(canvas) // not transferToImageBitmap(): Safari uploads what that makes with its alpha divided out
    canvas.width = canvas.height = 0 // its memory goes at once
    scope.postMessage({ id: m.id, result: bitmap }, [bitmap])
  } catch (e) {
    scope.postMessage({ id: m.id, error: String(e) })
  }
}
