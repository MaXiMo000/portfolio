// Keeps the worlds around the camera painted on the GPU and lets go of the rest. A world's images
// are decoded only while its textures are painted, a little per frame, so motion never stalls.
import { wrap } from './camera.ts'
import type { Engine } from './engine.ts'
import { load, unload } from './plates.ts'
import type { Theme, World } from './worlds.ts'

// Worlds kept painted, relative to the one on screen, most urgent first, and how sharp: the next world
// fills the screen at the end of the dive; the previous one only when scrolling back, and the one
// after next is still small through two portals.
const AROUND: [number, number][] = [[0, 1], [1, 1], [-1, 0.5], [2, 0.25]]
const BUDGET = 6 // milliseconds of painting per frame
const RETRY = 4000 // milliseconds before trying a failed world again
const THEMES: Theme[] = ['day', 'night']

// yield to the next frame; a hidden tab gets no frames, so it keeps painting on timers instead
const frame = () => new Promise((resolve) => (document.hidden ? setTimeout(resolve, 0) : requestAnimationFrame(resolve)))

/** `painted` is called whenever something new can be drawn. */
export function createResidency(engine: Engine, worlds: World[], theme: Theme, painted: () => void) {
  const n = worlds.length
  let world = 0, again = false, failed = false, running: Promise<void> | null = null
  let themes: Theme[] = [theme] // the theme on screen first, then one fading out
  let settled: () => void = () => {}
  const firstPaint = new Promise<void>((resolve) => { settled = resolve })

  /** One pass over the worlds to keep; stops early when the camera moves on. */
  async function pass() {
    const keep = new Map<number, number>()
    for (const [d, sharpness] of AROUND) if (!keep.has(wrap(world + d, n))) keep.set(wrap(world + d, n), sharpness)
    // Let go first: a warp through many worlds cuts passes short and must not stack them up.
    for (let i = 0; i < n; i++) {
      for (const t of THEMES) if (!keep.has(i) || !themes.includes(t)) engine.release(i, t)
    }
    for (const [i, sharpness] of keep) {
      for (const t of themes) {
        if (!engine.stale(i, t, sharpness)) continue
        try {
          await load(worlds[i].layers, t)
          while (!engine.paint(i, t, sharpness, performance.now() + BUDGET)) {
            painted()
            await frame()
            if (again) return // the camera moved on: plan again (what is painted stays painted)
          }
          if (i === world) settled()
        } catch {
          failed = true // a fetch failed (offline, say): try again on the next pass
        } finally {
          unload(worlds[i].layers, t)
          painted()
        }
        if (again) return
      }
    }
  }

  /** Brings every kept world up to date; resolves when nothing is left to paint. */
  function run() {
    again = true
    running ??= (async () => {
      try {
        while (again) {
          again = false
          failed = false
          await pass()
          if (failed && !again) await new Promise((resolve) => setTimeout(resolve, RETRY))
          if (failed) again = true
        }
      } finally {
        running = null
      }
    })()
    return running
  }

  return {
    /** Resolves once the first world on screen is painted. */
    ready: firstPaint,
    /** The world on screen changed. */
    at(i: number) {
      if (i === world) return
      world = i
      void run()
    },
    /** The canvas or panels changed: lay textures out again and repaint them. */
    relayout() {
      engine.layout()
      void run()
    },
    /** Paints the worlds around the camera in a new theme, keeping the old one to fade from. */
    switchTo(t: Theme) {
      themes = [t, themes[0]]
      return run()
    },
    /** The old theme has faded out. */
    settle() {
      themes = [themes[0]]
      void run()
    },
  }
}
