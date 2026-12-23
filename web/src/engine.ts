// WebGL2 compositor for the worlds. Each plate is a textured surface in the shape of its depth map.
// A world's openings (its portal and its doors) are holes cut in their plates; the world the path
// dives into is drawn through its opening under the stencil, recursively, until the hole is smaller
// than a pixel, and a door that opens in the world on top shows its own world one level deep. Motes
// float in each world's air, and the whole frame goes to the screen through the lens (post.ts).
// Short muted loops play over parts of some plates (the screens). What a frame shows is set by the
// scroll position, the path, the clock (for the motes, grain and loops), the scroll speed (for the
// zoom blur) and the opening pointed at.
import {
  AHEAD, LOOK, TAN, cameraAt, cropAt, diveCenter, diveProgress, geometries, lookWeight, nest, plateHeight, plateWidth, smooth, toward, viewAt, viewTan, visibleRect, waysInto, waysWithin, zoomRate,
  type Aim, type Frame, type Geom, type Rect, type Span, type View, type Way,
} from './camera.ts'
import { clipOf, startClip, stopClip, uploadFrame, type Clip } from './clips.ts'
import type { Pixels } from './compose.ts'
import { createMotes, type MoteView } from './motes.ts'
import { takeDepth } from './plates.ts'
import { createPost } from './post.ts'
import { createProgram, type Uniforms } from './program.ts'
import type { Route } from './route.ts'
import { FS, GONE, GRID, LEVELS, MAX_EXITS, VS, holeDistance } from './shader.ts'
import { textureSize, uploadTexture } from './textures.ts'
import type { Layer, Painter, Portal, Theme, World } from './worlds.ts'

const MAX_DEPTH = 6
const PEEK = 0.04 // how far a hovered opening draws the camera in, in worlds of scroll
const LEAN = 4 // how fast it does, 1/s
const IRIS = 0.3 // seconds for a door to open or close
const RETARGET = 0.4 // seconds the camera takes to turn toward a newly chosen opening
// A light runs round an opening's edge, in the colour of the world behind it: round every door once
// the view rests, then again every so many seconds and for this long, and round any opening under the pointer.
const GLEAM_EVERY = 8, GLEAM_FOR = 2.6
const GLEAM_TURNS = 0.42 // how often it goes round in a second
const GLEAM_FADE = 0.2 // seconds it takes to light up or go out
const GLEAM_LINE = 1 / 420 // the line's width, in screen heights; its glow reaches about ten times as far
const DETAIL = [3, 1.3] // sharper crops around a portal, in multiples of the opening's size, unless the portal lists its own
const FEATHER = 0.08 // detail crops fade out over this share of their size
const AMPLE = 2 // texels per pixel past which a sharper texture would show no more
const CROP_PAD = 0.2 // and are this much wider than the view they are for, which is about what fades
// Each plate is held twice: all that is ever seen of it, at this share of full detail, which is all it
// takes to look in from the worlds above; and only what is seen from within its world, in full.
const FAR = 0.5
const FAR_PAD = 0.01, FULL_PAD = 0.03 // how much further each reaches, as a share of the plate
const FULL_FEATHER = 0.02 // the full copy fades into the other over this share of its size
const MAX_TEXTURE = 4096 // or the device's limit, if lower
// A shaped plate is drawn as a mesh between the points its depth map has for it, or every second, fourth... one,
// over the part of it that is on screen: with cells of at least so many pixels, at most so many of them,
// and at most so many in a row.
const CELL = 4, CELLS = 64000, ACROSS = 600
const OFF = 2 // cells by which the mesh may be off the plate's surface, where it reaches past outlines
const NEAR = 1e-4 // nearest drawn depth, so geometry reaching past the camera is clipped
const SLICES = 64 // parts of the depth buffer: each shaped plate drawn takes the next, nearer one, so depths are only compared within a plate
const NUDGE = 0.002, CLIP_NUDGE = 0.1 // how much nearer a plate counts as than the openings in it, and its loops than the plate (shares of their distance)
// Focus blur, as the blur circle of something infinitely far, in screen heights: a touch at rest, more mid-dive.
const BLUR_REST = 0.003
const BLUR_DIVE = 0.012
const MAX_BLUR = 4 // in mip levels
const MOTE_DEPTH = 2 // motes and loops are drawn this many portals deep; past that they are under a pixel
const LEAVE = 0.25 // how soon a foreground point still in view near the end of a dive fades: whole at twice the handoff's distance from the opening
const SPREAD_EDGE = 0.25 // how wide the soft edge of a spreading theme is, in canvas heights
const TURN = 300 // ms a world takes to turn to a theme that has spread before it was painted in it
const CLIP_FADE = 400 // ms a loop takes to fade in over its still once it plays
const CLIP_IDLE = 1000 // ms a loop may go unseen before it pauses
const REPLAY = 1000 // ms before a paused loop on screen is played again, as the browser may refuse
// The lens, by day and by night: glow around light and the brightness where it starts, vignette, grain.
const LENS = { day: { bloom: 0.22, threshold: 0.82, vignette: 0.18, grain: 0.03 }, night: { bloom: 0.7, threshold: 0.6, vignette: 0.32, grain: 0.045 } }
const STREAK = 0.014 // zoom blur per unit of zoom speed (log-scale per second)
const MAX_STREAK = 0.12
const STREAK_TAPS = 12 // samples along the zoom blur
// Passing through a portal at speed, light floods in: within this much scroll of a handoff, at full
// strength from this zoom speed up.
const THRESHOLD = 0.045, THRESHOLD_SPEED = 2.5

/** Part of a plate, in its uv, or of the screen, in NDC. */
interface Box { x0: number; y0: number; x1: number; y1: number }
const box = (): Box => ({ x0: 0, y0: 0, x1: 0, y1: 0 })
/** The part of a rect that lies in a box; a speck at the box's edge when none does. */
function partIn(r: Rect, b: Box): Rect {
  const x = Math.min(Math.max(r.x, b.x0), b.x1 - 1e-3), y = Math.min(Math.max(r.y, b.y0), b.y1 - 1e-3)
  return { x, y, w: Math.max(Math.min(r.x + r.w, b.x1) - x, 1e-3), h: Math.max(Math.min(r.y + r.h, b.y1) - y, 1e-3) }
}
/** Which part of a plate a texture covers, and how sharp it is (texels per plate height). */
interface Cover { rect: Rect; feather: number; density: number }
interface Texture {
  exit: number // the opening a close-up crop is around, or -1
  least: number // painted only for a world kept sharper than this share of full detail
  most: number // and never sharper than this
  want: Cover // what the current layout asks for
  shown: (Cover | null)[] // by theme: what each theme's texture holds, as sharp as it was painted
  gl: (WebGLTexture | null)[] // by theme
  painted: number[] // by theme: the layout version it was painted for
  sharpness: number[] // by theme: the share of full detail it was painted at
  texels: number[]
}
/** A depth map (see shader.ts): the inverse depth at its first step and how much more it is at its last, its size, and its textures. */
interface DepthMap { url: string; at0: number; range: number; w: number; h: number; gl: WebGLTexture | null; mesh: WebGLTexture | null }
interface Plate {
  z: number // nearest depth
  far: number // furthest depth
  span: Span
  aspect: number
  drawn: Box // the part of it that holds pixels, and as far past it as the focus blur may spread them
  depth: DepthMap | null
  density?: Layer['density']
  paint: Painter
  textures: Texture[] // all of the plate, its full copy, then the crops around its openings
  chains: Texture[][] // by opening: what a dive through it draws of the plate, coarsest first
  clips: Clip[]
}
/** An opening as the engine draws it: its plate, the part of that which holds it and its soft edge, its shape, and the colour of the world behind it. */
interface Opening { layer: number; mask: Box; portal: Portal; color: [number, number, number] }
interface Scene {
  plates: Plate[]
  exits: Opening[]
  far: number
  released: number[] // by theme: how often its textures were freed
  turned: number // since when (performance.now()) it is painted in the current theme: until then it shows in the previous one, if it is painted in that
  laidOut: number // the layout version its textures were last laid out for
}

