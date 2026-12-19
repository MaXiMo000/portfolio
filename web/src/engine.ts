// WebGL2 compositor for the worlds. Each plate is a textured quad. A world's portal is a hole cut in
// its portal plate, and the next world is drawn through that hole under the stencil, recursively,
// until the hole is smaller than a pixel. Motes float in each world's air, and the whole frame goes
// to the screen through the lens (post.ts). Short muted loops play over parts of some plates (the
// screens). A frame depends on the scroll position, the clock (for the motes, grain and loops) and
// the scroll speed (for the zoom blur), and nothing else.
import {
  LOOK, TAN, cameraAt, diveCenter, diveProgress, geometries, lookWeight, nest, plateHeight, plateWidth, smooth, viewTan, visibleRect, wrap, zoomRate,
  type Aim, type Frame, type Geom, type Rect, type Span, type View,
} from './camera.ts'
import { createMotes, type MoteView } from './motes.ts'
import { depthImage } from './plates.ts'
import { createPost } from './post.ts'
import { free, textureSize, uploadTexture } from './textures.ts'
import type { Clip as ClipSource, Layer, Painter, Portal, Theme, World } from './worlds.ts'

const MAX_DEPTH = 6
const BLEED = 0.25 // base quads run this share of a plate past each edge, filled by the texture's edge pixels
const DETAIL = [3, 1.3] // sharper crops around a portal, in multiples of the opening's size, unless the portal lists its own
const FEATHER = 0.08 // detail crops fade out over this share of their size
const MAX_TEXTURE = 4096 // or the device's limit, if lower
const GRID: [number, number] = [96, 48] // cells of the mesh a shaped plate is drawn with
const NEAR = 1e-4 // nearest drawn depth, so geometry reaching past the camera is clipped
// Focus blur, as the blur circle of something infinitely far, in screen heights: a touch at rest, more mid-dive.
const BLUR_REST = 0.003
const BLUR_DIVE = 0.012
const MAX_BLUR = 4 // in mip levels
const MOTE_DEPTH = 2 // motes and loops are drawn this many portals deep; past that they are under a pixel
const CLIP_FPS = 30 // the loops' frame rate: a texture is uploaded once per frame of video, not per frame drawn
const CLIP_FADE = 400 // ms a loop takes to fade in over its still once it plays
const CLIP_IDLE = 1000 // ms a loop may go unseen before it pauses
const CLIP_FEATHER = 3 // loops fade into their still over this many of their pixels (each carries a few of the plate's around its screen)
// The lens, by day and by night: glow around light and the brightness where it starts, vignette, grain.
const LENS = { day: { bloom: 0.22, threshold: 0.82, vignette: 0.18, grain: 0.03 }, night: { bloom: 0.7, threshold: 0.6, vignette: 0.32, grain: 0.045 } }
const STREAK = 0.014 // zoom blur per unit of zoom speed (log-scale per second)
const MAX_STREAK = 0.12
const STREAK_TAPS = 12 // samples along the zoom blur
// Passing through a portal at speed, light floods in: within this much scroll of a handoff, at full
// strength from this zoom speed up.
const THRESHOLD = 0.045, THRESHOLD_SPEED = 2.5

// A plate's uv is a direction from its world's start camera; its depth map says how far along it
// the surface lies, so the mesh takes the scene's real shape and moves with true parallax.
const VS = `#version 300 es
in vec2 a_pos;
uniform vec4 u_quad;   // the quad on its plate, uv: min (xy) and max (zw)
uniform vec4 u_tex;    // the texture on its plate, uv: min (xy) and size (zw)
uniform vec3 u_org;    // the world's origin from the camera: across, up, and depth ahead
uniform float u_s;     // the world's scale
uniform vec2 u_ray;    // uv to direction: 2 tan(fov / 2) times the plate's span
uniform vec2 u_f;      // projection: 1 / tan of the half field of view, across and up
uniform vec2 u_shift;  // lens shift: where the view's centre lands, in NDC
uniform vec3 u_depth;  // depth (or, when z is 1, inverse depth) at 0 in the depth map, and its range (0 when flat)
uniform sampler2D u_d;
out vec2 v_uv;
out vec2 v_tc;
out float v_w;
out float v_near; // how far the camera still is from this point, as a share of its distance at the start view
void main() {
  v_uv = mix(u_quad.xy, u_quad.zw, a_pos);
  v_tc = (v_uv - u_tex.xy) / u_tex.zw;
  float s = u_depth.x + u_depth.y * textureLod(u_d, v_uv, 0.0).r;
  float d = u_depth.z > 0.5 ? 1.0 / s : s;
  vec2 p = vec2(v_uv.x - 0.5, 0.5 - v_uv.y) * u_ray * d;
  v_w = u_org.z + u_s * d;
  v_near = v_w / max(u_s * d, 1e-12);
  gl_Position = vec4(u_f * (u_org.xy + u_s * p) + u_shift * v_w, v_w - ${(2 * NEAR).toExponential()}, v_w);
}`

