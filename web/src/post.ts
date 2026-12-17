// The lens: worlds are drawn into an offscreen target, then put on screen with bloom around bright
// lights, a zoom blur that grows with the dive's speed, a little colour fringing towards the edges,
// a vignette, film grain, and an iris that opens on the first view.

/** What the lens does to one frame. */
export interface Lens {
  center: [number, number] // where the dive heads, in uv (0..1, y up)
  streak: number // zoom blur length, as a share of each pixel's distance from the centre
  taps: number // samples along it
  fringe: number // colour fringing, as a share of each pixel's distance from the centre
  bloom: number // strength of the glow added around bright light
  threshold: number // brightness (0..1) where the glow starts
  vignette: number
  grain: number
  seed: number // changes the grain; keep it fixed for a still frame
  reveal: number // 0 dark, 1 fully open
  exposure: number // 1 as rendered; more brightens the whole frame
}

export interface Post {
  /** Creates the shaders; again after a lost context comes back. */
  init(): void
  /** Sizes the offscreen targets to the canvas, in device pixels. */
  resize(width: number, height: number): void
  /** Directs drawing into the offscreen target. */
  begin(): void
  /** Puts the offscreen target on screen through the lens. */
  end(lens: Lens): void
}

const LEVELS = 5 // bloom mip chain, from half size down

const VS = `#version 300 es
out vec2 v_uv;
void main() { // one triangle that covers the screen
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  v_uv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`

// Halves the size with a 5-tap filter; with a threshold, keeps only light above it (soft knee).
const DOWN = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_src;
uniform vec2 u_texel; // the source's texel size
uniform float u_threshold; // negative: keep everything
out vec4 o;
void main() {
  vec2 h = u_texel;
  vec3 c = (texture(u_src, v_uv).rgb * 4.0 + texture(u_src, v_uv - h).rgb + texture(u_src, v_uv + h).rgb
    + texture(u_src, v_uv + vec2(h.x, -h.y)).rgb + texture(u_src, v_uv - vec2(h.x, -h.y)).rgb) / 8.0;
  if (u_threshold >= 0.0) {
    float l = max(c.r, max(c.g, c.b)), knee = 0.25;
    float k = clamp(l - u_threshold + knee, 0.0, 2.0 * knee);
    c *= max(k * k / (4.0 * knee), l - u_threshold) / max(l, 1e-4);
  }
  o = vec4(c, 1.0);
}`

// Doubles the size with a tent filter; added onto the level below.
const UP = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_src;
uniform vec2 u_texel;
out vec4 o;
void main() {
  vec2 h = u_texel;
  vec3 c = texture(u_src, v_uv + vec2(-2.0 * h.x, 0.0)).rgb + texture(u_src, v_uv + vec2(2.0 * h.x, 0.0)).rgb
    + texture(u_src, v_uv + vec2(0.0, -2.0 * h.y)).rgb + texture(u_src, v_uv + vec2(0.0, 2.0 * h.y)).rgb
    + 2.0 * (texture(u_src, v_uv + h).rgb + texture(u_src, v_uv - h).rgb
    + texture(u_src, v_uv + vec2(h.x, -h.y)).rgb + texture(u_src, v_uv - vec2(h.x, -h.y)).rgb);
  o = vec4(c / 12.0, 1.0);
}`

const LENS = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_scene;
uniform sampler2D u_bloom;
uniform vec2 u_center;
uniform float u_streak;
uniform int u_taps;
uniform float u_fringe;
uniform float u_glow;
uniform float u_vignette;
uniform float u_grain;
uniform float u_seed;
uniform float u_reveal;
uniform float u_exposure;
uniform vec2 u_aspect; // width over height, and 1
out vec4 o;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

// The scene at a point scaled by s about the centre, red and blue pulled apart along the way.
vec3 fringed(vec2 d, float s) {
  return vec3(texture(u_scene, u_center + d * s * (1.0 + u_fringe)).r,
              texture(u_scene, u_center + d * s).g,
              texture(u_scene, u_center + d * s * (1.0 - u_fringe)).b);
}

