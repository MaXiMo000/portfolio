// The words over the canvas (written into the page at build time, see markup.ts): one panel per
// world, the gauge that shows where you are and warps to any world, the zoom readout, and the
// chapter title that flies past mid-dive. The scroll scrubs every panel: its words rise in as its
// world arrives and fly past as the dive begins.
import { panelIn, panelOut, type Aim } from './camera.ts'
import { backHTML } from './markup.ts'
import type { Route } from './route.ts'
import { mainOf, numberOf, type World } from './worlds.ts'

const GLYPHS = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#%&*+=?'
const DECODE = 0.7 // seconds for a place name to decode
const CLEAR = 28 // pixels kept between a panel and its portal, where the panel's haze thins out
const round = (x: number) => Math.round(x * 1000) / 1000
// The next world's title flies past from this far into a dive until this far into its arrival.
const CHAPTER_FROM = 0.45, CHAPTER_TO = 0.08

const UNITS = ['k', 'M', 'B', 'T', 'Q']

/** Zoom as a magnification: ×1.0, ×24, ×3.1k, ×860M, then ×4.0e20 past the named units. */
export function magnification(logScale: number) {
  const m = Math.exp(logScale)
  if (m < 10) return `×${m.toFixed(m < 0.995 ? 2 : 1)}`
  if (m < 1000) return `×${Math.round(m)}`
  const e = Math.floor(Math.log10(m) / 3)
  if (e > UNITS.length) return `×${m.toExponential(1).replace('+', '')}`
  const v = m / 10 ** (3 * e)
  return `×${v < 10 ? v.toFixed(1) : Math.round(v)}${UNITS[e - 1]}`
}

interface Hud { zoom: HTMLElement; gauge: HTMLElement; chapter: HTMLElement }

