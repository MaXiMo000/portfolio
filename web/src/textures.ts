// Paints a plate, or a part of one, into a GPU texture. Every plate is painted through one canvas.
import type { Rect } from './camera.ts'
import type { Painter, Theme } from './worlds.ts'

let canvas: HTMLCanvasElement | undefined

/**
 * Paints the `r` part of a plate `aspect` times wider than tall at `density` texels per plate
 * height, scaled down to at most `max` texels on a side. Returns the texel count.
 */
export function paintTexture(gl: WebGL2RenderingContext, tex: WebGLTexture, paint: Painter, theme: Theme, r: Rect, density: number, max: number, aspect: number) {
  canvas ??= document.createElement('canvas')
  const k = Math.min(1, max / (Math.max(r.w * aspect, r.h) * density))
  const w = Math.max(1, Math.round(r.w * aspect * density * k))
  const h = Math.max(1, Math.round(r.h * density * k))
  canvas.width = w // also clears the canvas and resets its state
  canvas.height = h
  const g = canvas.getContext('2d')!
  g.imageSmoothingQuality = 'high' // plates are often drawn smaller than their images
  const W = w / r.w, H = h / r.h
  g.setTransform(1, 0, 0, 1, -r.x * W, -r.y * H)
  paint(g, W, H, theme)

  gl.bindTexture(gl.TEXTURE_2D, tex)
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, canvas)
  canvas.width = canvas.height = 0 // let go of its pixels until the next paint
  gl.generateMipmap(gl.TEXTURE_2D)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  return w * h
}
