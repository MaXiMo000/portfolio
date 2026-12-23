// Rendered worlds: each one's manifest (written by the Blender plate pipeline) describes its
// layers, their depth maps and their images for each theme; the images live in /worlds/<id>/.
// Images are decoded only while their textures are painted, then let go. Decoding and drawing
// happen in a worker (see compose.ts) wherever the browser can draw there.
import type { Span } from './camera.ts'
import { createComposer, readDepth, type Box, type Depth, type Job, type Pixels, type Reply, type Request } from './compose.ts'
import { free } from './textures.ts'
import type { Layer, Portal, Theme } from './worlds.ts'

interface Image { src: string; rect: Box }
/** A door: an opening besides the portal, named so the worlds can say where it leads. */
export interface Door { name: string; portal: Portal }

export interface Manifest {
  portal: Portal
  doors?: (Portal & { name: string })[]
  layers: {
    name: string
    z: number
    span: [number, number]
    depth: { src: string; near: number; far: number } | null
    images: Partial<Record<Theme, Image[]>>
    clips?: { rect: Box; src: Partial<Record<Theme, string>> }[]
  }[]
}

/** Decodes and paints plate images: in a worker where it can, on this thread otherwise. */
interface Backend {
  preload(urls: string[]): void
  load(urls: string[]): Promise<[string, number][]>
  unload(urls: string[]): void
  paint(job: Job): Promise<Pixels>
  depth(url: string): Promise<Depth>
}

/** Paints on this thread, through one canvas that each paint reuses. */
function here(): Backend {
  const canvas = document.createElement('canvas')
  const c = createComposer((w, h) => Object.assign(canvas, { width: w, height: h })) // resizing also clears it
  return { preload: c.preload, load: c.load, unload: c.unload, paint: async (job) => ({ w: job.w, h: job.h, strips: [c.paint(job)] }), depth: readDepth }
}

/** Paints in a worker; if the worker cannot run, everything it was asked fails and painting moves here. */
function worker(): Backend {
  const w = new Worker(new URL('./paint.worker.ts', import.meta.url), { type: 'module' })
  const pending = new Map<number, { resolve: (v: never) => void; reject: (e: Error) => void }>()
  let next = 0
  w.onmessage = ({ data: r }: MessageEvent<Reply>) => {
    const p = pending.get(r.id)
    pending.delete(r.id)
    if (r.error === undefined) p?.resolve(r.result as never)
    else p?.reject(new Error(r.error))
  }
  w.onerror = () => {
    painter = here()
    for (const p of pending.values()) p.reject(new Error('the paint worker stopped'))
    pending.clear()
  }
  const ask = <T>(m: Request & { id: number }) => new Promise<T>((resolve, reject) => {
    pending.set(m.id, { resolve, reject })
    w.postMessage(m)
  })
  return {
    preload: (urls) => w.postMessage({ op: 'preload', urls } satisfies Request),
    load: (urls) => ask({ op: 'load', id: next++, urls }),
    unload: (urls) => w.postMessage({ op: 'unload', urls } satisfies Request),
    paint: (job) => ask({ op: 'paint', id: next++, job }),
    depth: (url) => ask({ op: 'depth', id: next++, url }),
  }
}

let painter: Backend | null = null // made on first use, so the worlds' data also loads where there is no page (the build, tests)
const paints = () => (painter ??= typeof OffscreenCanvas === 'function' && typeof Worker === 'function' ? worker() : here())
const heights = new Map<string, number>() // of every image decoded so far, for how sharp a texture can be
const depths = new Map<string, Depth>()

// Every plate ships as WebP and as a smaller AVIF; the AVIF is used wherever it decodes.
let avif = false
// A 1×1 AVIF with alpha, as the plates have.
const PROBE = 'AAAAHGZ0eXBhdmlmAAAAAG1pZjFhdmlmbWlhZgAAAXBtZXRhAAAAAAAAACFoZGxyAAAAAAAAAABwaWN0AAAAAAAAAAAAAAAAAAAAADRpbG9jAAAAAERAAAIAAQAAAAABlAABAAAAAAAAAB4AAgAAAAABsgABAAAAAAAAABAAAAA4aWluZgAAAAAAAgAAABVpbmZlAgAAAAABAABhdjAxAAAAABVpbmZlAgAAAAACAABhdjAxAAAAAA5waXRtAAAAAAABAAAAr2lwcnAAAACKaXBjbwAAAAxhdjFDgSACAAAAABRpc3BlAAAAAAAAAAEAAAABAAAAEHBpeGkAAAAAAwgICAAAAAxhdjFDgQAcAAAAAA5waXhpAAAAAAEIAAAAOGF1eEMAAAAAdXJuOm1wZWc6bXBlZ0I6Y2ljcDpzeXN0ZW1zOmF1eGlsaWFyeTphbHBoYQAAAAAdaXBtYQAAAAAAAAACAAEDgQIDAAIEhAIFhgAAABppcmVmAAAAAAAAAA5hdXhsAAIAAQABAAAANm1kYXQSAAoHOAAG0BDQaTIRGUJjBMAANAAAAJBAyRxhQr4SAAoEGAAOVTIGGAAAARAP'

let detail = true

/** Whether plates load their sharper crops; set once, before any plate loads. */
export function setDetail(on: boolean) {
  detail = on
}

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