/** Brings the panels and gauge to life along the route: returns their per-frame update, where each world's portal should sit, and a way to mark a door's button. */
export function createPanels(host: HTMLElement, hud: Hud, worlds: World[], route: Route, reduced: boolean, go: (world: number, through?: number) => void) {
  const n = worlds.length
  const main = worlds.flatMap((w, i) => (w.pocket ? [] : [i])) // the gauge's rings, in order
  const panels = [...host.querySelectorAll<HTMLElement>('.panel')]
  const places = panels.map((p) => p.querySelector<HTMLElement>('.place [aria-hidden]')!)
  const rings = [...hud.gauge.querySelectorAll<HTMLButtonElement>('.ring')]
  if (panels.length !== n || rings.length !== main.length) throw new Error('the page markup does not match the worlds')
  rings.forEach((b, r) => b.addEventListener('click', () => go(main[r])))
  host.addEventListener('click', (e) => { // a door's button dives through that very door
    const door = (e.target as Element).closest<HTMLElement>('.door')
    if (door) go(Number(door.dataset.world), Number(door.dataset.exit))
  })

  /** Shows a panel, or has the browser skip all that is in it: only the one on screen costs anything when the page changes (a theme switch, a dialog opening). */
  function show(p: HTMLElement, on: boolean) {
    p.style.visibility = on ? 'visible' : 'hidden'
    p.style.contentVisibility = on ? 'visible' : 'hidden'
  }

  const arrived = worlds.map(() => -1), left = worlds.map(() => -1)
  let current = -1, track = -1, zoomText = ''
  const [chapterCount, chapterTitle] = hud.chapter.children as unknown as [HTMLElement, HTMLElement]
  let chapter = -1, chapterAt = -1
  let decoding = -1, decodeFrom = 0
  let marked: Element | null = null
  let refocus = false // the keyboard was in a panel that has left

  /** For each world, the centre of the largest part of the screen its panel (and a margin) leaves free, in NDC. */
  function aims(): Aim[] {
    const vw = innerWidth, vh = innerHeight
    for (const p of panels) p.style.contentVisibility = 'visible' // what is skipped has no size
    const found = panels.map((p) => {
      const r = p.getBoundingClientRect(), b = { top: r.top - CLEAR, bottom: r.bottom + CLEAR, left: r.left - CLEAR, right: r.right + CLEAR }
      const [x0, y0, x1, y1] = [
        [0, 0, vw, b.top], [0, b.bottom, vw, vh], [0, 0, b.left, vh], [b.right, 0, vw, vh],
      ].sort((m, n) => Math.max(0, n[2] - n[0]) * Math.max(0, n[3] - n[1]) - Math.max(0, m[2] - m[0]) * Math.max(0, m[3] - m[1]))[0]
      return { x: (x0 + x1) / vw - 1, y: 1 - (y0 + y1) / vh }
    })
    panels.forEach((p, j) => show(p, arrived[j] > 0 && left[j] < 1))
    return found
  }

  /** The place name of panel j, part decoded at progress k (0..1). */
  function decode(j: number, k: number) {
    const text = worlds[j].place
    let out = ''
    for (let c = 0; c < text.length; c++) {
      out += text[c] === ' ' || c < k * text.length ? text[c] : GLYPHS[Math.floor(Math.random() * GLYPHS.length)]
    }
    places[j].textContent = out
  }

  /** Scroll position u (in worlds), the clock in seconds, and the zoom so far as a log-scale. */
  function update(u: number, time: number, zoom: number) {
    const k = Math.floor(u), f = u - k, i = route.world(k)
    for (let j = 0; j < n; j++) {
      const a = j === i ? round(panelIn(f)) : 0, x = j === i ? round(panelOut(f)) : 0
      if (a === arrived[j] && x === left[j]) continue
      const was = arrived[j] > 0 && left[j] < 1
      arrived[j] = a
      left[j] = x
      const p = panels[j], visible = a > 0 && x < 1
      p.style.setProperty('--a', String(a))
      p.style.setProperty('--x', String(x))
      show(p, visible)
      const inert = a < 0.5 || x > 0.5
      if (inert && !p.inert && p.contains(document.activeElement)) refocus = true
      p.inert = inert
      if (!visible || was) continue // the rest is for a panel that just arrived
      // a pocket world has more than one way in, and its button leads back out the way this path came
      if (worlds[j].pocket) p.querySelector('.back')!.outerHTML = backHTML(worlds, j, route.world(k - 1))
      if (reduced) continue
      if (decoding >= 0) places[decoding].textContent = worlds[decoding].place
      decoding = j
      decodeFrom = time
    }
    if (refocus && !panels[i].inert) { // it goes on from the title of the one that has arrived
      refocus = false
      panels[i].querySelector<HTMLElement>('.title')!.focus({ preventScroll: true })
    }
    if (decoding >= 0) {
      const done = (time - decodeFrom) / DECODE
      if (done < 1) decode(decoding, done)
      else {
        places[decoding].textContent = worlds[decoding].place
        decoding = -1
      }
    }

    // the chapter title: j is the world it names, p its flight (0..1)
    let j = -1, p = 0
    if (!reduced && f >= CHAPTER_FROM) {
      j = route.world(k + 1)
      p = (f - CHAPTER_FROM) / (1 - CHAPTER_FROM + CHAPTER_TO)
    } else if (!reduced && f < CHAPTER_TO) {
      j = i
      p = (1 - CHAPTER_FROM + f) / (1 - CHAPTER_FROM + CHAPTER_TO)
    }
    if (j !== chapter) {
      chapter = j
      hud.chapter.style.visibility = j < 0 ? 'hidden' : 'visible'
      if (j >= 0) {
        chapterCount.textContent = `${numberOf(worlds, j)} · ${worlds[j].place}`
        chapterTitle.textContent = worlds[j].panel.title
      }
    }
    p = round(p)
    if (j >= 0 && p !== chapterAt) hud.chapter.style.setProperty('--p', String((chapterAt = p)))

    const ring = main.indexOf(mainOf(worlds, i)), inside = worlds[i].pocket // inside a pocket world, the gauge rests on its host
    const along = round((ring + (inside ? 0 : f)) / (main.length - 1))
    if (along !== track) hud.gauge.style.setProperty('--along', String(Math.min((track = along), 1)))
    const z = magnification(zoom)
    if (z !== zoomText) hud.zoom.textContent = zoomText = z
    if (ring !== current) {
      rings[current]?.removeAttribute('aria-current')
      rings[ring].setAttribute('aria-current', 'step')
      current = ring
    }
  }

  /** Marks the button of world i's door e, while that is open in the scene (-1: none is). */
  function mark(i: number, e: number) {
    marked?.classList.remove('on')
    marked = e > 0 ? panels[i].querySelector(`.door[data-exit="${e}"]`) : null
    marked?.classList.add('on')
  }
  return { update, aims, mark }
}
