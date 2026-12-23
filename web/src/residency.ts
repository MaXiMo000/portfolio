// Keeps the worlds the view may soon show painted on the GPU and lets go of the rest. A world's
// images are decoded only while its textures are painted, and both happen off the frame (see
// compose.ts), so motion never stalls. Which worlds, how sharp and in what order is the caller's
// list (see main.ts): the path around the view, then any door's world under the pointer.
import type { Engine } from './engine.ts'
import { dropDepths, load, unload } from './plates.ts'
import type { Theme, World } from './worlds.ts'

/** A world to keep painted: how sharp (1 is full detail), and the opening whose close-up crops it needs (-1 for none). */
export type Keep = [world: number, sharpness: number, crops: number]

const RETRY = 4000 // milliseconds before trying a failed world again
const THEMES: Theme[] = ['day', 'night']

/** Starts with world `first` on screen; `painted` is called whenever something new can be drawn. */
export function createResidency(engine: Engine, worlds: World[], theme: Theme, first: number, painted: () => void) {
  const n = worlds.length
  let world = first, sized = false, again = false, failed = false, running: Promise<void> | null = null
  let replan = () => {} // cuts short the download a pass is waiting on, or the wait after one failed
  let themes: Theme[] = [theme] // the theme on screen first, then one fading out
  let settled: () => void = () => {}
  const firstPaint = new Promise<void>((resolve) => { settled = resolve })
  let switching: { theme: Theme; shown: () => void } | null = null // a theme switch waiting for the world on screen
  let wanted = new Map([[first, { sharpness: 1, crops: 0 }]]) // by world, most urgent first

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
    const keep = wanted
    // Let go first: a warp through many worlds cuts passes short and must not stack them up.
    for (let i = 0; i < n; i++) {
      for (const t of THEMES) if (!keep.has(i) || !themes.includes(t)) engine.release(i, t)
      if (!keep.has(i)) dropDepths(worlds[i].layers)
    }
    for (const [i, { sharpness, crops }] of keep) {
      for (const t of themes) {
        engine.trim(i, t, sharpness, crops)
        if (!engine.stale(i, t, sharpness, crops)) {
          reached(i, t)
          continue
        }
        const layers = worlds[i].layers, around = worlds[i].exits[crops]?.name ?? ''
        try {
          const loading = load(layers, t, around, engine.shaped(i)), loaded = loading.then(() => true)
          loaded.catch(() => {}) // a failure is caught below, or after it was left behind
          const moved = new Promise<boolean>((resolve) => { replan = () => resolve(false) })
          if (!(await Promise.race([loaded, moved]))) {
            // the camera moved on (or the theme changed) mid-download: plan again, and let this one finish on its own
            void loading.catch(() => {}).finally(() => unload(layers, t, around))
            return
          }
          while (await engine.paint(i, t, sharpness, crops)) {
            painted()
            if (again) break // the camera moved on: plan again (what is painted stays painted)
          }
          if (!again && !engine.stale(i, t, sharpness, crops)) reached(i, t) // stale still if the GPU context was lost
        } catch {
          failed = true // a fetch failed (offline, say): try again on the next pass
        }
        unload(layers, t, around)
        painted()
        if (again) return
      }
    }
  }

  /** Brings every kept world up to date, off the frame; until the canvas has a size there is nothing to lay out or paint. */
  function run() {
    if (!sized) return
    again = true
    replan()
    running ??= (async () => {
      try {
        while (again) {
          again = false
          failed = false
          await pass()
          if (failed && !again) await new Promise<void>((resolve) => { setTimeout(replan = resolve, RETRY) })
          if (failed) again = true
        }
      } finally {
        running = null
      }
    })()
  }

  return {
    /** Resolves once the first world on screen is painted. */
    ready: firstPaint,
    /** The world on screen: the first paint and a theme switch wait for it. */
    at(i: number) {
      world = i
    },
    /** The worlds to keep painted, most urgent first; one listed twice is as sharp as the sharper asks, with the crops asked for first. */
    keep(list: Keep[]) {
      const next: typeof wanted = new Map()
      for (const [i, sharpness, crops] of list) {
        const was = next.get(i)
        next.set(i, { sharpness: Math.max(was?.sharpness ?? 0, sharpness), crops: was && was.crops >= 0 ? was.crops : crops })
      }
      const same = (a: typeof wanted, b: typeof wanted) => [...a].every(([i, x], k) => [...b.keys()][k] === i && b.get(i)!.sharpness === x.sharpness && b.get(i)!.crops === x.crops)
      if (next.size === wanted.size && same(next, wanted)) return
      wanted = next
      run()
    },
    /** The canvas or panels changed: lay textures out again and repaint them. */
    relayout() {
      sized = true
      engine.layout()
      run()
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
      run()
      return shown
    },
    /** Only theme t shows now: the other goes, unless the view is to switch back to it. */
    settle(t: Theme) {
      if (t !== themes[0]) return
      themes = [t]
      run()
    },
  }
}