/** The opening a close-up crop is around, from its file name: `night/room.window.x3.webp` the window, `night/tv.x3.webp` the portal; '' for a whole plate. */
const around = (src: string) => {
  const crop = /(?:\.([a-z-]+))?\.x[\d.]+\.webp$/.exec(src)
  return crop ? crop[1] ?? 'portal' : ''
}

/** The rect that holds every one of these images. */
function drawnRect(images: Image[]) {
  const x = Math.min(...images.map((i) => i.rect[0])), y = Math.min(...images.map((i) => i.rect[1]))
  return { x, y, w: Math.max(...images.map((i) => i.rect[0] + i.rect[2])) - x, h: Math.max(...images.map((i) => i.rect[1] + i.rect[3])) - y }
}

declare const __PRINTS__: Record<string, string> | undefined // each world's fingerprint, set by the build (vite.config.ts)
const prints = typeof __PRINTS__ === 'undefined' ? {} : __PRINTS__

/** A world's layers, portal and doors from its manifest. A theme that is not rendered yet borrows the other's images. */
export function scene(id: string, m: Manifest): { layers: Layer[]; portal: Portal; doors: Door[] } {
  const print = prints[id] ? `?v=${prints[id]}` : ''
  const file = (src: string) => `/worlds/${id}/${src}${print}`
  const url = (src: string) => file(avif ? src.replace(/\.webp$/, '.avif') : src)
  const layers = m.layers.map((l): Layer => {
    const pick = (theme: Theme) => {
      const list = l.images[theme] ?? l.images.night ?? l.images.day ?? []
      return detail ? list : list.slice(0, 1) // the base render alone, without its sharper crops
    }
    return {
      z: l.z,
      span: l.span as Span,
      depth: l.depth ? { url: file(l.depth.src), near: l.depth.near, far: l.depth.far } : undefined,
      images: (theme, crops) => pick(theme).filter((i) => ['', crops].includes(around(i.src))).map((i) => url(i.src)),
      drawn: drawnRect(Object.values(l.images).flatMap((list) => list?.slice(0, 1) ?? [])),
      clips: l.clips?.map(({ rect: [x, y, w, h], src }) => ({ rect: { x, y, w, h }, src: { day: src.day && file(src.day), night: src.night && file(src.night) } })),
      density(r, theme) {
        let best = 0
        for (const im of pick(theme)) {
          const b = heights.get(url(im.src)), [x, y, w, h] = im.rect
          if (b && x < r.x + r.w && x + w > r.x && y < r.y + r.h && y + h > r.y) best = Math.max(best, b / h)
        }
        return best || Infinity
      },
      paint: (r, w, h, theme, fast) => paints().paint({ images: pick(theme).map((im) => ({ url: url(im.src), rect: im.rect })), r, w, h, fast }),
    }
  })
  return { layers, portal: m.portal, doors: (m.doors ?? []).map(({ name, ...portal }) => ({ name, portal })) }
}

const urlsOf = (layers: Layer[], theme: Theme, crops: string) => layers.flatMap((l) => l.images?.(theme, crops) ?? [])

/** Decodes what these layers draw for a theme, with the crops around the opening named `crops` ('' for none), and the depth maps of the `shapeless` ones. */
export async function load(layers: Layer[], theme: Theme, crops: string, shapeless: Layer[]) {
  const [images] = await Promise.all([paints().load(urlsOf(layers, theme, crops)), loadDepths(shapeless)])
  for (const [u, h] of images) heights.set(u, h)
}

/** Starts fetching what these layers draw for a theme and their depth maps now, for the first load() to take. */
export function preload(layers: Layer[], theme: Theme, crops: string) {
  loadDepths(layers, readDepth).catch(() => {}) // on this thread, while the worker still starts; a failure surfaces when a load takes them
  paints().preload(urlsOf(layers, theme, crops))
}

/** Lets go of what these layers draw for a theme: once it is painted, or once a load() that failed or was left behind ends. */
export function unload(layers: Layer[], theme: Theme, crops: string) {
  paints().unload(urlsOf(layers, theme, crops))
}

const depthLoads = new Map<string, Promise<void>>()

/** Decodes these layers' depth maps, each held until it is taken or dropped. */
async function loadDepths(layers: Layer[], read = paints().depth) {
  await Promise.all(layers.flatMap((l) => (l.depth ? [l.depth.url] : [])).map((u) => {
    let loading = depthLoads.get(u)
    if (!loading) {
      loading = read(u).then((d) => {
        if (depthLoads.get(u) === loading) depths.set(u, d)
        else close(d) // dropped meanwhile
      })
      depthLoads.set(u, loading)
      loading.catch(() => depthLoads.delete(u)) // fetched afresh on the retry
    }
    return loading
  }))
}

function close({ map, mesh }: Depth) {
  free(map)
  free(mesh)
}

/** Hands over a loaded depth map, for the caller to upload; it is fetched afresh when it is next needed. */
export function takeDepth(url: string) {
  const map = depths.get(url)
  depths.delete(url)
  depthLoads.delete(url)
  return map
}

/** Lets go of these layers' depth maps that no one has taken. */
export function dropDepths(layers: Layer[]) {
  for (const { depth } of layers) {
    const held = depth && takeDepth(depth.url)
    if (held) close(held)
  }
}