export interface Engine {
  /**
   * The canvas changed size (device pixels) or the panels moved; `aims` places each world's portal
   * on screen at its start view. Textures keep showing what they hold until they are painted again.
   */
  resize(width: number, height: number, aims?: Aim[]): void
  /** Counts every texture as stale: each must be laid out and painted afresh for the current size. */
  layout(): void
  /**
   * Whether world i has textures to paint for a theme at `sharpness` (1 is full detail, 0.5 half as
   * many texels across, enough to look into it from above): its plates, and the crops around opening
   * `crops` (-1 for none).
   */
  stale(i: number, theme: Theme, sharpness: number, crops: number): boolean
  /** Paints one of those stale textures, or uploads a depth map that comes before them; false once none is left (or the GPU context is lost). */
  paint(i: number, theme: Theme, sharpness: number, crops: number): Promise<boolean>
  /** Frees what world i holds for a theme beyond that sharpness and those crops. */
  trim(i: number, theme: Theme, sharpness: number, crops: number): void
  /** Frees world i's textures for a theme. */
  release(i: number, theme: Theme): void
  /** Frees world i's depth maps, once it shows in neither theme. */
  flatten(i: number): void
  /** The layers of world i whose depth maps it does not hold, for a load to fetch. */
  shapeless(i: number): Layer[]
  /** Draws scroll position u (in worlds; whole numbers are world starts). Unpainted plates are skipped. */
  render(u: number, lookX: number, lookY: number, fade: number, fx: Effects): void
  /** How far scroll position u has zoomed in along the path since its index 0, as a log-scale. */
  zoomAt(u: number): number
  /** The share of world i's plates, and of the crops around its portal, painted for a theme. */
  progress(i: number, theme: Theme): number
  /** Whether every plate of world i shows something, in the current theme or until then in the previous one. */
  painted(i: number): boolean
  /** Where each opening of the world on screen (by exit, the portal first) was in the last frame. */
  doors(): readonly PortalOnScreen[]
  /** How far the lens turns to look at opening e of world i: not at all on a screen that shows them all. */
  turnTo(i: number, e: number): Aim
  /** How fast the last frame was zooming, as a log-scale per second. */
  speed(): number
  /** Shows a theme; render's `fade` is then the share of the previous one still showing. */
  setTheme(theme: Theme): void
  /** The view does not need the previous theme any more: each world lets go of it once it shows in the current one. */
  settle(): void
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
  share: number // of the canvas's pixels across and down, how many the worlds are drawn with: fewer than all of them on a GPU that cannot keep up
  light: boolean // and if that is not enough: no glow, a cheaper zoom blur, half the motes, and outlines only as fine as the meshes
  pointer: [number, number] // in NDC, for the motes to part around
  push: number // 0..1: how strongly the pointer parts them
  hover: number // the opening of the world on screen under the pointer (by exit), or -1
  turn: Aim // how far the lens looks aside at rest, towards an opening (see camera.ts viewAt)
  resting: boolean // the view rests: now and then a light runs round its doors
  spare: number // ms of a frame that uploads may take: Infinity while nothing moves
  instant: boolean // openings open and the camera turns at once, where motion is not welcome
  from: [number, number] | null // where a new theme spreads from as a widening circle, in NDC; without one it fades in everywhere at once
}
const STILL: Effects = { time: 0, velocity: 0, reveal: 1, grain: false, share: 1, light: false, pointer: [0, 0], push: 0, live: false, hover: -1, turn: AHEAD, resting: false, spare: 0, instant: true, from: null }

/** An opening on screen: centre and half size in NDC (y up), and its place among the world's openings from left to right, which holds while the view sways. */
export interface PortalOnScreen { x: number; y: number; rx: number; ry: number; ellipse: boolean; order: number }

const themeIndex = (t: Theme) => (t === 'night' ? 1 : 0)
const THEME_NAMES: Theme[] = ['day', 'night']
const mix = (a: number, b: number, k: number) => a + (b - a) * k
/** `from` moved towards `to`, by at most `step`. */
const ease = (from: number, to: number, step: number) => from + Math.sign(to - from) * Math.min(Math.abs(to - from), step)

