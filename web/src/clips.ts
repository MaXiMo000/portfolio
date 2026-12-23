// Short muted loops that play over parts of some plates (the screens): a video for each theme, whose
// frames are copied into a texture as they come.
import type { Rect } from './camera.ts'
import type { Clip as ClipSource } from './worlds.ts'

const FPS = 30 // the loops' frame rate: a texture is uploaded once per frame of video, not per frame drawn
const FEATHER = 3 // they fade into their still over this many of their pixels (each carries a few of the plate's around its screen)

/** A loop playing over part of a plate: a muted video per theme, uploaded as each new frame arrives. */
export interface Clip {
  rect: Rect
  src: (string | undefined)[] // by theme
  video: (HTMLVideoElement | null)[]
  gl: (WebGLTexture | null)[]
  ready: boolean[] // by theme: whether the video has shown a frame, as copying one sooner can hold up the page until it is decoded
  frame: number[] // by theme: the video frame the texture holds, -1 before the first
  since: number[] // by theme: when it began to show (performance.now()), -1 before
  texels: number[]
  feather: number // in texture uv
  seen: number // when it was last drawn
  again: number // from when on it may be played again (performance.now())
}

export function clipOf({ rect, src }: ClipSource): Clip {
  return {
    rect, src: [src.day, src.night],
    video: [null, null], gl: [null, null], ready: [false, false], frame: [-1, -1], since: [-1, -1], texels: [0, 0], feather: 0, seen: -Infinity, again: 0,
  }
}

/** Starts a plate's loop for a theme, in step with the other theme's if that plays. */
export function startClip(c: Clip, th: number) {
  const src = c.src[th]
  if (!src) return null
  const v = document.createElement('video')
  v.defaultMuted = v.muted = v.loop = v.playsInline = true // muted as an attribute too, which inline autoplay checks
  v.preload = 'auto'
  v.src = src
  const other = c.video[1 - th]
  if (other) v.currentTime = other.currentTime
  c.ready[th] = !('requestVideoFrameCallback' in v) // an older browser cannot tell
  v.requestVideoFrameCallback?.(() => { c.ready[th] = true })
  c.video[th] = v
  return v
}

/** Lets go of a loop's video and texture for a theme. */
export function stopClip(gl: WebGL2RenderingContext, c: Clip, th: number) {
  const v = c.video[th]
  if (v) {
    v.pause()
    v.removeAttribute('src')
    v.load() // drops the decoder and its buffers
  }
  gl.deleteTexture(c.gl[th])
  c.video[th] = c.gl[th] = null
  c.ready[th] = false
  c.frame[th] = c.since[th] = -1
  c.texels[th] = 0
}

/** Copies a loop's newest frame into its texture, once per new frame. */
export function uploadFrame(gl: WebGL2RenderingContext, c: Clip, th: number, v: HTMLVideoElement) {
  const frame = Math.floor(v.currentTime * FPS)
  if (!c.ready[th] || v.readyState < v.HAVE_CURRENT_DATA || frame === c.frame[th]) return
  const tex = (c.gl[th] ??= gl.createTexture())
  gl.bindTexture(gl.TEXTURE_2D, tex)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, v)
  gl.generateMipmap(gl.TEXTURE_2D) // the focus blur reads coarser levels
  if (c.frame[th] < 0) {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  }
  c.frame[th] = frame
  c.texels[th] = v.videoWidth * v.videoHeight
  c.feather = FEATHER / Math.max(v.videoWidth, v.videoHeight)
}
