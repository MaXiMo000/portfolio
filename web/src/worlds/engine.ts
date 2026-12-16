// WebGL2 compositor for the worlds. Each plate is a textured quad. A world's portal is a hole cut in
// its portal plate, and the next world is drawn through that hole under the stencil, recursively,
// until the hole is smaller than a pixel. A frame depends on the scroll position and nothing else.
import {
  LOOK, PLATE_ASPECT, SPAN_Y, TAN, cameraAt, diveProgress, geometry, lookWeight, nest, plateHeight,
  plateWidth, visibleRect, wrap, type Aim, type Frame, type Geom, type Rect, type Vec,
} from './camera.ts'
import { paintTexture } from './textures.ts'
import type { Painter, Portal, Theme, World } from './worlds.ts'

const MAX_DEPTH = 6
const BLEED = 1.5 // base quads run this many plate sizes past each edge, filled by the texture's edge pixels
const DETAIL = [3, 1.3] // sharper crops around a portal, in multiples of the opening's size
const FEATHER = 0.08 // detail crops fade out over this share of their size
const MAX_TEXTURE = 2048

const VS = `#version 300 es
in vec2 a_pos;
uniform vec4 u_xf;   // plate uv to clip space: scale (xy) and offset (zw), before the divide by u_w
uniform float u_w;
uniform vec4 u_quad; // the quad on its plate, uv: min (xy) and max (zw)
uniform vec4 u_tex;  // the texture on its plate, uv: min (xy) and size (zw)
out vec2 v_uv;
out vec2 v_tc;
void main() {
  v_uv = mix(u_quad.xy, u_quad.zw, a_pos);
  v_tc = (v_uv - u_tex.xy) / u_tex.zw;
  gl_Position = vec4(u_xf.xy * v_uv + u_xf.zw, 0.0, u_w);
}`

const FS = `#version 300 es
precision highp float;
in vec2 v_uv;
in vec2 v_tc;
uniform sampler2D u_a;   // current theme
uniform sampler2D u_b;   // previous theme, while crossfading
uniform float u_mix;     // share of u_b still showing
uniform int u_mode;      // 0 plain, 1 cut the portal open, 2 write the opening to the stencil only
uniform vec4 u_hole;     // opening centre (xy) and half size (zw), in plate heights
uniform float u_radius;  // corner radius in plate heights; negative for an ellipse
uniform float u_feather; // fade towards the texture's edges, in texture uv
uniform float u_alpha;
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
  float d = hole(vec2(v_uv.x * ${PLATE_ASPECT.toFixed(6)}, v_uv.y));
  float px = fwidth(d);
  if (u_mode == 2) {
    if (d > px) discard;
    o = vec4(0.0);
    return;
  }
  vec4 c = texture(u_a, v_tc);
  if (u_mix > 0.0) c = mix(c, texture(u_b, v_tc), u_mix);
  if (u_mode == 1) c *= clamp(d / px + 0.5, 0.0, 1.0);
  if (u_feather > 0.0) {
    vec2 e = min(v_tc, 1.0 - v_tc);
    c *= smoothstep(0.0, u_feather, min(e.x, e.y));
  }
  o = c * u_alpha;
}`

function holeDistance(p: Portal, x: number, y: number) {
  const qx = x - p.cx * PLATE_ASPECT, qy = y - p.cy
  const hx = p.hw * PLATE_ASPECT, hy = p.hh
  if (p.shape === 'ellipse') {
    const k0 = Math.hypot(qx / hx, qy / hy), k1 = Math.hypot(qx / (hx * hx), qy / (hy * hy))
    return k1 > 1e-6 ? (k0 * (k0 - 1)) / k1 : -Math.min(hx, hy)
  }
  const r = p.r * PLATE_ASPECT, ex = Math.abs(qx) - hx + r, ey = Math.abs(qy) - hy + r
  return Math.hypot(Math.max(ex, 0), Math.max(ey, 0)) + Math.min(Math.max(ex, ey), 0) - r
}

type Quad = [number, number, number, number]
interface Texture {
  rect: Rect
  quad: Quad
  feather: number
  density: number // texels per plate height
  gl: (WebGLTexture | null)[] // by theme
  painted: number[] // layout version each theme was painted for
  texels: number
}
interface Plate { z: number; w: number; h: number; paint: Painter; textures: Texture[] }
interface Scene { plates: Plate[]; portal: number; mask: Quad }

