// Rendered worlds: each one's manifest (written by the Blender plate pipeline) describes its
// layers, their depth maps and their images for each theme; the images live in /worlds/<id>/.
// Images are decoded only while their textures are painted, then let go.
import type { Span } from './camera.ts'
import type { Layer, Portal, Theme } from './worlds.ts'

type Box = [number, number, number, number] // x, y, width, height in plate uv
interface Image { src: string; rect: Box }
export interface Manifest {
  portal: Portal
  layers: {
    name: string
    z: number
    span: [number, number]
    depth: { src: string; near: number; far: number; inverse?: boolean } | null
    images: Partial<Record<Theme, Image[]>>
    clips?: { rect: Box; src: Partial<Record<Theme, string>> }[]
  }[]
}

const bitmaps = new Map<string, ImageBitmap>()
const early = new Map<string, Promise<Blob>>() // plates fetched before the first load() asks for them

// Every plate ships as WebP and as a smaller AVIF; the AVIF is used wherever it decodes.
let avif = false
// A 1×1 AVIF with alpha, as the plates have.
const PROBE = 'AAAAHGZ0eXBhdmlmAAAAAG1pZjFhdmlmbWlhZgAAAXBtZXRhAAAAAAAAACFoZGxyAAAAAAAAAABwaWN0AAAAAAAAAAAAAAAAAAAAADRpbG9jAAAAAERAAAIAAQAAAAABlAABAAAAAAAAAB4AAgAAAAABsgABAAAAAAAAABAAAAA4aWluZgAAAAAAAgAAABVpbmZlAgAAAAABAABhdjAxAAAAABVpbmZlAgAAAAACAABhdjAxAAAAAA5waXRtAAAAAAABAAAAr2lwcnAAAACKaXBjbwAAAAxhdjFDgSACAAAAABRpc3BlAAAAAAAAAAEAAAABAAAAEHBpeGkAAAAAAwgICAAAAAxhdjFDgQAcAAAAAA5waXhpAAAAAAEIAAAAOGF1eEMAAAAAdXJuOm1wZWc6bXBlZ0I6Y2ljcDpzeXN0ZW1zOmF1eGlsaWFyeTphbHBoYQAAAAAdaXBtYQAAAAAAAAACAAEDgQIDAAIEhAIFhgAAABppcmVmAAAAAAAAAA5hdXhsAAIAAQABAAAANm1kYXQSAAoHOAAG0BDQaTIRGUJjBMAANAAAAJBAyRxhQr4SAAoEGAAOVTIGGAAAARAP'

/** Picks the plates' format; call once, before any plate loads. */
export async function pickFormat() {
  try {
    const bytes = Uint8Array.from(atob(PROBE), (c) => c.charCodeAt(0))
    ;(await createImageBitmap(new Blob([bytes], { type: 'image/avif' }))).close()
    avif = true
  } catch {
    avif = false
  }
}

async function download(url: string) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url}: ${response.status}`)
  return response.blob()
}

/** Fetches (or takes the early fetch of) and decodes an image; depth maps are data, so they skip colour management. */
async function fetchBitmap(url: string, data = false) {
  const blob = await (early.get(url) ?? download(url))
  return createImageBitmap(blob, data ? { colorSpaceConversion: 'none', premultiplyAlpha: 'none' } : {})
}

/** Decodes every url not held yet; if any fails, lets go of the rest and throws. */
async function fetchAll(urls: string[], data = false) {
  const wanted = urls.filter((u) => !bitmaps.has(u))
  const results = await Promise.allSettled(wanted.map((u) => fetchBitmap(u, data)))
  const failed = results.find((r) => r.status === 'rejected')
  if (failed) {
    for (const r of results) if (r.status === 'fulfilled') r.value.close()
    throw failed.reason
  }
  results.forEach((r, i) => bitmaps.set(wanted[i], (r as PromiseFulfilledResult<ImageBitmap>).value))
}

/** A world's layers and portal from its manifest. A theme that is not rendered yet borrows the other's images. */
export function scene(id: string, m: Manifest): { layers: Layer[]; portal: Portal } {
  const url = (src: string) => `/worlds/${id}/${avif ? src.replace(/\.webp$/, '.avif') : src}`
  const layers = m.layers.map((l): Layer => {
    const pick = (theme: Theme) => l.images[theme] ?? l.images.night ?? l.images.day ?? []
    return {
      z: l.z,
      span: l.span as Span,
      depth: l.depth ? { url: url(l.depth.src), near: l.depth.near, far: l.depth.far, inverse: l.depth.inverse } : undefined,
      images: (theme) => pick(theme).map((i) => url(i.src)),
      clips: l.clips?.map(({ rect: [x, y, w, h], src }) => ({ rect: { x, y, w, h }, src: { day: src.day && url(src.day), night: src.night && url(src.night) } })),
      density(r, theme) {
        let best = 0
        for (const im of pick(theme)) {
          const b = bitmaps.get(url(im.src)), [x, y, w, h] = im.rect
          if (b && x < r.x + r.w && x + w > r.x && y < r.y + r.h && y + h > r.y) best = Math.max(best, b.height / h)
        }
        return best || Infinity
      },
      paint(g, W, H, theme) {
        const list = pick(theme), base = bitmaps.get(url(list[0].src))
        if (!base) throw new Error(`${url(list[0].src)} is not loaded`)
        list.forEach((im, k) => {
          const b = k ? bitmaps.get(url(im.src)) : base
          const [x, y, w, h] = im.rect
          // a sharper crop only helps once the texture holds more texels than the base image has there
          if (!b || (k && W * w <= (base.width / list[0].rect[2]) * w)) return
          if (k) g.clearRect(x * W, y * H, w * W, h * H) // a crop replaces what is under it, so glass is not drawn twice
          g.drawImage(b, x * W, y * H, w * W, h * H)
        })
      },
    }
  })
  return { layers, portal: m.portal }
}

const urlsOf = (layers: Layer[], theme: Theme) => layers.flatMap((l) => l.images?.(theme) ?? [])

/** Decodes what these layers draw for a theme. */
export async function load(layers: Layer[], theme: Theme) {
  try {
    await fetchAll(urlsOf(layers, theme))
  } finally {
    early.clear() // early fetches serve the first load only; a failed one is fetched afresh on the retry
  }
}

/** Starts fetching what these layers draw for a theme now, for the first load() to take. */
export function preload(layers: Layer[], theme: Theme) {
  for (const u of urlsOf(layers, theme)) {
    const blob = download(u)
    blob.catch(() => {}) // a failure surfaces when load() takes it
    early.set(u, blob)
  }
}

/** Lets go of what these layers draw for a theme, once it is painted. */
export function unload(layers: Layer[], theme: Theme) {
  for (const u of urlsOf(layers, theme)) {
    bitmaps.get(u)?.close()
    bitmaps.delete(u)
  }
}

/** Decodes every depth map (they are small and every texture layout needs them). */
export async function loadDepths(layers: Layer[]) {
  await fetchAll(layers.flatMap((l) => (l.depth ? [l.depth.url] : [])), true)
}

/** A loaded depth map. */
export const depthImage = (url: string) => bitmaps.get(url)
