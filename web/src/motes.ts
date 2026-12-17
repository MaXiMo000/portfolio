// Motes: the specks that make a world feel lived in (dust in lamplight, bubbles, embers, fireflies).
// Each one is a point in its world's own space, so it moves with true parallax, rushes past on a
// dive (stretching into streaks as it speeds up), blurs into a soft disc when out of focus, shows
// through portals like the plates do, and drifts aside from the pointer.
// They fill the air in front of every plate and the corridor the camera flies down to the portal,
// space that nothing else occupies, so they never sit inside a surface.
import { TAN, plateHeight, plateWidth } from './camera.ts'
import type { Theme, World } from './worlds.ts'

export type MoteKind = 'drift' | 'rise' | 'fall' | 'glow' | 'bubble'

export interface Motes {
  kind: MoteKind
  count: number
  size: number // radius, as a share of the distance from the start camera
  speed: number // how quickly rising and falling motes travel, in shares of their region per second
  twinkle: number // 0 steady, 1 flickering
  light: number // 0 specks that cover what is behind them, 1 light that adds to it
  colors: Record<Theme, string[]> // '#rrggbbaa', picked at random per mote
}

/** The camera and focus a world is drawn with (the engine's per-frame state). */
export interface MoteView {
  org: [number, number, number] // the world's origin from the camera: across, up, depth ahead
  s: number // the world's scale
  f: [number, number] // projection: 1 / tan of the half field of view, across and up
  shift: [number, number] // lens shift, in NDC
  focus: number // focus distance
  blur: number // blur circle at infinity, in pixels
  px: number // pixels per NDC unit, vertically
  time: number // seconds
  mix: number // share of the previous theme's colours still showing
  life: number // 0..1: fades every mote out (the root world, at its handoff)
  center: [number, number] // where the dive heads, in NDC
  streak: number // how far motes stretch away from it, as a share of their distance from it
  aspect: number // the screen's width over its height
  pointer: [number, number] // in NDC
  push: number // 0..1: how strongly the pointer parts the motes
  step: number // draws every step-th mote
}

const KINDS: MoteKind[] = ['drift', 'rise', 'fall', 'glow', 'bubble']
const STRIDE = 8 // floats per mote

const VS = `#version 300 es
in vec4 a_box; // the region it lives in, in view units (x / z / tan): centre and half size
in vec4 a_p;   // where in the region (-1..1), its depth, and a random seed
uniform vec3 u_org;
uniform float u_s;
uniform vec2 u_f;
uniform vec2 u_shift;
uniform float u_tan;
uniform float u_time;
uniform int u_kind;
uniform float u_speed;
uniform float u_size;
uniform float u_twinkle;
uniform vec3 u_view; // focus distance, blur circle at infinity (px), pixels per NDC unit
uniform float u_life;
uniform float u_mix;
uniform vec4 u_a[3]; // colours of the theme on screen
uniform vec4 u_b[3]; // and of the one fading out
uniform vec4 u_motion; // where the dive heads (NDC), streak length (share of the distance to it), screen aspect
uniform vec3 u_pointer; // the pointer (NDC) and how strongly it parts the motes
out vec2 v_q;
out vec4 v_c;
out float v_soft;
void main() {
  vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0;
  float seed = a_p.w, t = u_time * u_speed * (0.6 + 0.8 * fract(seed * 7.13));
  vec2 q = a_p.xy;
  float edge = 1.0;
  if (u_kind == 1 || u_kind == 4) q.y = mod(q.y + 1.0 + t, 2.0) - 1.0; // rise, wrapping round
  else if (u_kind == 2) q.y = mod(q.y + 1.0 - t, 2.0) - 1.0; // fall
  if (u_kind == 1 || u_kind == 2 || u_kind == 4) edge = smoothstep(1.0, 0.75, abs(q.y)); // no pop where they wrap
  float sway = u_kind == 3 ? 0.12 : 0.05;
  q += sway * vec2(sin(u_time * 0.31 + seed * 41.0) + 0.5 * sin(u_time * 0.83 + seed * 13.0),
                   cos(u_time * 0.27 + seed * 23.0) + 0.5 * sin(u_time * 0.71 + seed * 7.0));
  float z = a_p.z;
  vec2 p = (a_box.xy + a_box.zw * q) * z * u_tan;
  float w = u_org.z + u_s * z;
  if (w <= 1e-4) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; } // behind the camera
  float px = u_size * z * (0.5 + fract(seed * 3.71)) * u_s * u_f.y / w * u_view.z; // radius in pixels
  float coc = u_view.y * abs(1.0 - u_view.x / w); // out of focus: a disc this wide, in pixels
  float r = max(max(px, coc), 0.8);
  int k = int(fract(seed * 13.7) * 3.0);
  vec4 c = mix(u_a[k], u_b[k], u_mix);
  float a = c.a * edge * u_life;
  a *= clamp(px / r, 0.08, 1.0) * min(1.0, (px * px) / 0.64); // a wide disc spreads its light; a sub-pixel speck fades
  a *= smoothstep(0.05, 0.25, w / (u_s * z)); // fades as the camera reaches it
  a *= 1.0 - smoothstep(0.05, 0.14, r / u_view.z); // never a blot across the screen
  a *= 1.0 - u_twinkle * (1.0 - pow(0.5 + 0.5 * sin(u_time * (1.3 + 2.0 * fract(seed * 5.3)) + seed * 60.0), 3.0));
  // On screen, in NDC scaled to square units (x times the aspect).
  vec2 sq = vec2(u_motion.w, 1.0);
  vec2 at = (u_f * (u_org.xy + u_s * p) / w + u_shift) * sq;
  vec2 off = at - u_pointer.xy * sq; // the pointer parts them, like a hand through dust
  at += u_pointer.z * 0.07 * normalize(off + vec2(1e-6, 0.0)) * smoothstep(0.24, 0.0, length(off));
  vec2 out_ = at - u_motion.xy * sq; // the dive streaks them away from where it heads
  float rn = r / u_view.z, len = u_motion.z * length(out_);
  vec2 along = length(out_) > 1e-5 ? normalize(out_) : vec2(0.0, 1.0), across = vec2(-along.y, along.x);
  a *= rn / (rn + len); // a streak spreads its light along its length
  v_c = vec4(c.rgb * a, a);
  v_q = corner;
  v_soft = clamp((r - px) / r * 1.4, 0.0, 1.0);
  vec2 ndc = (at + along * corner.y * (rn + len) + across * corner.x * rn) / sq;
  gl_Position = vec4(ndc * w, 0.0, w);
}`