const FS = `#version 300 es
precision highp float;
in vec2 v_uv;
in vec2 v_tc;
in float v_w;
in float v_near;
uniform sampler2D u_a;   // current theme
uniform sampler2D u_b;   // previous theme, while crossfading
uniform float u_mix;     // share of u_b still showing
uniform int u_mode;      // 0 plain, 1 cut the portal open, 2 write the opening to the stencil only
uniform vec4 u_hole;     // opening centre (xy) and half size (zw), in plate heights
uniform float u_radius;  // corner radius in plate heights; negative for an ellipse
uniform float u_feather; // fade towards the texture's edges, in texture uv
uniform vec4 u_skip;     // plate uv (min, max) a sharper texture fully covers: drawn there, not here
uniform float u_alpha;
uniform float u_fade;    // 1 for foreground plates: each point fades as the camera reaches it, so none fills the screen
uniform float u_aspect;  // the plate's width over its height
uniform vec3 u_focus;    // focus distance, blur circle at infinity in pixels, largest blur in mip levels
out vec4 o;

// Signed distance to the opening's edge, negative inside. holeDistance() below mirrors it.
float hole(vec2 p) {
  vec2 q = p - u_hole.xy;
  if (u_radius < 0.0) {
    float k0 = length(q / u_hole.zw), k1 = length(q / (u_hole.zw * u_hole.zw));
    return k1 > 1e-6 ? k0 * (k0 - 1.0) / k1 : -min(u_hole.z, u_hole.w);
  }
  vec2 e = abs(q) - u_hole.zw + u_radius;
  return length(max(e, 0.0)) + min(max(e.x, e.y), 0.0) - u_radius;
}

void main() {
  float d = hole(vec2(v_uv.x * u_aspect, v_uv.y));
  float px = fwidth(d);
  if (u_mode == 2) {
    if (d > px) discard;
    o = vec4(0.0);
    return;
  }
  float blur = min(log2(1.0 + u_focus.y * abs(1.0 - u_focus.x / v_w)), u_focus.z);
  if (u_skip.z > u_skip.x && all(greaterThan(v_uv, u_skip.xy)) && all(lessThan(v_uv, u_skip.zw))) discard;
  vec4 c = texture(u_a, v_tc, blur);
  if (u_mix > 0.0) c = mix(c, texture(u_b, v_tc, blur), u_mix);
  if (u_mode == 1) c *= clamp(d / px + 0.5, 0.0, 1.0);
  if (u_feather > 0.0) {
    vec2 e = min(v_tc, 1.0 - v_tc);
    c *= smoothstep(0.0, u_feather, min(e.x, e.y));
  }
  o = c * u_alpha * mix(1.0, smoothstep(0.15, 0.4, v_near), u_fade);
}`

function holeDistance(p: Portal, aspect: number, x: number, y: number) {
  const qx = x - p.cx * aspect, qy = y - p.cy
  const hx = p.hw * aspect, hy = p.hh
  if (p.shape === 'ellipse') {
    const k0 = Math.hypot(qx / hx, qy / hy), k1 = Math.hypot(qx / (hx * hx), qy / (hy * hy))
    return k1 > 1e-6 ? (k0 * (k0 - 1)) / k1 : -Math.min(hx, hy)
  }
  const r = p.r * aspect, ex = Math.abs(qx) - hx + r, ey = Math.abs(qy) - hy + r
  return Math.hypot(Math.max(ex, 0), Math.max(ey, 0)) + Math.min(Math.max(ex, ey), 0) - r
}

type Quad = [number, number, number, number]
/** Which part of a plate a texture covers, and how sharp it is (texels per plate height). */
interface Cover { rect: Rect; quad: Quad; feather: number; density: number }
interface Texture {
  want: Cover // what the current layout asks for
  shown: (Cover | null)[] // by theme: what each theme's texture holds
  gl: (WebGLTexture | null)[] // by theme
  painted: number[] // by theme: the layout version it was painted for
  sharpness: number[] // by theme: the share of full detail it was painted at
  texels: number[]
}
/** A loop playing over part of a plate: a muted video per theme, uploaded as each new frame arrives. */
interface Clip {
  rect: Rect
  quad: Quad
  src: (string | undefined)[] // by theme
  video: (HTMLVideoElement | null)[]
  gl: (WebGLTexture | null)[]
  frame: number[] // by theme: the video frame the texture holds, -1 before the first
  since: number[] // by theme: when it began to show (performance.now()), -1 before
  texels: number[]
  feather: number // in texture uv
  seen: number // when it was last drawn
}
interface Plate {
  z: number // nearest depth
  far: number // furthest depth
  span: Span
  aspect: number
  depth: { url: string; at0: number; range: number; inverse: boolean; gl: WebGLTexture | null } | null
  density?: Layer['density']
  paint: Painter
  textures: Texture[]
  clips: Clip[]
}
interface Scene { plates: Plate[]; portal: number; mask: Quad; far: number; released: number[] } // released: by theme, how often its textures were freed

