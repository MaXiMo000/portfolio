// Decodes plate images and composes them into texture pixels: a plate's base render, then its
// sharper crops. It runs in a worker where the browser can draw there (paint.worker.ts), so neither
// decoding nor drawing ever holds up a frame; elsewhere it runs on the page's own thread. What it
// makes is cut into strips, so that uploading it need not hold one up either (see textures.ts).
import type { Rect } from './camera.ts'
import { GRID } from './shader.ts'

const STRIP = 2 ** 19 // texels in a strip, at most

export type Box = [number, number, number, number] // x, y, width, height in plate uv
/** An image and where it lies on its plate. */
export interface Placed { url: string; rect: Box }
/**
 * One texture to paint: the `r` part of a plate, `w` by `h` texels, from its images, base first. While
 * nothing on screen moves, the GPU may draw it (`fast`); it would be late with the frames it draws meanwhile.
 */
export interface Job { images: Placed[]; r: Rect; w: number; h: number; fast: boolean }
/** A texture's pixels, in strips from the top down, each as wide as it is. */
export interface Pixels { w: number; h: number; strips: (ImageBitmap | HTMLCanvasElement)[] }
/** A depth map and the points of its mesh (see shader.ts). */
export interface Depth { map: Pixels; mesh: Pixels }

type Canvas = OffscreenCanvas | HTMLCanvasElement
type Context = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D

async function download(url: string) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url}: ${response.status}`)
  return response.blob()
}

/** Cuts `h` rows of a picture, from row `y` down and `w` wide, into strips. */
export async function cut(picture: ImageBitmap | OffscreenCanvas, y: number, w: number, h: number, options?: ImageBitmapOptions): Promise<Pixels> {
  const rows = Math.max(1, Math.floor(STRIP / w)), strips: Promise<ImageBitmap>[] = []
  for (let at = 0; at < h; at += rows) strips.push(createImageBitmap(picture, 0, y + at, w, Math.min(rows, h - at), options))
  return { w, h, strips: await Promise.all(strips) }
}

/** Fetches and decodes a depth map; it is data, so it skips colour management. */
export async function readDepth(url: string): Promise<Depth> {
  const raw: ImageBitmapOptions = { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }
  const image = await createImageBitmap(await download(url), raw), { width, height } = image
  const rows = Math.ceil((height - 1) / (GRID + 1)) // the mesh's points come below it, one row for every GRID of its own
  const depth = { map: await cut(image, 0, width, height - rows, raw), mesh: await cut(image, height - rows, Math.ceil(width / GRID), rows, raw) }
  image.close()
  return depth
}

/**
 * Holds decoded images by url, each for as long as some load still holds it (every load is matched
 * by an unload, even one that failed); `canvasOf` makes (or reuses) the canvas a texture is drawn into.
 */
export function createComposer<C extends Canvas>(canvasOf: (w: number, h: number) => C) {
  const bitmaps = new Map<string, ImageBitmap>()
  const decoding = new Map<string, Promise<ImageBitmap>>() // shared by loads that overlap
  const holds = new Map<string, number>()
  const early = new Map<string, Promise<Blob>>() // fetches started before the first load asks for them

  function decode(url: string) {
    let bitmap = decoding.get(url)
    if (!bitmap) {
      const blob = early.get(url) ?? download(url) // an early fetch serves one load; after a failure the next fetches afresh
      early.delete(url)
      bitmap = blob.then((b) => createImageBitmap(b))
      decoding.set(url, bitmap)
      bitmap.then((b) => (holds.get(url) ? bitmaps.set(url, b) : b.close()), () => {}).finally(() => decoding.delete(url))
    }
    return bitmap
  }

  return {
    /** Starts fetching images now, for the first load to take. */
    preload(urls: string[]) {
      for (const u of urls) {
        const blob = download(u)
        blob.catch(() => {}) // a failure surfaces when a load takes it
        early.set(u, blob)
      }
    },
    /** Decodes every url not held yet and returns each one's height; throws if any fails. */
    async load(urls: string[]): Promise<[string, number][]> {
      for (const u of urls) holds.set(u, (holds.get(u) ?? 0) + 1)
      const results = await Promise.allSettled(urls.map((u) => bitmaps.get(u) ?? decode(u)))
      const failed = results.find((r) => r.status === 'rejected')
      if (failed) throw failed.reason
      return results.map((r, k) => [urls[k], (r as PromiseFulfilledResult<ImageBitmap>).value.height])
    },
    /** Lets go of one load's hold on these images. */
    unload(urls: string[]) {
      for (const u of urls) {
        const left = (holds.get(u) ?? 1) - 1
        if (left > 0) {
          holds.set(u, left)
          continue
        }
        holds.delete(u)
        bitmaps.get(u)?.close()
        bitmaps.delete(u)
      }
    },
    paint({ images, r, w, h, fast }: Job): C {
      const base = bitmaps.get(images[0].url)
      if (!base) throw new Error(`${images[0].url} is not loaded`)
      const canvas = canvasOf(w, h)
      const g = canvas.getContext('2d', { willReadFrequently: !fast }) as Context
      g.imageSmoothingQuality = 'high' // plates are often drawn smaller than their images
      const W = w / r.w, H = h / r.h // texels per plate width and height
      images.forEach((im, k) => {
        const b = k ? bitmaps.get(im.url) : base
        const [x, y, bw, bh] = im.rect, left = (x - r.x) * W, top = (y - r.y) * H, right = left + bw * W, bottom = top + bh * H
        // a sharper crop only helps once the texture holds more texels than the base image has there
        if (!b || (k && W * bw <= (base.width / images[0].rect[2]) * bw)) return
        if (k) { // a crop replaces what is under it, so glass is not drawn twice, except in the texels it only partly covers
          const x0 = Math.ceil(left), y0 = Math.ceil(top)
          g.clearRect(x0, y0, Math.floor(right) - x0, Math.floor(bottom) - y0)
        }
        g.drawImage(b, left, top, right - left, bottom - top)
      })
      return canvas
    },
  }
}

/** What the page asks of the worker, and what it answers. */
export type Request =
  | { op: 'preload'; urls: string[] }
  | { op: 'unload'; urls: string[] }
  | { op: 'load'; id: number; urls: string[] }
  | { op: 'paint'; id: number; job: Job }
  | { op: 'depth'; id: number; url: string }
export type Reply = { id: number; result?: [string, number][] | Pixels | Depth; error?: string }