/** Draws the worlds along `route`. `restored` is called after a lost WebGL context comes back, with every texture to paint again. */
export function createEngine(canvas: HTMLCanvasElement, worlds: World[], route: Route, theme: Theme, restored: () => void): Engine | null {
  const ctx = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false }) // the offscreen target has the stencil
  if (!ctx) return null
  const gl: WebGL2RenderingContext = ctx

  const scenes: Scene[] = worlds.map((w) => {
    const plates = w.layers.map((l): Plate => ({
      z: l.z,
      far: l.depth?.far ?? l.z,
      span: l.span,
      aspect: l.span[0] / l.span[1],
      drawn: { x0: 0, y0: 0, x1: 1, y1: 1 },
      depth: l.depth ? { url: l.depth.url, at0: 1 / l.depth.near, range: 1 / l.depth.far - 1 / l.depth.near, w: 1, h: 1, gl: null, mesh: null } : null,
      density: l.density,
      paint: l.paint,
      textures: [],
      chains: [],
      clips: (l.clips ?? []).map(clipOf),
    }))
    if (w.exits.length > MAX_EXITS) throw new Error(`${w.id} has more than ${MAX_EXITS} openings`)
    const exits = w.exits.map(({ portal: p, to }): Opening => {
      const m = 1.1 // the opening and its soft edge
      const rgb = parseInt(worlds[to].color.slice(1), 16)
      return {
        layer: p.layer, mask: { x0: p.cx - p.hw * m, y0: p.cy - p.hh * m, x1: p.cx + p.hw * m, y1: p.cy + p.hh * m }, portal: p,
        color: [(rgb >> 16) / 255, ((rgb >> 8) & 255) / 255, (rgb & 255) / 255],
      }
    })
    return { plates, exits, far: Math.max(...plates.map((p) => p.far)), released: [0, 0], turned: -Infinity, laidOut: -1 }
  })

  let prog: WebGLProgram, loc: Uniforms, vao: WebGLVertexArrayObject
  let flatDepth: WebGLTexture | null = null
  const post = createPost(gl), motes = createMotes(gl, worlds)
  const maxTexture = Math.min(MAX_TEXTURE, gl.getParameter(gl.MAX_TEXTURE_SIZE) as number)
  let width = 1, height = 1, aspect = 1, vt = TAN, version = 0
  let cols = 1, rows = 1 // the pixels a frame is drawn with
  let geoms: Geom[][] = geometries(worlds, aspect) // by world, by exit
  const opened = worlds.map((w) => new Float32Array(w.exits.length)) // how far each door of the world on top is open
  const lit = new Float32Array(MAX_EXITS) // how brightly the edge of each opening of the world on top is lit
  const leaned = new Float32Array(MAX_EXITS) // how far the camera leans into each
  const top = { i: -1, k: NaN, e: 0, from: -1, since: 0 } // the world on top, the opening it dives through, and the one it turned from
  let restFrom = 0 // when (in Effects.time) the view last came to rest
  let active = themeIndex(theme), previous = 1 - active, fade = 0, lost = false
  let settled = true // whether nothing is left of the previous theme but what worlds still show

  function init() {
    ;({ prog, loc } = createProgram(gl, VS, FS, ['a_pos'], ['cells', 'levels', 'tex', 'feather', 'org', 's', 'ray', 'f', 'shift', 'pixel', 'depth', 'd', 'mesh', 'exact', 'a', 'b', 'mix', 'spread', 'mode', 'holes', 'radii', 'count', 'front', 'corners', 'alpha', 'fade', 'aspect', 'focus', 'gleam', 'line', 'near']))
    gl.useProgram(prog)
    gl.uniform1i(loc.d, 0)
    gl.uniform1i(loc.mesh, 1)
    gl.uniform1iv(loc.a, Array.from({ length: LEVELS }, (_, n) => 2 + n))
    gl.uniform1iv(loc.b, Array.from({ length: LEVELS }, (_, n) => 2 + LEVELS + n))

    const row = new Float32Array(4 * (ACROSS + 1)) // of cells, as one strip; a mesh is so many instances of it
    for (let i = 0; i <= ACROSS; i++) row.set([i, 0, i, 1], 4 * i)
    vao = gl.createVertexArray()!
    gl.bindVertexArray(vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, row, gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)

    flatDepth = gl.createTexture() // a single texel, all zeros, for plates that have no depth map
    gl.bindTexture(gl.TEXTURE_2D, flatDepth)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RG8, 1, 1)
    gl.clearColor(0.043, 0.043, 0.063, 1)
    gl.depthFunc(gl.LEQUAL)
    post.init()
    motes.init()
    for (const sc of scenes) {
      sc.released = sc.released.map((r) => r + 1) // an upload that was under way when the context was lost is void
      sc.turned = -Infinity
      for (const p of sc.plates) {
        if (p.depth) p.depth.gl = p.depth.mesh = null // uploaded with the world's textures (see paintNext)
        for (const t of p.textures) { t.gl = [null, null]; t.shown = [null, null]; t.painted = [-1, -1]; t.sharpness = [0, 0]; t.texels = [0, 0] }
        for (const c of p.clips) { c.gl = [null, null]; c.frame = [-1, -1]; c.texels = [0, 0] }
      }
    }
  }
  init()

  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true })
  canvas.addEventListener('webglcontextrestored', () => { lost = false; version++; init(); restored() })
  document.addEventListener('visibilitychange', () => { if (document.hidden) pauseClips(Infinity) })

  /**
   * Decides which part of each of world i's plates every texture covers, and how sharp it must be, for
   * this screen: when the world is next painted, so that the worlds are not all laid out in one frame.
   */
  function layOut(i: number) {
    const sc = scenes[i]
    if (sc.laidOut === version) return
    sc.laidOut = version
    sc.plates.forEach((p, j) => {
      const density = (p.span[1] * height * TAN) / vt // a plate's height on screen at the start view, in device pixels
      const { x, y, w, h } = worlds[i].layers[j].drawn ?? { x: 0, y: 0, w: 1, h: 1 }, my = (1.5 * 2 ** MAX_BLUR) / (density * FAR), mx = my / p.aspect
      // (what reaches an edge of the plate goes on past it)
      Object.assign(p.drawn, { x0: x > 0 ? x - mx : -Infinity, y0: y > 0 ? y - my : -Infinity, x1: x + w < 1 ? x + w + mx : Infinity, y1: y + h < 1 ? y + h + my : Infinity })
      const seenBy = (ways: Way[], pad: number) => partIn(visibleRect(worlds, geoms, i, p.z, p.far, p.span, aspect, ways, pad), p.drawn)
      const specs: { rect: Rect; density: number; feather: number; exit: number; least: number; most: number }[] = [
        { rect: seenBy(waysInto(worlds, i), FAR_PAD), density, feather: 0, exit: -1, least: 0, most: FAR },
        { rect: seenBy(waysWithin(worlds, i), FULL_PAD), density, feather: FULL_FEATHER, exit: -1, least: FAR, most: 1 },
      ]
      sc.exits.forEach(({ layer, portal }, e) => {
        if (layer !== j) return
        for (const k of portal.detail ?? DETAIL) { // coarsest first
          const { fill, rect } = cropAt(geoms[i][0], geoms[i][e], portal, p.span, k, aspect, CROP_PAD)
          const close = (plateHeight(portal.z, p.span) * height) / (2 * fill * vt) // but around a wide opening it may fill the screen before the dive begins
          specs.push({ rect, density: Math.max(density, close), feather: FEATHER, exit: e, least: 0, most: 1 })
        }
      })
      specs.forEach(({ rect, density, feather, exit, least, most }, k) => {
        const want = { rect, feather, density }
        if (p.textures[k]) Object.assign(p.textures[k], { want, exit })
        else p.textures[k] = { exit, least, most, want, shown: [null, null], gl: [null, null], painted: [-1, -1], sharpness: [0, 0], texels: [0, 0] }
      })
      p.chains = sc.exits.map((_, e) => p.textures.filter((t) => t.exit < 0 || t.exit === e))
    })
  }

  /** The share of full detail a texture is painted at for a world kept at `sharpness`. */
  const shareOf = (t: Texture, sharpness: number) => Math.min(sharpness, t.most)
  const isStale = (t: Texture, th: number, sharpness: number) => t.painted[th] !== version || t.sharpness[th] < shareOf(t, sharpness)
  /** Whether a world kept at `sharpness`, with the crops around opening `crops`, needs this texture. */
  const isWanted = (t: Texture, sharpness: number, crops: number) => sharpness > t.least && (t.exit < 0 || t.exit === crops)

  /** Lets go of one texture for a theme. */
  function drop(t: Texture, th: number) {
    gl.deleteTexture(t.gl[th])
    t.gl[th] = null
    t.shown[th] = null
    t.painted[th] = -1
    t.sharpness[th] = 0
    t.texels[th] = 0
  }

  /**
   * Paints one of world i's out-of-date textures for a theme, all of every plate before the rest, as
   * that is enough to show it; false once none is left. The pixels are painted elsewhere (see
   * compose.ts), so only their upload happens here, and a texture freed or a context lost meanwhile
   * drops them.
   */
  async function paintNext(i: number, th: number, sharpness: number, crops: number) {
    if (lost) return false
    layOut(i)
    const sc = scenes[i], released = sc.released[th]
    const upload = (pixels: Pixels, isDepth: boolean) => uploadTexture(gl, pixels, isDepth, () => spare, () => !lost && sc.released[th] === released)
    const flat = sc.plates.find((p) => p.depth && !p.depth.gl)?.depth
    if (flat) { // a plate is drawn as its depth map shapes it, so those come first
      const data = takeDepth(flat.url)
      if (!data) throw new Error(`${flat.url} is not loaded`)
      const map = await upload(data.map, true), mesh = await upload(data.mesh, true)
      if (map && mesh) Object.assign(flat, { w: data.map.w, h: data.map.h, gl: map, mesh })
      else gl.deleteTexture(map)
      return !lost
    }
    const most = Math.max(...sc.plates.map((p) => p.textures.length))
    for (let k = 0; k < most; k++) {
      for (const p of sc.plates) {
        const t = p.textures[k]
        if (!t || !isWanted(t, sharpness, crops) || !isStale(t, th, sharpness)) continue
        const want = t.want, at = version, theme = THEME_NAMES[th], share = shareOf(t, sharpness)
        // no sharper than the images it is painted from (they are decoded while this runs)
        const density = Math.min(want.density * share, p.density?.(want.rect, theme) ?? Infinity)
        const [w, h] = textureSize(want.rect, density, maxTexture, p.aspect)
        const tex = await upload(await p.paint(want.rect, w, h, theme, spare === Infinity), false)
        if (!tex) return !lost
        gl.deleteTexture(t.gl[th]) // what it held showed until now
        t.gl[th] = tex
        t.texels[th] = w * h
        t.shown[th] = { ...want, density }
        t.painted[th] = at // if the layout changed meanwhile, it shows what it holds and is painted again
        t.sharpness[th] = share
        if (th === active && sc.turned === Infinity && has(i, th)) sc.turned = performance.now()
        return true
      }
    }
    return false
  }

  /** Frees world i's textures for one theme; they are painted again when needed. */
  function release(i: number, th: number) {
    scenes[i].released[th]++
    if (th === previous) scenes[i].turned = -Infinity
    for (const p of scenes[i].plates) {
      for (const t of p.textures) drop(t, th)
      for (const c of p.clips) stopClip(gl, c, th)
    }
  }

  /** Frees world i's depth maps; they are uploaded again when needed. */
  function flatten(i: number) {
    for (const { depth } of scenes[i].plates) {
      if (!depth) continue
      gl.deleteTexture(depth.gl)
      gl.deleteTexture(depth.mesh)
      depth.gl = depth.mesh = null
    }
  }

  /** Pauses every loop not drawn since `before` (performance.now()). */
  function pauseClips(before: number) {
    for (const sc of scenes) for (const p of sc.plates) for (const c of p.clips) {
      if (c.seen < before) for (const v of c.video) if (v && !v.paused) v.pause()
    }
  }

  function bind(unit: number, texture: WebGLTexture | null) {
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, texture)
  }

  // Per-frame state, reused so that drawing allocates nothing.
  const cam: View = { x: 0, y: 0, z: 0, u: 0, v: 0 }
  const moteView: MoteView = {
    org: [0, 0, 0], s: 1, f: [1, 1], shift: [0, 0], focus: 1, blur: 0, px: 1, time: 0, mix: 0, life: 1,
    center: [0, 0], streak: 0, aspect: 1, pointer: [0, 0], push: 0, step: 1,
  }
  const screens: PortalOnScreen[][] = worlds.map((w) => w.exits.map(({ portal: p }) => {
    const [across, down] = w.layers[p.layer].span
    return { x: 0, y: 0, rx: 0, ry: 0, ellipse: p.shape === 'ellipse', order: (p.cx - 0.5) * across + 1e-3 * p.cy * down } // one above the other: the upper one first
  }))
  const other: View = { x: 0, y: 0, z: 0, u: 0, v: 0 }, further: View = { x: 0, y: 0, z: 0, u: 0, v: 0 }
  let dive = 0, lastSpeed = 0 // the root world's dive progress, and how fast it zooms
  let live = false, instant = false, now = 0 // whether loops play this frame, whether worlds open and turn at once, and its time (performance.now())
  let spare = Infinity // ms of a frame that uploads may take: all of it until the first frame is drawn
  let even = 0 // the share of the previous theme that shows everywhere alike
  const lens = { center: [0.5, 0.5] as [number, number], streak: 0, taps: STREAK_TAPS, fringe: 0, bloom: 0, threshold: 1, vignette: 0, grain: 0, seed: 0, reveal: 1, exposure: 1 }
  const boxes: Box[] = Array.from({ length: MAX_DEPTH + 1 }, box) // per depth: the part of the screen its world shows in
  Object.assign(boxes[0], { x0: -1, y0: -1, x1: 1, y1: 1 })
  let slice = 0 // slices of the depth buffer this frame has used
  // The plate being drawn: the part of it that is on screen, and the part of a rect of it that is; the
  // nearest distance at which it shows; and every how many of its depth map's pixels its mesh has a point.
  const seen = box(), part = box()
  let nearest = NEAR, step = GRID
  const frames: Frame[] = Array.from({ length: MAX_DEPTH + 1 }, () => ({ x: 0, y: 0, z: 0, s: 1 }))
  const xf = { sx: 0, sy: 0, ox: 0, oy: 0, w: 0 }

  /** Sets up drawing world frame F; false when all of it is behind the camera. */
  function enter(F: Frame, far: number) {
    gl.uniform3f(loc.org, F.x - cam.x, F.y - cam.y, cam.z - F.z)
    gl.uniform1f(loc.s, F.s)
    gl.uniform2f(loc.f, 1 / (vt * aspect), 1 / vt)
    gl.uniform2f(loc.shift, cam.u, cam.v)
    gl.uniform2f(loc.pixel, 2 / cols, 2 / rows)
    return cam.z - F.z + F.s * far > NEAR
  }

  /** Sets up drawing plate p, or only its plane at depth z (flat); false when it is all behind the camera. */
  function bindPlate(p: Plate, F: Frame, z?: number) {
    gl.uniform2f(loc.ray, 2 * TAN * p.span[0], 2 * TAN * p.span[1])
    gl.uniform1f(loc.aspect, p.aspect)
    gl.uniform1f(loc.near, NEAR)
    const map = z === undefined ? p.depth : null
    gl.uniform2f(loc.depth, map ? map.at0 : 1 / (z ?? p.z), map ? map.range : 0)
    bind(0, map ? map.gl : flatDepth)
    bind(1, map ? map.mesh : flatDepth)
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

  /** Widens `out` to the part of plate p that shows in part `on` of the screen, where it is at depth z. */
  function show(p: Plate, F: Frame, z: number, on: Box, out: Box) {
    flat(p, F, z)
    out.x0 = Math.min(out.x0, (on.x0 * xf.w - xf.ox) / xf.sx)
    out.x1 = Math.max(out.x1, (on.x1 * xf.w - xf.ox) / xf.sx)
    out.y0 = Math.min(out.y0, (on.y1 * xf.w - xf.oy) / xf.sy) // y runs up on screen, down on a plate
    out.y1 = Math.max(out.y1, (on.y0 * xf.w - xf.oy) / xf.sy)
  }

  function empty(b: Box) {
    b.x0 = b.y0 = Infinity
    b.x1 = b.y1 = -Infinity
  }

  /** Whether part b of a plate lies in a texture's inner part (inside its feather). */
  function holds({ rect: r, feather }: Cover, b: Box) {
    const ix = r.w * feather, iy = r.h * feather
    return r.x + ix <= b.x0 && r.x + r.w - ix >= b.x1 && r.y + iy <= b.y0 && r.y + r.h - iy >= b.y1
  }

  /** Sets `part` to what is on screen of rect r of the plate being drawn; false when nothing is. */
  function onScreen(r: Rect) {
    part.x0 = Math.max(seen.x0, r.x)
    part.x1 = Math.min(seen.x1, r.x + r.w)
    part.y0 = Math.max(seen.y0, r.y)
    part.y1 = Math.min(seen.y1, r.y + r.h)
    return part.x0 < part.x1 && part.y0 < part.y1
  }

  /** Sets `out` to the part of the screen, within `on`, that opening e of world i shows in, open by share o; false when it is off it. */
  function lookIn(i: number, e: number, o: number, F: Frame, on: Box, out: Box) {
    const { layer, portal: q } = scenes[i].exits[e], mx = 4 / cols, my = 4 / rows // and two pixels around it, for its soft edge
    flat(scenes[i].plates[layer], F, geoms[i][e].zp)
    out.x0 = Math.max(on.x0, (xf.sx * (q.cx - q.hw * o) + xf.ox) / xf.w - mx)
    out.x1 = Math.min(on.x1, (xf.sx * (q.cx + q.hw * o) + xf.ox) / xf.w + mx)
    out.y0 = Math.max(on.y0, (xf.sy * (q.cy + q.hh * o) + xf.oy) / xf.w - my)
    out.y1 = Math.min(on.y1, (xf.sy * (q.cy - q.hh * o) + xf.oy) / xf.w + my)
    return out.x0 < out.x1 && out.y0 < out.y1
  }

  /** Whether the opening covers the whole screen with two pixels to spare; xf must hold the portal's plane. */
  function openingCovers(p: Portal, aspectOfPlate: number) {
    const px = (2 * xf.w) / (-xf.sy * rows)
    for (let c = 0; c < 4; c++) {
      const u = ((c & 1 ? 1 : -1) * xf.w - xf.ox) / xf.sx, v = ((c & 2 ? 1 : -1) * xf.w - xf.oy) / xf.sy
      if (holeDistance(p, aspectOfPlate, u * aspectOfPlate, v) > -2 * px) return false
    }
    return true
  }

  /**
   * Draws part b of a plate: in one piece when it is flat, or as the mesh of its depth map around that
   * part, so that whichever part is drawn has the same shape. The mesh goes on for as many cells more as
   * it may be off the plate's surface (see meet() in shader.ts).
   */
  function draw(b: Box, mode: number, map: DepthMap | null) {
    let across = 1, down = 1
    if (map) {
      const w = step / map.w, h = step / map.h, x = 0.5 / map.w, y = 0.5 / map.h // the points are the middles of its pixels
      const i = Math.floor((b.x0 - x) / w) - OFF, j = Math.floor((b.y0 - y) / h) - OFF
      across = Math.ceil((b.x1 - x) / w) + OFF - i
      down = Math.ceil((b.y1 - y) / h) + OFF - j
      gl.uniform4f(loc.cells, x + i * w, y + j * h, w, h)
    } else gl.uniform4f(loc.cells, b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0)
    gl.uniform1i(loc.mode, mode)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 2 * across + 2, down)
  }

  /**
   * As the camera moves, parts of a shaped plate slide behind nearer ones: those must hide them, and so
   * must the openings cut in it, whose places are marked here first.
   */
  function startDepth(p: Plate, F: Frame) {
    slice = Math.min(slice + 1, SLICES)
    gl.depthRange(1 - slice / SLICES, 1 - (slice - 1) / SLICES)
    gl.enable(gl.DEPTH_TEST)
    for (let h = 0; h < cut.n; h++) {
      bindPlate(p, F, geoms[cut.i][cut.e[h]].zp)
      gl.uniform1f(loc.near, nearest * (1 - NUDGE))
      draw(scenes[cut.i].exits[cut.e[h]].mask, 2, null)
    }
    if (cut.n) bindPlate(p, F)
  }

  /** Puts a theme's texture that covers rect r of the plate at its level n. */
  function setLevel(th: number, n: number, r: Rect, feather: number, texture: WebGLTexture | null) {
    if (th === previous) n += LEVELS
    rects[4 * n] = r.x
    rects[4 * n + 1] = r.y
    rects[4 * n + 2] = r.w
    rects[4 * n + 3] = r.h
    feathers[n] = feather
    bind(2 + n, texture)
  }

  /** Draws part b of the plate with so many levels of the current theme's textures and of the previous one's, showing by share `alpha`. */
  function drawLevels(b: Box, now: number, old: number, alpha: number, map: DepthMap | null) {
    gl.uniform2i(loc.levels, now, old)
    gl.uniform4fv(loc.tex, rects)
    gl.uniform1fv(loc.feather, feathers)
    gl.uniform1f(loc.alpha, alpha)
    draw(b, cut.n ? 1 : 0, map)
  }

  /** Draws a plate's loops for a theme over it, each once it has a frame. */
  function drawClips(p: Plate, th: number) {
    for (const c of p.clips) {
      if (!onScreen(c.rect)) continue
      c.seen = now
      const v = c.video[th] ?? (live && th === active ? startClip(c, th) : null)
      if (!v) continue
      if (live && v.paused && now >= c.again) {
        c.again = now + REPLAY
        v.play().catch(() => {}) // refused (a phone saving power, say): the still stays
      }
      uploadFrame(gl, c, th, v)
      if (c.frame[th] < 0) continue
      if (c.since[th] < 0) c.since[th] = now
      setLevel(th, 0, c.rect, c.feather, c.gl[th])
      drawLevels(part, th === active ? 1 : 0, th === active ? 0 : 1, smooth(0, CLIP_FADE, now - c.since[th]), p.depth)
    }
  }

  /** How much of the previous theme a world still shows, even where the current one has spread. */
  const lag = (sc: Scene) => (sc.turned === Infinity ? 1 : instant ? 0 : 1 - smooth(0, TURN, now - sc.turned))

  /**
   * Binds a theme's textures for the part of a plate that is on screen, from the coarsest to the sharpest,
   * and returns how many. Those a sharper one hides are left out, and so are those sharper than the
   * screen can show, where the plate is `tall` pixels high.
   */
  function setLevels(chain: Texture[], th: number, tall: number) {
    let first = 0, last = chain.length - 1, levels = 0
    for (let n = last; n > 0; n--) {
      const c = chain[n].shown[th]
      if (c && holds(c, seen)) { first = n; break }
    }
    for (let n = first; n < last; n++) if ((chain[n].shown[th]?.density ?? 0) >= AMPLE * tall) last = n
    for (let n = first; n <= last; n++) {
      const c = chain[n].shown[th]
      if (levels && last - n > LEVELS - 2) continue // one of those between the coarsest and the sharpest, which are enough
      if (c && (!levels || onScreen(c.rect))) setLevel(th, levels, c.rect, levels++ ? c.feather : 0, chain[n].gl[th]) // the coarsest goes on past its edges
    }
    return levels
  }

  /** How far off a point at depth z of a foreground plate is once it has faded, with the opening behind it at depth zp. */
  const gone = (F: Frame, z: number, zp: number) => GONE * Math.min(F.s * z, cam.z - F.z + F.s * zp)

  /**
   * Draws the part of plate p that shows in part `on` of the screen, on the way through opening `exit`
   * (at depth zFocus), with share `late` of it still in the previous theme.
   */
  function drawPlate(p: Plate, F: Frame, on: Box, zFocus: number, front: boolean, clips: boolean, exit: number, late: number) {
    if (!bindPlate(p, F)) return
    const map = p.depth, w = cam.z - F.z
    nearest = w + F.s * p.z
    // short of its nearest point by enough for the nudges, or of where all has faded away or left the screen
    if (map) nearest = Math.max(0.9 * nearest, front ? gone(F, p.z, zFocus) : 0.05 * (w + F.s * zFocus), NEAR)
    empty(seen)
    show(p, F, Math.max(p.z, (nearest - w) / F.s), on, seen)
    const tall = (-xf.sy * rows) / (2 * xf.w) // the plate's height on screen there, in pixels
    show(p, F, p.far, on, seen)
    seen.x0 = Math.max(seen.x0, p.drawn.x0)
    seen.y0 = Math.max(seen.y0, p.drawn.y0)
    seen.x1 = Math.min(seen.x1, p.drawn.x1)
    seen.y1 = Math.min(seen.y1, p.drawn.y1)
    if (seen.x0 >= seen.x1 || seen.y0 >= seen.y1) return // nothing of it is in view
    const chain = p.chains[exit] ?? [] // none before the world is first laid out
    if (map) {
      const across = (seen.x1 - seen.x0) * map.w, down = (seen.y1 - seen.y0) * map.h
      step = GRID
      while (step * tall < CELL * map.h || across * down > CELLS * step * step || across > (ACROSS - 2 * OFF - 2) * step) step *= 2
      startDepth(p, F)
    }
    const levels = late < 1 ? setLevels(chain, active, tall) : 0, old = late > 0 || fade > 0 ? setLevels(chain, previous, tall) : 0
    if (levels || old) {
      gl.uniform1f(loc.mix, !old ? -1 : levels ? Math.max(even, late) : 1)
      if (map) gl.uniform1f(loc.near, nearest)
      drawLevels(seen, levels, old, 1, map)
      if (clips) {
        if (map) gl.uniform1f(loc.near, nearest * (1 + CLIP_NUDGE))
        if (old) drawClips(p, previous)
        if (levels) drawClips(p, active)
      }
    }
    gl.disable(gl.DEPTH_TEST)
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
    v.px = rows / 2
    v.mix = Math.max(fade, lag(scenes[i]))
    v.life = depth === 0 ? 1 - smooth(0.88, 1, dive) : 1 // the root world's motes leave before its handoff
    motes.draw(i, from, to, v, THEME_NAMES[active], THEME_NAMES[previous])
    gl.useProgram(prog)
    gl.bindVertexArray(vao)
    return to
  }

  const holes = new Float32Array(MAX_EXITS * 4), radii = new Float32Array(MAX_EXITS * 2)
  const rects = new Float32Array(2 * LEVELS * 4), feathers = new Float32Array(2 * LEVELS) // where each level of the plate being drawn is on it, and how it fades in: the current theme's, then the previous one's

  /** Cuts n openings of world i (exits e[0..n), each opened by share o[h]) in the plate they share. */
  function setHoles(i: number, e: Int32Array, o: Float32Array, n: number) {
    for (let h = 0; h < n; h++) {
      const q = scenes[i].exits[e[h]].portal, a = scenes[i].plates[q.layer].aspect
      holes[4 * h] = q.cx * a
      holes[4 * h + 1] = q.cy
      holes[4 * h + 2] = q.hw * a * o[h]
      holes[4 * h + 3] = q.hh * o[h]
      radii[2 * h] = q.shape === 'ellipse' ? -1 : q.r * a * o[h]
      radii[2 * h + 1] = q.shape === 'arch' ? 0 : radii[2 * h]
    }
    gl.uniform4fv(loc.holes, holes)
    gl.uniform2fv(loc.radii, radii)
    gl.uniform1i(loc.count, n)
  }

  /** Leaves out what is behind opening q (on plate p, at depth z), as the world beyond is drawn over that. */
  function setFront(q: Portal, p: Plate, F: Frame, z: number) {
    flat(p, F, z)
    const x = cols / (2 * xf.w), y = rows / (2 * xf.w), r = q.shape === 'ellipse' ? -1 : q.r * xf.sx * x
    gl.uniform4f(loc.front, (xf.sx * q.cx + xf.ox + xf.w) * x, -(xf.sy * q.cy + xf.oy + xf.w) * y, xf.sx * q.hw * x, -xf.sy * q.hh * y)
    gl.uniform2f(loc.corners, r, q.shape === 'arch' ? 0 : r)
  }

  /** Whether every plate of world i has something to show in a theme. */
  function has(i: number, th: number) {
    for (const p of scenes[i].plates) if (!p.textures[0]?.shown[th]) return false
    return true
  }
  const painted = (i: number) => has(i, active) || has(i, previous)

  /** Lets go of what is left of the previous theme, a world a frame where they turn one by one, once each has turned to the current one. */
  function letGo() {
    settled = true
    for (let i = 0; i < scenes.length; i++) {
      if (!scenes[i].plates.some((p) => p.textures.some((t) => t.gl[previous]))) continue
      settled = false
      if (lag(scenes[i]) > 0) continue
      release(i, previous)
      if (!instant) return
    }
  }

  /** Writes (inc) or erases (dec) opening e of world i on the stencil, at its plate's plane. */
  function mark(i: number, e: number, open: number, F: Frame, level: number, inc: boolean) {
    const sc = scenes[i]
    bindPlate(sc.plates[sc.exits[e].layer], F, geoms[i][e].zp)
    one.e[0] = e
    one.o[0] = open
    setHoles(i, one.e, one.o, 1)
    gl.colorMask(false, false, false, false)
    gl.stencilFunc(gl.EQUAL, inc ? level : level + 1, 0xff)
    gl.stencilOp(gl.KEEP, gl.KEEP, inc ? gl.INCR : gl.DECR)
    draw(sc.exits[e].mask, 2, null)
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP)
    gl.colorMask(true, true, true, true)
  }

  const rim = box()

  /** Lights the edge of opening e of world i, on its plate's plane. */
  function gleam(i: number, e: number, F: Frame, time: number) {
    const { layer, portal: p, color } = scenes[i].exits[e], plate = scenes[i].plates[layer], z = geoms[i][e].zp
    if (!bindPlate(plate, F, z) || !flat(plate, F, z)) return
    const reach = 24 * GLEAM_LINE * xf.w, mx = reach / (xf.sx * aspect), my = -reach / xf.sy // as far as the glow shows, in plate uv
    rim.x0 = p.cx - p.hw - mx
    rim.y0 = p.cy - p.hh - my
    rim.x1 = p.cx + p.hw + mx
    rim.y1 = p.cy + p.hh + my
    one.e[0] = e
    one.o[0] = 1
    setHoles(i, one.e, one.o, 1)
    gl.uniform4f(loc.gleam, color[0] * lit[e], color[1] * lit[e], color[2] * lit[e], (time - restFrom) * GLEAM_TURNS)
    draw(rim, 3, null)
  }

  // per depth: the openings drawn open (their exits) and how far each is open
  const shown = Array.from({ length: MAX_DEPTH + 1 }, () => ({ e: new Int32Array(MAX_EXITS), o: new Float32Array(MAX_EXITS), n: 0 }))
  const one = { e: new Int32Array(1), o: new Float32Array(1) }
  const cut = { i: 0, e: new Int32Array(MAX_EXITS), o: new Float32Array(MAX_EXITS), n: 0 } // the openings cut in the plate being drawn, of world i

  /**
   * Draws world i in frame F on stencil `level`. On the path (k its index there) it dives through
   * route.exit(k) and the world beyond is drawn through that opening; its portal, and at the top level
   * a door that is open (under the pointer, say), show their worlds one level deep. Off the path (k
   * null) every opening stays shut. Openings are drawn plate by plate, far to near: each one's world
   * goes on the stencil before the plate it is cut in, and comes off it again so the next one has the
   * level.
   */
  function drawWorld(i: number, k: number | null, F: Frame, level: number, depth: number) {
    const sc = scenes[i], x = worlds[i].exits
    if (!enter(F, sc.far)) return
    const clips = depth <= MOTE_DEPTH, on = boxes[depth], late = lag(sc)
    const te = k === null ? -1 : route.exit(k), main = te < 0 ? 0 : te
    const at = shown[depth]
    at.n = 0
    if (k !== null && depth < MAX_DEPTH) {
      for (let e = 0; e < x.length; e++) {
        const o = depth === 0 ? opened[i][e] : e === te || e === 0 ? 1 : 0
        if (o < 1e-3) continue
        const g = geoms[i][e], dist = cam.z - (F.z - F.s * g.zp)
        // until the world beyond is painted, and while under a pixel, it stays shut and shows its own render (a lit screen, say)
        if (dist <= 0 || (F.s * Math.max(g.a, g.b) * o * rows) / (2 * vt * dist) <= 0.5 || !lookIn(i, e, o, F, on, boxes[depth + 1]) || !painted(x[e].to)) continue
        at.e[at.n] = e
        at.o[at.n] = o
        at.n++
      }
    }
    const tl = sc.exits[main].layer, g = geoms[i][main], ahead = cam.z - (F.z - F.s * g.zp)
    let wide = false, covered = false // the opening dived through is all open; and it fills the screen: nothing of this world shows around it
    for (let h = 0; h < at.n; h++) if (at.e[h] === te && at.o[h] >= 1) wide = true
    if (wide) covered = flat(sc.plates[tl], F, g.zp) && openingCovers(sc.exits[te].portal, sc.plates[tl].aspect)
    let drawn = 0 // motes drawn so far, far to near
    for (let j = 0; j < sc.plates.length; j++) {
      const p = sc.plates[j], front = j > tl
      for (let h = 0; h < at.n; h++) {
        const e = at.e[h]
        if (sc.exits[e].layer !== j) continue
        const to = x[e].to, F2 = nest(F, geoms[i][e], geoms[to][0], frames[depth + 1])
        lookIn(i, e, at.o[h], F, on, boxes[depth + 1])
        if (e === te && covered) {
          drawWorld(to, k! + 1, F2, level, depth + 1)
        } else {
          mark(i, e, at.o[h], F, level, true)
          drawWorld(to, e === te ? k! + 1 : null, F2, level + 1, depth + 1)
          enter(F, sc.far)
          mark(i, e, at.o[h], F, level, false)
        }
        enter(F, sc.far)
      }
      if (covered && j <= tl) continue
      gl.stencilFunc(gl.EQUAL, level, 0xff)
      gl.uniform2f(loc.fade, front ? ahead : 0, GONE + LEAVE * (ahead / (F.s * g.dh) - 1))
      if (front) {
        drawn = drawMotes(i, F, depth, drawn, motes.behind(i, p.z)) // motes are drawn far to near, each before the plates in front of it
        if (cam.z - (F.z - F.s * p.far) <= gone(F, p.far, g.zp)) continue // every point of it has faded
      }
      cut.i = i
      cut.n = 0
      for (let h = 0; h < at.n; h++) {
        if (sc.exits[at.e[h]].layer !== j) continue
        cut.e[cut.n] = at.e[h]
        cut.o[cut.n++] = at.o[h]
      }
      setHoles(i, cut.e, cut.o, cut.n)
      if (wide && j < tl) setFront(sc.exits[te].portal, sc.plates[tl], F, g.zp)
      drawPlate(p, F, on, g.zp, front, clips, main, late)
      gl.uniform4f(loc.front, 0, 0, 0, 0)
      if (depth === 0) for (let e = 0; e < x.length; e++) if (lit[e] > 0 && sc.exits[e].layer === j) gleam(i, e, F, moteView.time)
    }
    drawMotes(i, F, depth, drawn, motes.behind(i, 0))
    gl.uniform2f(loc.fade, 0, 0)
  }

  /**
   * Focus and the lens centre follow the opening ahead, then hand over to the next one's by the end
   * of the dive, so both match the next world's start view. The blur deepens mid-dive, more so the
   * faster the dive goes.
   */
  function focus(k: number, t: number, speed: number) {
    const g = geoms[route.world(k)][route.exit(k)], j = route.world(k + 1), next = geoms[j][route.exit(k + 1)]
    const own = cam.z + g.zp
    const F = nest(frames[0], g, geoms[j][0], frames[1])
    const ahead = cam.z - F.z + F.s * next.zp
    const h = smooth(0.55, 1, t)
    moteView.focus = Math.exp(Math.log(own) + (Math.log(ahead) - Math.log(own)) * h)
    diveCenter(g, next, F, h, cam, aspect, moteView.center)
    lens.center[0] = 0.5 + 0.5 * moteView.center[0]
    lens.center[1] = 0.5 + 0.5 * moteView.center[1]
    moteView.blur = (BLUR_REST + BLUR_DIVE * Math.sin(Math.PI * t) ** 2 * (0.35 + 0.65 * Math.min(1, speed / 2.5))) * rows
    gl.uniform3f(loc.focus, moteView.focus, moteView.blur, MAX_BLUR)
  }

  // where the centre of opening g is on screen, in NDC
  const across = (g: Geom) => (g.x - cam.x) / (vt * aspect * (cam.z + g.zp)) + cam.u
  const up = (g: Geom) => (g.y - cam.y) / (vt * (cam.z + g.zp)) + cam.v

  /** Draws the camera a share w of a small step along the dive through g, which stays where it is on screen: less and less near its plane, which a dive through an opening behind it passes. */
  function lean(g: Geom, f: number, lookX: number, lookY: number, w: number) {
    w *= smooth(0.1, 0.5, (cam.z + g.zp) / g.zp)
    if (!w) return
    const x = across(g), y = up(g)
    cameraAt(g, diveProgress(f, g), lookX, lookY, other)
    cameraAt(g, diveProgress(Math.min(f + PEEK, 1), g), lookX, lookY, further)
    cam.x += (further.x - other.x) * w
    cam.y += (further.y - other.y) * w
    cam.z += (further.z - other.z) * w
    cam.u += x - across(g)
    cam.v += y - up(g)
  }

  function render(u: number, lookX: number, lookY: number, fadeShare: number, fx: Effects) {
    fade = fadeShare
    live = fx.live
    instant = fx.instant
    spare = fx.spare
    const before = now
    now = performance.now()
    const dt = Math.min(Math.max(now - before, 0), 100) / 1000
    const k = Math.floor(u), f = u - k, i = route.world(k), te = route.exit(k), g = geoms[i][te]
    const x = worlds[i].exits
    if (i !== top.i || k !== top.k) { // a new world on top: its portal and the opening the path dives through already show what lies beyond, if it is painted
      opened[i].fill(0)
      opened[i][0] = Number(painted(x[0].to))
      opened[i][te] = Number(painted(x[te].to))
      lit.fill(0)
      leaned.fill(0)
      Object.assign(top, { i, k, e: te, from: -1 })
    }
    // the portal opens like an iris once the world beyond is painted; so does a door, under the
    // pointer or once chosen, and it closes again after
    if (!fx.resting) restFrom = fx.time
    const shine = fx.resting && (fx.time - restFrom) % GLEAM_EVERY < GLEAM_FOR // its doors light up now
    const near = 1 - smooth(0.1, 0.4, f) // an edge's light goes out as the dive passes through it
    for (let e = 0; e < x.length; e++) {
      opened[i][e] = painted(x[e].to) ? ease(opened[i][e], e === 0 || e === te || e === fx.hover ? 1 : 0, fx.instant ? 1 : dt / IRIS) : 0
      lit[e] = ease(lit[e], e === fx.hover || (shine && e > 0) ? near : 0, fx.instant ? 1 : dt / GLEAM_FADE)
      leaned[e] = fx.instant ? 0 : mix(leaned[e], e === fx.hover ? 1 : 0, 1 - Math.exp(-dt * LEAN))
    }
    if (te !== top.e) Object.assign(top, { from: top.e, e: te, since: now }) // turns toward a newly chosen opening
    const look = lookWeight(f) * LOOK, lx = lookX * look, ly = lookY * look
    const t = diveProgress(f, g), speed = Math.abs(fx.velocity) * zoomRate(f, g) // log-scale per second
    dive = t
    lastSpeed = speed
    viewAt(geoms[i][0], g, f, lx, ly, cam, fx.turn)
    const turned = top.from >= 0 && !fx.instant ? smooth(0, RETARGET * 1000, now - top.since) : 1
    if (turned < 1) toward(cam, viewAt(geoms[i][0], geoms[i][top.from], f, lx, ly, other, fx.turn), 1 - turned)
    for (let e = 0; e < x.length; e++) if (leaned[e] > 1e-3) lean(geoms[i][e], f, lx, ly, leaned[e] * smooth(0, 0.08, f))

    // every opening on screen, for picking
    for (let e = 0; e < x.length; e++) {
      const s = screens[i][e], ge = geoms[i][e], w = cam.z + ge.zp
      s.x = across(ge)
      s.y = up(ge)
      s.rx = ge.a / (vt * aspect * w)
      s.ry = ge.b / (vt * w)
    }
    if (lost) return
    const night = smooth(0.6, 1, active ? 1 - fade : fade) // the night's lens would have what still shows by day glare
    lens.streak = Math.min(speed * STREAK, MAX_STREAK)
    const v = moteView
    v.time = fx.time
    v.streak = lens.streak
    v.aspect = aspect
    v.pointer[0] = fx.pointer[0]
    v.pointer[1] = fx.pointer[1]
    v.push = fx.push
    v.step = fx.light ? 2 : 1

    cols = Math.ceil(width * fx.share)
    rows = Math.ceil(height * fx.share)
    post.begin(cols, rows)
    gl.useProgram(prog)
    gl.bindVertexArray(vao)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA) // textures are premultiplied
    gl.enable(gl.STENCIL_TEST)
    if (!settled) letGo()
    even = fx.from ? 0 : fade
    if (fade > 0 && fx.from) {
      const x = ((fx.from[0] + 1) / 2) * cols, y = ((fx.from[1] + 1) / 2) * rows, soft = SPREAD_EDGE * rows
      gl.uniform4f(loc.spread, x, y, (1 - fade) * (Math.hypot(Math.max(x, cols - x), Math.max(y, rows - y)) + soft), soft)
    } else gl.uniform4f(loc.spread, 0, 0, 0, 0)
    gl.uniform1i(loc.exact, fx.light ? 0 : 1)
    gl.uniform1f(loc.line, GLEAM_LINE * rows)
    focus(k, t, speed)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT)
    slice = 0
    drawWorld(i, k, frames[0], 0, 0)
    pauseClips(live ? now - CLIP_IDLE : Infinity)

    lens.fringe = 0.0012 + 0.1 * lens.streak
    const h = Math.min(f, 1 - f) / THRESHOLD, flood = Math.exp(-h * h) * Math.min(1, speed / THRESHOLD_SPEED) // the same either side of a handoff
    lens.exposure = 1 + 0.18 * flood
    lens.bloom = fx.light ? 0 : mix(LENS.day.bloom, LENS.night.bloom, night) + 0.7 * flood
    lens.taps = Math.round(STREAK_TAPS * (fx.light ? 0.5 : fx.share))
    lens.threshold = mix(LENS.day.threshold, LENS.night.threshold, night) - 0.25 * flood
    lens.vignette = mix(LENS.day.vignette, LENS.night.vignette, night)
    lens.grain = fx.grain ? mix(LENS.day.grain, LENS.night.grain, night) : 0
    lens.seed = Math.floor(fx.time * 24) % 1000 // grain at film's 24 frames a second
    lens.reveal = fx.reveal
    post.end(lens)
  }

  /** Log-scale zoomed along the path from its index 0 to scroll position u. */
  function zoomAt(u: number) {
    const k = Math.floor(u), hop = (j: number) => geoms[route.world(j)][route.exit(j)]
    let z = 0
    for (let j = 0; j < k; j++) z += hop(j).zoom
    for (let j = k; j < 0; j++) z -= hop(j).zoom
    return z + diveProgress(u - k, hop(k)) * hop(k).zoom
  }

  return {
    resize(w, h, aims) {
      width = w
      height = h
      aspect = w / h
      vt = viewTan(aspect)
      geoms = geometries(worlds, aspect, aims)
      post.resize(w, h)
    },
    layout: () => { version++ },
    stale(i, t, sharpness, crops) {
      layOut(i)
      return scenes[i].plates.some((p) => p.textures.some((x) => isWanted(x, sharpness, crops) && isStale(x, themeIndex(t), sharpness)))
    },
    paint: (i, t, sharpness, crops) => paintNext(i, themeIndex(t), sharpness, crops),
    trim(i, t, sharpness, crops) {
      for (const p of scenes[i].plates) for (const x of p.textures) if (!isWanted(x, sharpness, crops) && x.gl[themeIndex(t)]) drop(x, themeIndex(t))
    },
    release: (i, t) => release(i, themeIndex(t)),
    flatten,
    shapeless: (i) => worlds[i].layers.filter((_, j) => scenes[i].plates[j].depth?.gl === null),
    render,
    zoomAt,
    painted,
    doors: () => screens[Math.max(0, top.i)],
    turnTo: (i, e) => geoms[i][e].turn,
    speed: () => lastSpeed,
    progress(i, t) {
      const th = themeIndex(t)
      let all = 0, done = 0
      for (const p of scenes[i].plates) for (const x of p.textures) if (isWanted(x, 1, 0)) { all++; if (!isStale(x, th, 1)) done++ }
      return all ? done / all : 0
    },
    setTheme(t) {
      active = themeIndex(t)
      previous = 1 - active
      settled = true
      scenes.forEach((sc, i) => { sc.turned = has(i, active) || !has(i, previous) ? -Infinity : Infinity })
    },
    settle: () => { settled = false },
    snapshot(u) {
      render(u, 0, 0, 0, STILL)
      const px = new Uint8Array(width * height * 4)
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, px)
      return px
    },
    memory() {
      let bytes = 0
      for (const p of scenes.flatMap((sc) => sc.plates)) {
        for (const { texels } of [...p.textures, ...p.clips]) bytes += ((texels[0] + texels[1]) * 4 * 4) / 3 // RGBA8, plus a third for mipmaps
        if (p.depth?.gl) bytes += 2 * (1 + 1 / GRID ** 2) * p.depth.w * p.depth.h
      }
      return bytes / 1e6
    },
  }
}