export interface Engine {
  /**
   * The canvas changed size (device pixels) or the panels moved; `aims` places each world's portal
   * on screen at its start view. Textures keep showing what they hold until they are painted again.
   */
  resize(width: number, height: number, aims?: Aim[]): void
  /** Decides what every texture must cover for the current size; they then count as stale. */
  layout(): void
  /** Whether world i has textures to paint for a theme at `sharpness` (1 is full detail, 0.5 half as many texels across). */
  stale(i: number, theme: Theme, sharpness: number): boolean
  /** Paints one of world i's stale textures for a theme; false once none is left (or the GPU context is lost). */
  paint(i: number, theme: Theme, sharpness: number): Promise<boolean>
  /** Frees world i's textures for a theme. */
  release(i: number, theme: Theme): void
  /** Draws scroll position u (in worlds; whole numbers are world starts). Unpainted plates are skipped. */
  render(u: number, lookX: number, lookY: number, fade: number, fx: Effects): void
  /** How far scroll position u has zoomed in since the first world's start view, as a log-scale. */
  zoomAt(u: number): number
  /** The share of world i's textures painted for a theme. */
  progress(i: number, theme: Theme): number
  /** Where the portal of the world on screen was in the last frame: centre and half size in NDC (y up). */
  portal(): PortalOnScreen
  /** How fast the last frame was zooming, as a log-scale per second. */
  speed(): number
  /** Shows a theme; render's `fade` is then the share of the old theme still showing. */
  setTheme(theme: Theme): void
  /** Renders u with no look or fade and returns the pixels, for checking seams. */
  snapshot(u: number): Uint8Array
  /** Estimated GPU memory held by textures, in MB. */
  memory(): number
}

/** What moves a frame besides the scroll position. */
export interface Effects {
  time: number // seconds, for the motes and grain; hold it still for a still frame
  live: boolean // loops play; when off, a started loop holds its frame and an unstarted one stays the still
  velocity: number // scroll speed, in worlds per second, for the zoom blur
  reveal: number // the opening iris: 0 dark, 1 fully open
  grain: boolean
  light: boolean // for a GPU that cannot keep up: no glow, a cheaper zoom blur and half the motes
  pointer: [number, number] // in NDC, for the motes to part around
  push: number // 0..1: how strongly the pointer parts them
}
const STILL: Effects = { time: 0, velocity: 0, reveal: 1, grain: false, light: false, pointer: [0, 0], push: 0, live: false }

export interface PortalOnScreen { x: number; y: number; rx: number; ry: number; ellipse: boolean }

const themeIndex = (t: Theme) => (t === 'night' ? 1 : 0)
const THEME_NAMES: Theme[] = ['day', 'night']
const mix = (a: number, b: number, k: number) => a + (b - a) * k