const FS = `#version 300 es
precision highp float;
precision highp int; // u_kind is shared with the vertex shader, whose ints are highp
in vec2 v_q;
in vec4 v_c;
in float v_soft;
uniform int u_kind;
uniform float u_light;
out vec4 o;
void main() {
  float d = length(v_q);
  if (d > 1.0) discard;
  float shape;
  if (u_kind == 4) { // a bubble: a bright rim and a highlight
    float rim = smoothstep(0.62, 0.9, d) * smoothstep(1.0, 0.9, d);
    float glint = exp(-dot(v_q - vec2(-0.35, 0.35), v_q - vec2(-0.35, 0.35)) * 30.0);
    shape = mix(rim + 0.12 + glint, smoothstep(1.0, 0.8, d) * 0.5, v_soft);
  } else { // a glowing core in focus, a flat disc with a faint rim out of it
    shape = mix(exp(-d * d * 5.0), smoothstep(1.0, 0.85, d) * (0.8 + 0.2 * smoothstep(0.5, 0.95, d)), v_soft);
  }
  o = vec4(v_c.rgb * shape, v_c.a * shape * (1.0 - u_light));
}`

const hex = (c: string) => [1, 3, 5, 7].map((i) => (i < c.length ? parseInt(c.slice(i, i + 2), 16) / 255 : 1))