interface Engine {
  /**
   * The canvas changed size (device pixels) or the panels moved; `aims` places each world's portal
   * on screen at its start view. Textures keep their old layout until rebuild().
   */
  resize(width: number, height: number, aims?: Aim[]): void
  /** Repaints the current theme's textures for the current size; the other theme follows via step(). */
  rebuild(): void
  /** Draws scroll position u (in worlds; whole numbers are world starts). */
  render(u: number, lookX: number, lookY: number, fade: number): void
  /** Switches theme; render's `fade` is then the share of the old theme still showing. */
  setTheme(theme: Theme): void
  /** Whether textures are still waiting to be painted in the background. */
  pending(): boolean
  /** Paints one waiting texture. */
  step(): void
  /** Renders u with no look or fade and returns the pixels, for checking seams. */
  snapshot(u: number): Uint8Array
  /** Estimated GPU memory held by textures, in MB. */
  memory(): number
}

const themeIndex = (t: Theme) => (t === 'night' ? 1 : 0)

export function createEngine(canvas: HTMLCanvasElement, worlds: World[], theme: Theme): Engine | null {
  const ctx = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: true })
  if (!ctx) return null
  const gl: WebGL2RenderingContext = ctx
  const n = worlds.length

  const scenes: Scene[] = worlds.map((w) => {
    const plates = [...w.layers].sort((a, b) => b.z - a.z)
      .map((l) => ({ z: l.z, w: plateWidth(l.z), h: plateHeight(l.z), paint: l.paint, textures: [] as Texture[] }))
    const portal = plates.findIndex((p) => p.z === w.portal.z)
    if (portal < 0) throw new Error(`${w.id}: no plate at the portal's depth`)
    const { cx, cy, hw, hh } = w.portal, m = 1.1 // the mask quad covers the opening and its soft edge
    return { plates, portal, mask: [cx - hw * m, cy - hh * m, cx + hw * m, cy + hh * m] }
  })

  let loc: Record<string, WebGLUniformLocation | null> = {}
  let width = 1, height = 1, aspect = 1, version = 0
  let geoms: Geom[] = worlds.map((w) => geometry(w, aspect))
  let active = themeIndex(theme), previous = active, fade = 0, lost = false

  function init() {
    const shader = (type: number, src: string) => {
      const s = gl.createShader(type)!
      gl.shaderSource(s, src)
      gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) ?? 'shader')
      return s
    }
    const prog = gl.createProgram()
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VS))
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FS))
    gl.bindAttribLocation(prog, 0, 'a_pos')
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(prog) ?? 'link')
    gl.useProgram(prog)
    loc = {}
    for (const name of ['xf', 'w', 'quad', 'tex', 'a', 'b', 'mix', 'mode', 'hole', 'radius', 'feather', 'alpha']) {
      loc[name] = gl.getUniformLocation(prog, `u_${name}`)
    }
    gl.uniform1i(loc.a, 0)
    gl.uniform1i(loc.b, 1)
    gl.bindVertexArray(gl.createVertexArray())
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA) // textures are premultiplied
    gl.enable(gl.STENCIL_TEST)
    gl.clearColor(0.043, 0.043, 0.063, 1)
    gl.viewport(0, 0, width, height)
    for (const sc of scenes) for (const p of sc.plates) for (const t of p.textures) { t.gl = [null, null]; t.painted = [-1, -1] }
  }
  init()

  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true })
  canvas.addEventListener('webglcontextrestored', () => { lost = false; init(); paintAll(active) })

  /** Decides which part of each plate every texture covers, and how sharp it must be, for this screen. */
  function layout() {
    version++
    const density = SPAN_Y * height // a plate's height on screen at the start view, in device pixels
    scenes.forEach((sc, i) => {
      const portal = worlds[i].portal, g = geoms[i]
      sc.plates.forEach((p, j) => {
        const specs: { rect: Rect; density: number; feather: number }[] = [
          { rect: visibleRect(geoms, i, p.z, aspect), density, feather: 0 },
        ]
        if (j === sc.portal) {
          for (const k of DETAIL) {
            const x0 = Math.max(0, portal.cx - portal.hw * k), x1 = Math.min(1, portal.cx + portal.hw * k)
            const y0 = Math.max(0, portal.cy - portal.hh * k), y1 = Math.min(1, portal.cy + portal.hh * k)
            const fill = Math.min((k * g.a) / (TAN * aspect), (k * g.b) / TAN) // camera distance at which the crop fills the screen
            specs.push({ rect: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, density: (p.h * height) / (2 * fill * TAN), feather: FEATHER })
          }
        }
        specs.forEach(({ rect, density, feather }, k) => {
          const t = (p.textures[k] ??= { rect, quad: [0, 0, 1, 1], feather, density, gl: [null, null], painted: [-1, -1], texels: 0 })
          t.rect = rect
          t.feather = feather
          t.density = density
          t.quad = k === 0 ? [-BLEED, -BLEED, 1 + BLEED, 1 + BLEED] : [rect.x, rect.y, rect.x + rect.w, rect.y + rect.h]
        })
      })
    })
  }

  function paint(p: Plate, t: Texture, th: number) {
    const tex = (t.gl[th] ??= gl.createTexture())
    t.texels = paintTexture(gl, tex, p.paint, th ? 'night' : 'day', t.rect, t.density, MAX_TEXTURE)
    t.painted[th] = version
  }

  function* stale(th: number) {
    for (const sc of scenes) for (const p of sc.plates) for (const t of p.textures) if (t.painted[th] !== version) yield [p, t] as const
  }

  function paintAll(th: number) {
    for (const [p, t] of stale(th)) paint(p, t, th)
  }

  // Per-frame state, reused so that drawing allocates nothing.
  const cam: Vec = { x: 0, y: 0, z: 0 }
  const frames: Frame[] = Array.from({ length: MAX_DEPTH + 1 }, () => ({ x: 0, y: 0, z: 0, s: 1 }))
  const xf = { sx: 0, sy: 0, ox: 0, oy: 0, w: 0 }

  /** Projects a plate seen from `cam` into xf; false when it is behind the camera. */
  function place(p: Plate, F: Frame) {
    const w = p.w * F.s, h = p.h * F.s
    xf.w = cam.z - (F.z - F.s * p.z)
    if (xf.w <= 1e-9) return false
    const fx = 1 / (TAN * aspect), fy = 1 / TAN
    xf.sx = fx * w
    xf.ox = fx * (F.x - cam.x - 0.5 * w)
    xf.sy = -fy * h
    xf.oy = fy * (F.y - cam.y + 0.5 * h)
    return true
  }

  /** Whether the inner part of a crop (inside its feather) covers the whole screen. */
  function covers(r: Rect, feather: number) {
    const ix = r.w * feather, iy = r.h * feather
    return (xf.sx * (r.x + ix) + xf.ox) / xf.w <= -1 && (xf.sx * (r.x + r.w - ix) + xf.ox) / xf.w >= 1
      && (xf.sy * (r.y + iy) + xf.oy) / xf.w >= 1 && (xf.sy * (r.y + r.h - iy) + xf.oy) / xf.w <= -1
  }

  /** Whether the opening covers the whole screen with two pixels to spare; xf must hold the portal plate. */
  function openingCovers(p: Portal) {
    const px = (2 * xf.w) / (-xf.sy * height)
    for (let c = 0; c < 4; c++) {
      const u = ((c & 1 ? 1 : -1) * xf.w - xf.ox) / xf.sx, v = ((c & 2 ? 1 : -1) * xf.w - xf.oy) / xf.sy
      if (holeDistance(p, u * PLATE_ASPECT, v) > -2 * px) return false
    }
    return true
  }

  function drawQuad(q: Quad, mode: number) {
    gl.uniform4f(loc.xf, xf.sx, xf.sy, xf.ox, xf.oy)
    gl.uniform1f(loc.w, xf.w)
    gl.uniform4f(loc.quad, q[0], q[1], q[2], q[3])
    gl.uniform1i(loc.mode, mode)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }

  function drawTexture(t: Texture, mode: number, alpha: number) {
    gl.uniform4f(loc.tex, t.rect.x, t.rect.y, t.rect.w, t.rect.h)
    gl.uniform1f(loc.feather, t.feather)
    gl.uniform1f(loc.alpha, alpha)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, t.gl[active])
    if (fade > 0) {
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, t.gl[previous])
    }
    drawQuad(t.quad, mode)
  }

  function drawPlate(p: Plate, F: Frame, mode: number, alpha = 1) {
    if (!place(p, F)) return
    let first = 0 // skip coarser textures once a sharper one covers the screen
    for (let k = p.textures.length - 1; k > 0; k--) if (covers(p.textures[k].rect, p.textures[k].feather)) { first = k; break }
    for (let k = first; k < p.textures.length; k++) drawTexture(p.textures[k], mode, alpha)
  }

  function setHole(p: Portal) {
    gl.uniform4f(loc.hole, p.cx * PLATE_ASPECT, p.cy, p.hw * PLATE_ASPECT, p.hh)
    gl.uniform1f(loc.radius, p.shape === 'ellipse' ? -1 : p.r * PLATE_ASPECT)
  }

  function drawWorld(i: number, F: Frame, level: number, depth: number) {
    const sc = scenes[i], g = geoms[i], portal = sc.plates[sc.portal], next = wrap(i + 1, n)
    setHole(worlds[i].portal)
    const holeDist = cam.z - (F.z - F.s * g.zp)
    const open = depth < MAX_DEPTH && holeDist > 0 && (F.s * Math.max(g.a, g.b) * height) / (2 * TAN * holeDist) > 0.5
    const covered = open && place(portal, F) && openingCovers(worlds[i].portal) // nothing behind the portal shows

    if (!covered) {
      gl.stencilFunc(gl.EQUAL, level, 0xff)
      for (let j = 0; j < sc.portal; j++) drawPlate(sc.plates[j], F, 0)
      if (open && place(portal, F)) {
        gl.colorMask(false, false, false, false)
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR)
        drawQuad(sc.mask, 2)
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP)
        gl.colorMask(true, true, true, true)
      }
    }
    if (open) {
      drawWorld(next, nest(F, g, geoms[next], frames[depth + 1]), covered ? level : level + 1, depth + 1)
      setHole(worlds[i].portal)
    }
    gl.stencilFunc(gl.LEQUAL, level, 0xff)
    if (!covered) drawPlate(portal, F, open ? 1 : 0)
    for (let j = sc.portal + 1; j < sc.plates.length; j++) {
      const p = sc.plates[j]
      // Foreground plates fade as the camera reaches them, so none ever fills the screen.
      const near = (cam.z - (F.z - F.s * p.z)) / (F.s * p.z)
      drawPlate(p, F, 0, Math.min(Math.max((near - 0.15) / 0.25, 0), 1))
    }
  }

  function render(u: number, lookX: number, lookY: number, fadeShare: number) {
    if (lost) return
    fade = fadeShare
    const k = Math.floor(u), f = u - k, i = wrap(k, n), g = geoms[i]
    const look = lookWeight(f) * LOOK
    cameraAt(g, diveProgress(f, g), lookX * look, lookY * look, cam)
    gl.uniform1f(loc.mix, fade)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT)
    drawWorld(i, frames[0], 0, 0)
  }

  return {
    resize(w, h, aims) {
      width = w
      height = h
      aspect = w / h
      geoms = worlds.map((wd, i) => geometry(wd, aspect, aims?.[i]))
      gl.viewport(0, 0, w, h)
    },
    rebuild() {
      layout()
      paintAll(active)
      if (fade > 0) paintAll(previous) // a theme crossfade is still showing the old textures
    },
    render,
    setTheme(t) {
      previous = active
      active = themeIndex(t)
      paintAll(active)
      paintAll(previous)
    },
    pending: () => !stale(1 - active).next().done,
    step() {
      const next = stale(1 - active).next()
      if (!next.done) paint(next.value[0], next.value[1], 1 - active)
    },
    snapshot(u) {
      render(u, 0, 0, 0)
      const px = new Uint8Array(width * height * 4)
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, px)
      return px
    },
    memory() {
      let texels = 0
      for (const sc of scenes) for (const p of sc.plates) for (const t of p.textures) texels += t.texels * t.gl.filter(Boolean).length
      return (texels * 4 * 4) / 3 / 1e6 // RGBA8, plus a third for mipmaps
    },
  }
}