/** `restored` is called after a lost WebGL context comes back, with every texture to paint again. */
export function createEngine(canvas: HTMLCanvasElement, worlds: World[], theme: Theme, restored: () => void): Engine | null {
  const ctx = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false }) // the offscreen target has the stencil
  if (!ctx) return null
  const gl: WebGL2RenderingContext = ctx
  const n = worlds.length

  const scenes: Scene[] = worlds.map((w) => {
    const plates = w.layers.map((l): Plate => ({
      z: l.z,
      far: l.depth?.far ?? l.z,
      span: l.span,
      aspect: l.span[0] / l.span[1],
      depth: l.depth
        ? l.depth.inverse
          ? { url: l.depth.url, at0: 1 / l.depth.near, range: 1 / l.depth.far - 1 / l.depth.near, inverse: true, gl: null }
          : { url: l.depth.url, at0: l.depth.near, range: l.depth.far - l.depth.near, inverse: false, gl: null }
        : null,
      density: l.density,
      paint: l.paint,
      textures: [],
      clips: (l.clips ?? []).map(clipOf),
    }))
    const { cx, cy, hw, hh } = w.portal, m = 1.1 // the mask quad covers the opening and its soft edge
    return { plates, portal: w.portal.layer, mask: [cx - hw * m, cy - hh * m, cx + hw * m, cy + hh * m], far: Math.max(...plates.map((p) => p.far)), released: [0, 0] }
  })

  let loc: Record<string, WebGLUniformLocation | null> = {}
  let prog: WebGLProgram, vao: WebGLVertexArrayObject
  let flatDepth: WebGLTexture | null = null
  const post = createPost(gl), motes = createMotes(gl, worlds)
  const maxTexture = Math.min(MAX_TEXTURE, gl.getParameter(gl.MAX_TEXTURE_SIZE) as number)
  let width = 1, height = 1, aspect = 1, vt = TAN, version = 0
  let geoms: Geom[] = geometries(worlds, aspect)
  let loopZoom = 0 // log-scale zoomed through every world once
  let active = themeIndex(theme), previous = active, fade = 0, lost = false

  function init() {
    const shader = (type: number, src: string) => {
      const s = gl.createShader(type)!
      gl.shaderSource(s, src)
      gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) ?? 'shader')
      return s
    }
    prog = gl.createProgram()
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VS))
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FS))
    gl.bindAttribLocation(prog, 0, 'a_pos')
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(prog) ?? 'link')
    gl.useProgram(prog)
    loc = {}
    for (const name of ['quad', 'tex', 'org', 's', 'ray', 'f', 'shift', 'depth', 'd', 'a', 'b', 'mix', 'mode', 'hole', 'radius', 'feather', 'skip', 'alpha', 'fade', 'aspect', 'focus']) {
      loc[name] = gl.getUniformLocation(prog, `u_${name}`)
    }
    gl.uniform1i(loc.a, 0)
    gl.uniform1i(loc.b, 1)
    gl.uniform1i(loc.d, 2)

    // Two meshes over the unit square: a quad for flat plates, a grid for shaped ones.
    const [gx, gy] = GRID
    const verts = [0, 0, 1, 0, 0, 1, 1, 1]
    for (let j = 0; j <= gy; j++) for (let i = 0; i <= gx; i++) verts.push(i / gx, j / gy)
    const index: number[] = []
    for (let j = 0; j < gy; j++) {
      for (let i = 0; i < gx; i++) {
        const a = 4 + j * (gx + 1) + i, b = a + gx + 1
        index.push(a, a + 1, b, b, a + 1, b + 1)
      }
    }
    vao = gl.createVertexArray()!
    gl.bindVertexArray(vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(index), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)

    const depthTexture = (src: TexImageSource | null) => {
      const t = gl.createTexture()
      gl.bindTexture(gl.TEXTURE_2D, t)
      if (src) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, src)
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      return t
    }
    flatDepth = depthTexture(null)
    for (const sc of scenes) {
      for (const p of sc.plates) {
        if (!p.depth) continue
        const image = depthImage(p.depth.url)
        if (!image) throw new Error(`${p.depth.url} is not loaded`)
        p.depth.gl = depthTexture(image)
      }
    }
    gl.clearColor(0.043, 0.043, 0.063, 1)
    post.init()
    motes.init()
    for (const sc of scenes) {
      for (const p of sc.plates) {
        for (const t of p.textures) { t.gl = [null, null]; t.shown = [null, null]; t.painted = [-1, -1]; t.sharpness = [0, 0]; t.texels = [0, 0] }
        for (const c of p.clips) { c.gl = [null, null]; c.frame = [-1, -1]; c.texels = [0, 0] }
      }
    }
  }
  init()

  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true })
  canvas.addEventListener('webglcontextrestored', () => { lost = false; version++; init(); restored() })
  document.addEventListener('visibilitychange', () => { if (document.hidden) pauseClips(Infinity) })

  /** Decides which part of each plate every texture covers, and how sharp it must be, for this screen. */
  function layout() {
    version++
    scenes.forEach((sc, i) => {
      const portal = worlds[i].portal, g = geoms[i]
      sc.plates.forEach((p, j) => {
        const specs: { rect: Rect; density: number; feather: number }[] = [
          // a plate's height on screen at the start view, in device pixels
          { rect: visibleRect(geoms, i, p.z, p.span, aspect), density: (p.span[1] * height * TAN) / vt, feather: 0 },
        ]
        if (j === sc.portal) {
          for (const k of portal.detail ?? DETAIL) {
            const x0 = Math.max(0, portal.cx - portal.hw * k), x1 = Math.min(1, portal.cx + portal.hw * k)
            const y0 = Math.max(0, portal.cy - portal.hh * k), y1 = Math.min(1, portal.cy + portal.hh * k)
            const fill = Math.min((k * g.a) / (g.vt * aspect), (k * g.b) / g.vt) // camera distance at which the crop fills the screen
            specs.push({ rect: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, density: (plateHeight(portal.z, p.span) * height) / (2 * fill * g.vt), feather: FEATHER })
          }
        }
        specs.forEach(({ rect, density, feather }, k) => {
          const quad: Quad = k === 0 ? [-BLEED, -BLEED, 1 + BLEED, 1 + BLEED] : [rect.x, rect.y, rect.x + rect.w, rect.y + rect.h]
          const want = { rect, quad, feather, density }
          if (p.textures[k]) p.textures[k].want = want
          else p.textures[k] = { want, shown: [null, null], gl: [null, null], painted: [-1, -1], sharpness: [0, 0], texels: [0, 0] }
        })
      })
    })
  }

  const isStale = (t: Texture, th: number, sharpness: number) => t.painted[th] !== version || t.sharpness[th] !== sharpness

  /**
   * Paints one of world i's out-of-date textures for a theme; false once none is left. The pixels are
   * painted elsewhere (see compose.ts), so only their upload happens here, and a texture freed or a
   * context lost meanwhile drops them.
   */
  async function paintNext(i: number, th: number, sharpness: number) {
    if (lost) return false
    const sc = scenes[i]
    for (const p of sc.plates) {
      for (const t of p.textures) {
        if (!isStale(t, th, sharpness)) continue
        const want = t.want, at = version, released = sc.released[th], theme = THEME_NAMES[th]
        // no sharper than the images it is painted from (they are decoded while this runs)
        const density = Math.min(want.density * sharpness, p.density?.(want.rect, theme) ?? Infinity)
        const [w, h] = textureSize(want.rect, density, maxTexture, p.aspect)
        const pixels = await p.paint(want.rect, w, h, theme)
        if (lost || sc.released[th] !== released) {
          free(pixels)
          return !lost
        }
        uploadTexture(gl, (t.gl[th] ??= gl.createTexture()), pixels)
        t.texels[th] = w * h
        t.shown[th] = want
        t.painted[th] = at // if the layout changed meanwhile, it shows what it holds and is painted again
        t.sharpness[th] = sharpness
        return true
      }
    }
    return false
  }

  /** Frees world i's textures for one theme; they are painted again when needed. */
  function release(i: number, th: number) {
    scenes[i].released[th]++
    for (const p of scenes[i].plates) {
      for (const t of p.textures) {
        gl.deleteTexture(t.gl[th])
        t.gl[th] = null
        t.shown[th] = null
        t.painted[th] = -1
        t.sharpness[th] = 0
        t.texels[th] = 0
      }
      for (const c of p.clips) stopClip(c, th)
    }
  }

  /** Starts a plate's loop for a theme, in step with the other theme's if that plays. */
  function startClip(c: Clip, th: number) {
    const src = c.src[th]
    if (!src) return null
    const v = document.createElement('video')
    v.defaultMuted = v.muted = v.loop = v.playsInline = true // muted as an attribute too, which inline autoplay checks
    v.preload = 'auto'
    v.src = src
    const other = c.video[1 - th]
    if (other) v.currentTime = other.currentTime
    c.video[th] = v
    return v
  }

  /** Lets go of a loop's video and texture for a theme. */
  function stopClip(c: Clip, th: number) {
    const v = c.video[th]
    if (v) {
      v.pause()
      v.removeAttribute('src')
      v.load() // drops the decoder and its buffers
    }
    gl.deleteTexture(c.gl[th])
    c.video[th] = c.gl[th] = null
    c.frame[th] = c.since[th] = -1
    c.texels[th] = 0
  }

  /** Pauses every loop not drawn since `before` (performance.now()). */
  function pauseClips(before: number) {
    for (const sc of scenes) for (const p of sc.plates) for (const c of p.clips) {
      if (c.seen < before) for (const v of c.video) if (v && !v.paused) v.pause()
    }
  }

  /** Copies a loop's newest frame into its texture, once per new frame. */
  function upload(c: Clip, th: number, v: HTMLVideoElement) {
    const frame = Math.floor(v.currentTime * CLIP_FPS)
    if (v.readyState < v.HAVE_CURRENT_DATA || frame === c.frame[th]) return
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
    c.feather = CLIP_FEATHER / Math.max(v.videoWidth, v.videoHeight)
  }

  // Per-frame state, reused so that drawing allocates nothing.
  const cam: View = { x: 0, y: 0, z: 0, u: 0, v: 0 }
  const moteView: MoteView = {
    org: [0, 0, 0], s: 1, f: [1, 1], shift: [0, 0], focus: 1, blur: 0, px: 1, time: 0, mix: 0, life: 1,
    center: [0, 0], streak: 0, aspect: 1, pointer: [0, 0], push: 0, step: 1,
  }
  const onScreen: PortalOnScreen = { x: 0, y: 0, rx: 0, ry: 0, ellipse: false }
  let dive = 0, lastSpeed = 0 // the root world's dive progress, and how fast it zooms
  let live = false, now = 0 // whether loops play this frame, and its time (performance.now())
  const lens = { center: [0.5, 0.5] as [number, number], streak: 0, taps: STREAK_TAPS, fringe: 0, bloom: 0, threshold: 1, vignette: 0, grain: 0, seed: 0, reveal: 1, exposure: 1 }
  const frames: Frame[] = Array.from({ length: MAX_DEPTH + 1 }, () => ({ x: 0, y: 0, z: 0, s: 1 }))
  const xf = { sx: 0, sy: 0, ox: 0, oy: 0, w: 0 }

  /** Sets up drawing world frame F; false when all of it is behind the camera. */
  function enter(F: Frame, far: number) {
    gl.uniform3f(loc.org, F.x - cam.x, F.y - cam.y, cam.z - F.z)
    gl.uniform1f(loc.s, F.s)
    gl.uniform2f(loc.f, 1 / (vt * aspect), 1 / vt)
    gl.uniform2f(loc.shift, cam.u, cam.v)
    return cam.z - F.z + F.s * far > NEAR
  }

  /** Sets up drawing plate p, or only its plane at depth z (flat); false when it is all behind the camera. */
  function bindPlate(p: Plate, F: Frame, z?: number) {
    gl.uniform2f(loc.ray, 2 * TAN * p.span[0], 2 * TAN * p.span[1])
    gl.uniform1f(loc.aspect, p.aspect)
    gl.activeTexture(gl.TEXTURE2)
    if (z === undefined && p.depth) {
      gl.uniform3f(loc.depth, p.depth.at0, p.depth.range, p.depth.inverse ? 1 : 0)
      gl.bindTexture(gl.TEXTURE_2D, p.depth.gl)
    } else {
      gl.uniform3f(loc.depth, z ?? p.z, 0, 0)
      gl.bindTexture(gl.TEXTURE_2D, flatDepth)
    }
    return cam.z - F.z + F.s * (z ?? p.far) > NEAR
  }

  /** The plane of plate p at depth z, seen from `cam`, as plate uv to clip space in xf. */
  function flat(p: Plate, F: Frame, z: number) {
    const w = plateWidth(z, p.span) * F.s, h = plateHeight(z, p.span) * F.s
    xf.w = cam.z - (F.z - F.s * z)
    const fx = 1 / (vt * aspect), fy = 1 / vt
    xf.sx = fx * w
    xf.ox = fx * (F.x - cam.x - 0.5 * w)
    xf.sy = -fy * h
    xf.oy = fy * (F.y - cam.y + 0.5 * h)
    xf.ox += cam.u * xf.w // the lens shift, in clip space
    xf.oy += cam.v * xf.w
    return xf.w > NEAR
  }

  /** Whether the inner part of a crop (inside its feather) covers the whole screen; xf must hold its plane. */
  function covers(r: Rect, feather: number) {
    const ix = r.w * feather, iy = r.h * feather
    return (xf.sx * (r.x + ix) + xf.ox) / xf.w <= -1 && (xf.sx * (r.x + r.w - ix) + xf.ox) / xf.w >= 1
      && (xf.sy * (r.y + iy) + xf.oy) / xf.w >= 1 && (xf.sy * (r.y + r.h - iy) + xf.oy) / xf.w <= -1
  }

  /** Whether the opening covers the whole screen with two pixels to spare; xf must hold the portal's plane. */
  function openingCovers(p: Portal, aspectOfPlate: number) {
    const px = (2 * xf.w) / (-xf.sy * height)
    for (let c = 0; c < 4; c++) {
      const u = ((c & 1 ? 1 : -1) * xf.w - xf.ox) / xf.sx, v = ((c & 2 ? 1 : -1) * xf.w - xf.oy) / xf.sy
      if (holeDistance(p, aspectOfPlate, u * aspectOfPlate, v) > -2 * px) return false
    }
    return true
  }

  function drawQuad(q: Quad, mode: number, shaped: boolean) {
    gl.uniform4f(loc.quad, q[0], q[1], q[2], q[3])
    gl.uniform1i(loc.mode, mode)
    if (shaped) gl.drawElements(gl.TRIANGLES, GRID[0] * GRID[1] * 6, gl.UNSIGNED_SHORT, 0)
    else gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }

  function drawTexture(t: Texture, mode: number, alpha: number, shaped: boolean) {
    const c = t.shown[active]!
    gl.uniform4f(loc.tex, c.rect.x, c.rect.y, c.rect.w, c.rect.h)
    gl.uniform1f(loc.feather, c.feather)
    gl.uniform1f(loc.alpha, alpha)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, t.gl[active])
    if (fade > 0) {
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, t.gl[previous] ?? t.gl[active])
    }
    drawQuad(c.quad, mode, shaped)
  }

  /** Draws a plate's loops over it, each once it has a frame (and, mid theme fade, the old theme's too). */
  function drawClips(p: Plate, mode: number, alpha: number) {
    for (const c of p.clips) {
      c.seen = now
      const v = c.video[active] ?? (live ? startClip(c, active) : null)
      if (!v) continue
      if (live && v.paused) v.play().catch(() => {}) // refused (a phone saving power, say): the still stays
      upload(c, active, v)
      const old = c.video[previous]
      if (fade > 0 && old) upload(c, previous, old)
      if (c.frame[active] < 0 || (fade > 0 && c.frame[previous] < 0)) continue
      if (c.since[active] < 0) c.since[active] = now
      gl.uniform4f(loc.tex, c.rect.x, c.rect.y, c.rect.w, c.rect.h)
      gl.uniform4f(loc.skip, 0, 0, 0, 0)
      gl.uniform1f(loc.feather, c.feather)
      gl.uniform1f(loc.alpha, alpha * smooth(0, CLIP_FADE, now - c.since[active]))
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, c.gl[active])
      if (fade > 0) {
        gl.activeTexture(gl.TEXTURE1)
        gl.bindTexture(gl.TEXTURE_2D, c.gl[previous])
      }
      drawQuad(c.quad, mode, p.depth !== null)
    }
  }

  function drawPlate(p: Plate, F: Frame, mode: number, zFocus: number, clips: boolean, alpha = 1) {
    if (!bindPlate(p, F)) return
    let first = 0 // skip coarser textures once a sharper one covers the screen (judged on its plane)
    if (p.textures.length > 1 && flat(p, F, zFocus)) {
      for (let k = p.textures.length - 1; k > 0; k--) {
        const c = p.textures[k].shown[active]
        if (c && covers(c.rect, c.feather)) { first = k; break }
      }
    }
    for (let k = first; k < p.textures.length; k++) {
      if (!p.textures[k].shown[active]) continue
      const s = p.textures[k + 1]?.shown[active] // the next sharper crop: its fully opaque middle is drawn by it alone
      if (s) {
        const fx = s.rect.w * s.feather, fy = s.rect.h * s.feather
        gl.uniform4f(loc.skip, s.rect.x + fx, s.rect.y + fy, s.rect.x + s.rect.w - fx, s.rect.y + s.rect.h - fy)
      } else gl.uniform4f(loc.skip, 0, 0, 0, 0)
      drawTexture(p.textures[k], mode, alpha, p.depth !== null)
    }
    if (clips && p.textures[0]?.shown[active]) drawClips(p, mode, alpha)
  }

  /** Draws world i's motes from..to (they are in depth order) and returns `to`. */
  function drawMotes(i: number, F: Frame, depth: number, from: number, to: number) {
    if (depth > MOTE_DEPTH || to <= from || !painted(i)) return to // no specks floating in a world still painting
    const v = moteView
    v.org[0] = F.x - cam.x
    v.org[1] = F.y - cam.y
    v.org[2] = cam.z - F.z
    v.s = F.s
    v.f[0] = 1 / (vt * aspect)
    v.f[1] = 1 / vt
    v.shift[0] = cam.u
    v.shift[1] = cam.v
    v.px = height / 2
    v.mix = fade
    v.life = depth === 0 ? 1 - smooth(0.88, 1, dive) : 1 // the root world's motes leave before its handoff
    motes.draw(i, from, to, v, THEME_NAMES[active], THEME_NAMES[previous])
    gl.useProgram(prog)
    gl.bindVertexArray(vao)
    return to
  }

  function setHole(i: number) {
    const p = worlds[i].portal, a = scenes[i].plates[p.layer].aspect
    gl.uniform4f(loc.hole, p.cx * a, p.cy, p.hw * a, p.hh)
    gl.uniform1f(loc.radius, p.shape === 'ellipse' ? -1 : p.r * a)
  }

  /** Whether every plate of world i shows something in the current theme. */
  function painted(i: number) {
    for (const p of scenes[i].plates) if (!p.textures[0]?.shown[active]) return false
    return true
  }

  function drawWorld(i: number, F: Frame, level: number, depth: number) {
    const sc = scenes[i], g = geoms[i], portal = sc.plates[sc.portal], next = wrap(i + 1, n), hole = worlds[i].portal
    if (!enter(F, sc.far)) return
    setHole(i)
    const clips = depth <= MOTE_DEPTH
    const holeDist = cam.z - (F.z - F.s * g.zp)
    // until the next world is painted, the portal stays shut and shows its own render (a lit screen, say)
    const open = depth < MAX_DEPTH && holeDist > 0 && (F.s * Math.max(g.a, g.b) * height) / (2 * vt * holeDist) > 0.5
      && painted(next)
    const covered = open && flat(portal, F, g.zp) && openingCovers(hole, portal.aspect) // nothing behind the portal shows

    if (!covered) {
      gl.stencilFunc(gl.EQUAL, level, 0xff)
      for (let j = 0; j < sc.portal; j++) drawPlate(sc.plates[j], F, 0, g.zp, clips)
      if (open && bindPlate(portal, F, g.zp)) {
        gl.colorMask(false, false, false, false)
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR)
        drawQuad(sc.mask, 2, false)
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP)
        gl.colorMask(true, true, true, true)
      }
    }
    if (open) {
      drawWorld(next, nest(F, g, geoms[next], frames[depth + 1]), covered ? level : level + 1, depth + 1)
      enter(F, sc.far)
      setHole(i)
    }
    gl.stencilFunc(gl.LEQUAL, level, 0xff)
    if (!covered) drawPlate(portal, F, open ? 1 : 0, g.zp, clips)
    gl.uniform1f(loc.fade, 1)
    let drawn = 0 // motes are drawn far to near, each before the plates in front of it
    for (let j = sc.portal + 1; j < sc.plates.length; j++) {
      const p = sc.plates[j]
      drawn = drawMotes(i, F, depth, drawn, motes.behind(i, p.z))
      if (cam.z - (F.z - F.s * p.far) > 0.15 * F.s * p.far) drawPlate(p, F, 0, p.z, clips) // else every point of it has faded
    }
    drawMotes(i, F, depth, drawn, motes.behind(i, 0))
    gl.uniform1f(loc.fade, 0)
  }

  /**
   * Focus and the lens centre follow the portal ahead, then hand over to the next world's portal by
   * the end of the dive, so both match the next world's start view. The blur deepens mid-dive, more
   * so the faster the dive goes.
   */
  function focus(i: number, t: number, speed: number) {
    const g = geoms[i], next = wrap(i + 1, n)
    const own = cam.z + g.zp
    const F = nest(frames[0], g, geoms[next], frames[1])
    const ahead = cam.z - F.z + F.s * geoms[next].zp
    const k = smooth(0.55, 1, t)
    moteView.focus = Math.exp(Math.log(own) + (Math.log(ahead) - Math.log(own)) * k)
    diveCenter(g, geoms[next], F, k, cam, aspect, moteView.center)
    lens.center[0] = 0.5 + 0.5 * moteView.center[0]
    lens.center[1] = 0.5 + 0.5 * moteView.center[1]
    moteView.blur = (BLUR_REST + BLUR_DIVE * Math.sin(Math.PI * t) ** 2 * (0.35 + 0.65 * Math.min(1, speed / 2.5))) * height
    gl.uniform3f(loc.focus, moteView.focus, moteView.blur, MAX_BLUR)
  }

  function render(u: number, lookX: number, lookY: number, fadeShare: number, fx: Effects) {
    if (lost) return
    fade = fadeShare
    live = fx.live
    now = performance.now()
    const k = Math.floor(u), f = u - k, i = wrap(k, n), g = geoms[i]
    const look = lookWeight(f) * LOOK
    const t = diveProgress(f, g), speed = Math.abs(fx.velocity) * zoomRate(f, g) // log-scale per second
    dive = t
    lastSpeed = speed
    cameraAt(g, t, lookX * look, lookY * look, cam)

    // the portal on screen, for clicks on it
    const w = cam.z + g.zp, night = active ? 1 - fade : fade
    onScreen.x = (g.x - cam.x) / (vt * aspect * w) + cam.u
    onScreen.y = (g.y - cam.y) / (vt * w) + cam.v
    onScreen.rx = g.a / (vt * aspect * w)
    onScreen.ry = g.b / (vt * w)
    onScreen.ellipse = g.ellipse
    lens.streak = Math.min(speed * STREAK, MAX_STREAK)
    const v = moteView
    v.time = fx.time
    v.streak = lens.streak
    v.aspect = aspect
    v.pointer[0] = fx.pointer[0]
    v.pointer[1] = fx.pointer[1]
    v.push = fx.push
    v.step = fx.light ? 2 : 1

    post.begin()
    gl.useProgram(prog)
    gl.bindVertexArray(vao)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA) // textures are premultiplied
    gl.enable(gl.STENCIL_TEST)
    gl.uniform1f(loc.mix, fade)
    focus(i, t, speed)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT)
    drawWorld(i, frames[0], 0, 0)
    pauseClips(live ? now - CLIP_IDLE : Infinity)

    lens.fringe = 0.0012 + 0.1 * lens.streak
    const h = Math.min(f, 1 - f) / THRESHOLD, flood = Math.exp(-h * h) * Math.min(1, speed / THRESHOLD_SPEED) // the same either side of a handoff
    lens.exposure = 1 + 0.18 * flood
    lens.bloom = fx.light ? 0 : mix(LENS.day.bloom, LENS.night.bloom, night) + 0.7 * flood
    lens.taps = fx.light ? STREAK_TAPS / 2 : STREAK_TAPS
    lens.threshold = mix(LENS.day.threshold, LENS.night.threshold, night) - 0.25 * flood
    lens.vignette = mix(LENS.day.vignette, LENS.night.vignette, night)
    lens.grain = fx.grain ? mix(LENS.day.grain, LENS.night.grain, night) : 0
    lens.seed = Math.floor(fx.time * 24) % 1000 // grain at film's 24 frames a second
    lens.reveal = fx.reveal
    post.end(lens)
  }

  /** Log-scale zoomed from world 0's start view to scroll position u. */
  function zoomAt(u: number) {
    const k = Math.floor(u), loops = Math.floor(k / n)
    let z = loops * loopZoom
    for (let j = loops * n; j < k; j++) z += geoms[wrap(j, n)].zoom
    return z + diveProgress(u - k, geoms[wrap(k, n)]) * geoms[wrap(k, n)].zoom
  }

  return {
    resize(w, h, aims) {
      width = w
      height = h
      aspect = w / h
      vt = viewTan(aspect)
      geoms = geometries(worlds, aspect, aims)
      loopZoom = geoms.reduce((sum, g) => sum + g.zoom, 0)
      post.resize(w, h)
    },
    layout,
    stale: (i, t, sharpness) => scenes[i].plates.some((p) => p.textures.some((x) => isStale(x, themeIndex(t), sharpness))),
    paint: (i, t, sharpness) => paintNext(i, themeIndex(t), sharpness),
    release: (i, t) => release(i, themeIndex(t)),
    render,
    zoomAt,
    portal: () => onScreen,
    speed: () => lastSpeed,
    progress(i, t) {
      const th = themeIndex(t)
      let all = 0, done = 0
      for (const p of scenes[i].plates) for (const x of p.textures) { all++; if (!isStale(x, th, 1)) done++ }
      return all ? done / all : 0
    },
    setTheme(t) {
      previous = active
      active = themeIndex(t)
    },
    snapshot(u) {
      render(u, 0, 0, 0, STILL)
      const px = new Uint8Array(width * height * 4)
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, px)
      return px
    },
    memory() {
      let texels = 0
      for (const sc of scenes) {
        for (const p of sc.plates) {
          for (const t of p.textures) texels += t.texels[0] + t.texels[1]
          for (const c of p.clips) texels += c.texels[0] + c.texels[1]
        }
      }
      return (texels * 4 * 4) / 3 / 1e6 // RGBA8, plus a third for mipmaps
    },
  }
}

function clipOf({ rect, src }: ClipSource): Clip {
  return {
    rect, quad: [rect.x, rect.y, rect.x + rect.w, rect.y + rect.h], src: THEME_NAMES.map((t) => src[t]),
    video: [null, null], gl: [null, null], frame: [-1, -1], since: [-1, -1], texels: [0, 0], feather: 0, seen: -Infinity,
  }
}
