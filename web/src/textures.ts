// Sizes plate textures and uploads their painted pixels (see compose.ts) to the GPU, a few strips a
// frame, so that however large they are the view never waits for them.
import type { Rect } from './camera.ts'
import type { Pixels } from './compose.ts'

const COUNTS = 0.5 // ms each strip counts for on top of the time it takes here, as the GPU has work with it too

/**
 * Texels across and down for the `r` part of a plate `aspect` times wider than tall at `density`
 * texels per plate height, scaled down to at most `max` texels on a side.
 */
export function textureSize(r: Rect, density: number, max: number, aspect: number): [number, number] {
  const k = Math.min(1, max / (Math.max(r.w * aspect, r.h) * density))
  return [Math.max(1, Math.round(r.w * aspect * density * k)), Math.max(1, Math.round(r.h * density * k))]
}

/** Lets go of painted pixels. */
export function free({ strips }: Pixels) {
  for (const s of strips) {
    if ('close' in s) s.close()
    else s.width = s.height = 0
  }
}

let spent = 0 // ms that uploads have taken of the frame they are in

/**
 * Uploads pixels into a new texture, a plate's colours with mipmaps or a depth map's two channels
 * without, and lets go of them. It takes about `share()` ms of a frame at most, and gives up (null)
 * once the texture is not `wanted()` any more.
 */
export async function uploadTexture(gl: WebGL2RenderingContext, pixels: Pixels, depth: boolean, share: () => number, wanted: () => boolean) {
  const { w, h, strips } = pixels, tex = gl.createTexture()
  /** Does part of the work: in the next frame if uploads have had their share of this one. A page that is not on screen has no frames to hold up. */
  async function step(work: () => void) {
    if (spent >= share() && !document.hidden) {
      await new Promise(requestAnimationFrame)
      spent = 0
    }
    if (!wanted()) return
    const began = performance.now()
    gl.bindTexture(gl.TEXTURE_2D, tex) // frames are drawn in between
    work()
    spent += performance.now() - began + COUNTS
  }
  await step(() => {
    gl.texStorage2D(gl.TEXTURE_2D, depth ? 1 : Math.floor(Math.log2(Math.max(w, h))) + 1, depth ? gl.RG8 : gl.RGBA8, w, h)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, depth ? gl.LINEAR : gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  })
  let y = 0
  for (const strip of strips) {
    await step(() => {
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true) // for a canvas; an ImageBitmap from a canvas is premultiplied already
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y, depth ? gl.RG : gl.RGBA, gl.UNSIGNED_BYTE, strip)
    })
    y += strip.height
  }
  if (!depth) await step(() => gl.generateMipmap(gl.TEXTURE_2D))
  free(pixels)
  if (wanted()) return tex
  gl.deleteTexture(tex)
  return null
}
