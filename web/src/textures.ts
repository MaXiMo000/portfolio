// Sizes plate textures and uploads their painted pixels (see compose.ts) to the GPU.
import type { Rect } from './camera.ts'

/**
 * Texels across and down for the `r` part of a plate `aspect` times wider than tall at `density`
 * texels per plate height, scaled down to at most `max` texels on a side.
 */
export function textureSize(r: Rect, density: number, max: number, aspect: number): [number, number] {
  const k = Math.min(1, max / (Math.max(r.w * aspect, r.h) * density))
  return [Math.max(1, Math.round(r.w * aspect * density * k)), Math.max(1, Math.round(r.h * density * k))]
}

/** Lets go of painted pixels. */
export function free(pixels: ImageBitmap | HTMLCanvasElement) {
  if ('close' in pixels) pixels.close()
  else pixels.width = pixels.height = 0
}

/** Uploads painted pixels into a texture, with mipmaps, then lets go of them. */
export function uploadTexture(gl: WebGL2RenderingContext, tex: WebGLTexture, pixels: ImageBitmap | HTMLCanvasElement) {
  gl.bindTexture(gl.TEXTURE_2D, tex)
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true) // for a canvas; an ImageBitmap from a canvas is premultiplied already
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
  free(pixels)
  gl.generateMipmap(gl.TEXTURE_2D)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
}