void main() {
  vec2 d = v_uv - u_center;
  vec3 c;
  if (u_streak > 1e-4) {
    vec3 sum = vec3(0.0);
    float weight = 0.0;
    for (int i = 0; i < u_taps; i++) {
      float k = float(i) / float(u_taps - 1), w = 1.0 - 0.6 * k;
      sum += fringed(d, 1.0 - u_streak * k) * w;
      weight += w;
    }
    c = sum / weight;
  } else {
    c = fringed(d, 1.0);
  }
  c = c * u_exposure + texture(u_bloom, v_uv).rgb * u_glow;
  float r = length((v_uv - 0.5) * u_aspect) / length(0.5 * u_aspect); // 0 at the centre, 1 in a corner
  c *= 1.0 - u_vignette * smoothstep(0.3, 1.05, r);
  float open = u_reveal * 1.35;
  c *= 1.0 - smoothstep(open - 0.35, open, r);
  float n = hash(gl_FragCoord.xy + u_seed * 97.0) + hash(gl_FragCoord.xy * 1.37 + u_seed * 41.0) - 1.0;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c += n * (u_grain * (1.0 - 0.6 * l) + 1.0 / 255.0); // grain, strongest in the shadows; also dithers
  o = vec4(c, 1.0);
}`

interface Target { fb: WebGLFramebuffer; tex: WebGLTexture; w: number; h: number }

export function createPost(gl: WebGL2RenderingContext): Post {
  let down: WebGLProgram, up: WebGLProgram, lens: WebGLProgram
  let loc: Record<string, WebGLUniformLocation | null> = {}
  let vao: WebGLVertexArrayObject
  let scene: Target | null = null, stencil: WebGLRenderbuffer | null = null
  let levels: Target[] = []
  let float = false
  let width = 1, height = 1

  function program(fs: string, names: string[], prefix: string) {
    const shader = (type: number, src: string) => {
      const s = gl.createShader(type)!
      gl.shaderSource(s, src)
      gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) ?? 'shader')
      return s
    }
    const p = gl.createProgram()
    gl.attachShader(p, shader(gl.VERTEX_SHADER, VS))
    gl.attachShader(p, shader(gl.FRAGMENT_SHADER, fs))
    gl.linkProgram(p)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p) ?? 'link')
    for (const n of names) loc[prefix + n] = gl.getUniformLocation(p, `u_${n}`)
    return p
  }

  function target(w: number, h: number, hdr: boolean): Target {
    const tex = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texStorage2D(gl.TEXTURE_2D, 1, hdr ? gl.RGBA16F : gl.RGBA8, w, h)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    const fb = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
    return { fb, tex, w, h }
  }

  function free() {
    for (const t of scene ? [scene, ...levels] : levels) {
      gl.deleteFramebuffer(t.fb)
      gl.deleteTexture(t.tex)
    }
    gl.deleteRenderbuffer(stencil)
    scene = stencil = null
    levels = []
  }

  function pass(t: Target | null, w: number, h: number) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, t?.fb ?? null)
    gl.viewport(0, 0, w, h)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  const post: Post = {
    init() {
      loc = {}
      down = program(DOWN, ['src', 'texel', 'threshold'], 'down.')
      up = program(UP, ['src', 'texel'], 'up.')
      lens = program(LENS, ['scene', 'bloom', 'center', 'streak', 'taps', 'fringe', 'glow', 'vignette', 'grain', 'seed', 'reveal', 'exposure', 'aspect'], 'lens.')
      gl.useProgram(lens)
      gl.uniform1i(loc['lens.scene'], 0)
      gl.uniform1i(loc['lens.bloom'], 1)
      vao = gl.createVertexArray()! // the triangle needs no attributes
      float = gl.getExtension('EXT_color_buffer_float') !== null // softer, unbanded glow where it can render to half floats
      scene = stencil = null
      levels = []
      post.resize(width, height)
    },
    resize(w, h) {
      width = w
      height = h
      free()
      scene = target(w, h, false)
      stencil = gl.createRenderbuffer()
      gl.bindRenderbuffer(gl.RENDERBUFFER, stencil)
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.STENCIL_INDEX8, w, h)
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.STENCIL_ATTACHMENT, gl.RENDERBUFFER, stencil)
      for (let i = 0; i < LEVELS; i++) levels.push(target(Math.max(1, w >> (i + 1)), Math.max(1, h >> (i + 1)), float))
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    },
    begin() {
      gl.bindFramebuffer(gl.FRAMEBUFFER, scene!.fb)
      gl.viewport(0, 0, width, height)
    },
    end(l) {
      gl.disable(gl.BLEND)
      gl.disable(gl.STENCIL_TEST)
      gl.bindVertexArray(vao)
      gl.activeTexture(gl.TEXTURE0)
      if (l.bloom > 0) {
        gl.useProgram(down)
        for (let i = 0; i < LEVELS; i++) {
          const src = i ? levels[i - 1] : scene!, t = levels[i]
          gl.bindTexture(gl.TEXTURE_2D, src.tex)
          gl.uniform2f(loc['down.texel'], 1 / src.w, 1 / src.h)
          gl.uniform1f(loc['down.threshold'], i === 0 ? l.threshold : -1)
          pass(t, t.w, t.h)
        }
        gl.useProgram(up)
        gl.enable(gl.BLEND)
        gl.blendFunc(gl.ONE, gl.ONE)
        for (let i = LEVELS - 1; i > 0; i--) {
          gl.bindTexture(gl.TEXTURE_2D, levels[i].tex)
          gl.uniform2f(loc['up.texel'], 1 / levels[i].w, 1 / levels[i].h)
          pass(levels[i - 1], levels[i - 1].w, levels[i - 1].h)
        }
        gl.disable(gl.BLEND)
      }
      gl.useProgram(lens)
      gl.bindTexture(gl.TEXTURE_2D, scene!.tex)
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, levels[0].tex)
      gl.uniform2f(loc['lens.center'], l.center[0], l.center[1])
      gl.uniform1f(loc['lens.streak'], l.streak)
      gl.uniform1i(loc['lens.taps'], l.taps)
      gl.uniform1f(loc['lens.fringe'], l.fringe)
      gl.uniform1f(loc['lens.glow'], l.bloom)
      gl.uniform1f(loc['lens.vignette'], l.vignette)
      gl.uniform1f(loc['lens.grain'], l.grain)
      gl.uniform1f(loc['lens.seed'], l.seed)
      gl.uniform1f(loc['lens.reveal'], l.reveal)
      gl.uniform1f(loc['lens.exposure'], l.exposure)
      gl.uniform2f(loc['lens.aspect'], width / height, 1)
      pass(null, width, height)
      // let go of the targets, so the next frame never samples what it draws into
      gl.bindTexture(gl.TEXTURE_2D, null)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, null)
    },
  }
  return post
}