/** Random but repeatable numbers, so every visit sees the same worlds. */
function random(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Every mote of a world, nearest last (so the ones behind a plate come first). */
export function moteData(w: World, index: number): Float32Array {
  const m = w.motes, p = w.portal, span = w.layers[p.layer].span, rnd = random(index * 7919 + 17)
  const near = Math.min(...w.layers.map((l) => l.z))
  // the opening, in view units: the corridor from the start camera to the portal
  const pw = plateWidth(p.z, span), ph = plateHeight(p.z, span), k = 1 / (p.z * TAN)
  const corridor = [(p.cx - 0.5) * pw * k, (0.5 - p.cy) * ph * k, p.hw * pw * k, p.hh * ph * k]
  const deep = p.z > near * 1.1
  const motes: number[][] = []
  for (let i = 0; i < m.count; i++) {
    const inCorridor = deep && i % 5 < 2 // two in five fly in the corridor
    const [z0, z1] = inCorridor ? [near, p.z * 0.97] : [near * 0.4, near * 0.95]
    const z = z0 * Math.pow(z1 / z0, rnd()) // even in log depth, so a dive meets them at a steady rate
    const box = inCorridor ? corridor : [0, 0, 2.2, 1.35]
    motes.push([...box, rnd() * 2 - 1, rnd() * 2 - 1, z, rnd()])
  }
  motes.sort((a, b) => b[6] - a[6])
  return new Float32Array(motes.flat())
}

/** Draws worlds' motes; `draw` leaves its own program and vertex array bound. */
export function createMotes(gl: WebGL2RenderingContext, worlds: World[]) {
  const data = worlds.map(moteData)
  const colors = worlds.map((w) => ({ day: w.motes.colors.day.map(hex), night: w.motes.colors.night.map(hex) }))
  const kinds = worlds.map((w) => KINDS.indexOf(w.motes.kind))
  let prog: WebGLProgram, vao: WebGLVertexArrayObject, buffers: WebGLBuffer[] = []
  let loc: Record<string, WebGLUniformLocation | null> = {}
  const pick = (list: number[][], k: number) => list[k % list.length]
  const flat = new Float32Array(12)

  function setColors(name: string, list: number[][]) {
    for (let k = 0; k < 3; k++) flat.set(pick(list, k), k * 4)
    gl.uniform4fv(loc[name], flat)
  }

  return {
    init() {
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
      gl.bindAttribLocation(prog, 0, 'a_box')
      gl.bindAttribLocation(prog, 1, 'a_p')
      gl.linkProgram(prog)
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(prog) ?? 'link')
      loc = {}
      for (const n of ['org', 's', 'f', 'shift', 'tan', 'time', 'kind', 'speed', 'size', 'twinkle', 'view', 'life', 'mix', 'a', 'b', 'light', 'motion', 'pointer']) {
        loc[n] = gl.getUniformLocation(prog, `u_${n}`)
      }
      gl.useProgram(prog)
      gl.uniform1f(loc.tan, TAN)
      vao = gl.createVertexArray()!
      gl.bindVertexArray(vao)
      gl.enableVertexAttribArray(0)
      gl.enableVertexAttribArray(1)
      gl.vertexAttribDivisor(0, 1)
      gl.vertexAttribDivisor(1, 1)
      buffers = data.map((d) => {
        const b = gl.createBuffer()
        gl.bindBuffer(gl.ARRAY_BUFFER, b)
        gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW)
        return b
      })
    },

    /** How many of world i's motes lie at depth z or beyond (they come first). */
    behind(i: number, z: number) {
      const d = data[i]
      let lo = 0, hi = d.length / STRIDE
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (d[mid * STRIDE + 6] >= z) lo = mid + 1
        else hi = mid
      }
      return lo
    },

    /** Draws every v.step-th of world i's motes from..to (in depth order), fading from the previous theme's colours. */
    draw(i: number, from: number, to: number, v: MoteView, theme: Theme, previous: Theme) {
      if (to <= from) return
      const m = worlds[i].motes, stride = STRIDE * 4 * v.step
      gl.useProgram(prog)
      gl.bindVertexArray(vao)
      gl.bindBuffer(gl.ARRAY_BUFFER, buffers[i])
      gl.vertexAttribPointer(0, 4, gl.FLOAT, false, stride, from * STRIDE * 4)
      gl.vertexAttribPointer(1, 4, gl.FLOAT, false, stride, from * STRIDE * 4 + 16)
      gl.uniform3f(loc.org, v.org[0], v.org[1], v.org[2])
      gl.uniform1f(loc.s, v.s)
      gl.uniform2f(loc.f, v.f[0], v.f[1])
      gl.uniform2f(loc.shift, v.shift[0], v.shift[1])
      gl.uniform1f(loc.time, v.time)
      gl.uniform1i(loc.kind, kinds[i])
      gl.uniform1f(loc.speed, m.speed)
      gl.uniform1f(loc.size, m.size)
      gl.uniform1f(loc.twinkle, m.twinkle)
      gl.uniform1f(loc.light, m.light)
      gl.uniform3f(loc.view, v.focus, v.blur, v.px)
      gl.uniform1f(loc.life, v.life)
      gl.uniform1f(loc.mix, v.mix)
      gl.uniform4f(loc.motion, v.center[0], v.center[1], v.streak, v.aspect)
      gl.uniform3f(loc.pointer, v.pointer[0], v.pointer[1], v.push)
      setColors('a', colors[i][theme])
      setColors('b', colors[i][previous])
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, Math.ceil((to - from) / v.step))
    },
  }
}
