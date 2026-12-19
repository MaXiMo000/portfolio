// Keeps the worlds around the camera painted on the GPU and lets go of the rest. A world's images
// are decoded only while its textures are painted, and both happen off the frame (see compose.ts),
// so motion never stalls.
import { wrap } from './camera.ts'
import type { Engine } from './engine.ts'
import { load, unload } from './plates.ts'
import type { Theme, World } from './worlds.ts'

// Worlds kept painted, relative to the one on screen, most urgent first, and how sharp: the next world
// fills the screen at the end of the dive; the previous one only when scrolling back, and the one
// after next is still small through two portals.
const AROUND: [number, number][] = [[0, 1], [1, 1], [-1, 0.5], [2, 0.25]]
const AROUND_LITE = AROUND.slice(0, 2) // on a slow connection, only what the next dive needs
const RETRY = 4000 // milliseconds before trying a failed world again
const THEMES: Theme[] = ['day', 'night']

/** Starts at world `first`; `lite` keeps fewer worlds; `painted` is called whenever something new can be drawn. */
export function createResidency(engine: Engine, worlds: World[], theme: Theme, first: number, lite: boolean, painted: () => void) {
  const n = worlds.length, around = lite ? AROUND_LITE : AROUND
  let world = first, again = false, failed = false, running: Promise<void> | null = null
  let replan = () => {} // cuts short the download a pass is waiting on
  let themes: Theme[] = [theme] // the theme on screen first, then one fading out
  let settled: () => void = () => {}
  const firstPaint = new Promise<void>((resolve) => { settled = resolve })
  let switching: { theme: Theme; shown: () => void } | null = null // a theme switch waiting for the world on screen

  /** World i is painted in theme t: the first paint, or a theme switch, may go ahead once that is the world on screen. */
  function reached(i: number, t: Theme) {
    if (i !== world) return
    settled()
    if (switching?.theme === t) {
      switching.shown()
      switching = null
    }
  }

  /** One pass over the worlds to keep; stops early when the camera moves on. */
  async function pass() {
    const keep = new Map<number, number>()
    for (const [d, sharpness] of around) if (!keep.has(wrap(world + d, n))) keep.set(wrap(world + d, n), sharpness)
    // Let go first: a warp through many worlds cuts passes short and must not stack them up.
    for (let i = 0; i < n; i++) {
      for (const t of THEMES) if (!keep.has(i) || !themes.includes(t)) engine.release(i, t)
    }
    for (const [i, sharpness] of keep) {
      for (const t of themes) {
        if (!engine.stale(i, t, sharpness)) {
          reached(i, t)
          continue
        }
        const layers = worlds[i].layers
        try {
          const loading = load(layers, t), loaded = loading.then(() => true)
          loaded.catch(() => {}) // a failure is caught below, or after it was left behind
          const moved = new Promise<boolean>((resolve) => { replan = () => resolve(false) })
          if (!(await Promise.race([loaded, moved]))) {
            // the camera moved on (or the theme changed) mid-download: plan again, and let this one finish on its own
            void loading.catch(() => {}).finally(() => unload(layers, t))
            return
          }
          while (await engine.paint(i, t, sharpness)) {
            painted()
            if (again) break // the camera moved on: plan again (what is painted stays painted)
          }
          if (!again && !engine.stale(i, t, sharpness)) reached(i, t) // stale still if the GPU context was lost
        } catch {
          failed = true // a fetch failed (offline, say): try again on the next pass
        }
        unload(layers, t)
        painted()
        if (again) return
      }
    }
  }

  /** Brings every kept world up to date; resolves when nothing is left to paint. */
  function run() {
    again = true
    replan()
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
    /**
     * Paints the worlds around the camera in a new theme, keeping the old one to fade from. Resolves
     * once the world on screen is painted in it; the others follow behind (their portals stay shut
     * until they are).
     */
    switchTo(t: Theme) {
      themes = [t, themes[0]]
      switching?.shown() // a switch overtaken by another goes no further (see main.ts)
      const shown = new Promise<void>((resolve) => { switching = { theme: t, shown: resolve } })
      void run()
      return shown
    },
    /** The old theme has faded out. */
    settle() {
      themes = [themes[0]]
      void run()
    },
  }
}
