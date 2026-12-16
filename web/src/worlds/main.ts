// Worlds Within: one endless zoom through the work. Wires the canvas, scroll, panels and theme
// together and runs the frame loop only while something on screen is changing.
import './worlds.css'
import { REST, wrap } from './camera.ts'
import { createEngine } from './engine.ts'
import { createScroll } from './input.ts'
import { createPanels } from './panels.ts'
import { WORLDS, type Theme } from './worlds.ts'

const MAX_DPR = 1.5 // plates top out at 2048 texels, so denser canvases cost fill without adding detail
const THEME_FADE = 0.3 // seconds

const root = document.documentElement
const canvas = document.querySelector<HTMLCanvasElement>('#stage')!
const hint = document.querySelector<HTMLElement>('#hint')!
const themeButton = document.querySelector<HTMLButtonElement>('#theme')!
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
const debug = new URLSearchParams(location.search).has('debug')

let theme: Theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'night' : 'day'
const showTheme = () => {
  root.dataset.theme = theme
  themeButton.setAttribute('aria-label', theme === 'night' ? 'Switch to day' : 'Switch to night')
}
showTheme()

const engine = createEngine(canvas, WORLDS, theme)
const scroll = createScroll(reduced, () => {
  hint.classList.add('gone')
  wake()
})
const panels = createPanels(document.querySelector('#panels')!, document.querySelector('#gauge')!, WORLDS, (j) => {
  // Warp forwards through the worlds in between.
  const k = Math.floor(scroll.target - REST + 1e-6)
  scroll.go(REST + k + wrap(j - wrap(k, WORLDS.length), WORLDS.length))
})

let running = false, last = 0, fade = 0, shownWorld = 0
const look = { x: 0, y: 0, tx: 0, ty: 0 }
const meter = debug ? Object.assign(document.body.appendChild(document.createElement('pre')), { className: 'meter' }) : null
let frames = 0, slow = 0, meterAt = 0

function wake() {
  if (running || !engine) return
  running = true
  last = performance.now()
  requestAnimationFrame(tick)
}

function tick(now: number) {
  const dt = Math.min((now - last) / 1000, 0.05)
  last = now
  let busy = scroll.update(dt)
  const ease = 1 - Math.exp(-dt * 4)
  look.x += (look.tx - look.x) * ease
  look.y += (look.ty - look.y) * ease
  if (Math.abs(look.tx - look.x) + Math.abs(look.ty - look.y) > 1e-4) busy = true
  if (fade > 0) {
    fade = Math.max(0, fade - dt / THEME_FADE)
    busy = true
  }
  const start = performance.now()
  engine!.render(scroll.pos, look.x, look.y, fade * fade * (3 - 2 * fade))
  panels.update(scroll.pos)
  if (reduced) {
    const world = Math.floor(scroll.pos)
    if (world !== shownWorld) canvas.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: 'ease-out' })
    shownWorld = world
  }
  if (meter) {
    frames++
    if (dt > 1 / 50) slow++
    if (now - meterAt > 500) {
      meter.textContent = `${Math.round((frames * 1000) / (now - meterAt))} fps · ${(performance.now() - start).toFixed(1)} ms · ${slow} slow · ${engine!.memory().toFixed(0)} MB`
      frames = 0
      meterAt = now
    }
  }
  if (!busy && engine!.pending()) {
    engine!.step() // paint the other theme while nothing moves
    busy = true
  }
  running = busy
  if (busy) requestAnimationFrame(tick)
}

if (!engine) root.classList.add('flat') // no WebGL2: the panels become a plain page
else {
  let built = false, rebuildTimer = 0
  const observer = new ResizeObserver(([entry]) => {
    const dpr = Math.min(devicePixelRatio, MAX_DPR)
    const w = Math.max(1, Math.round(entry.contentRect.width * dpr)), h = Math.max(1, Math.round(entry.contentRect.height * dpr))
    if (w === canvas.width && h === canvas.height && built) return
    canvas.width = w
    canvas.height = h
    engine.resize(w, h, panels.aims())
    clearTimeout(rebuildTimer)
    if (!built) {
      engine.rebuild()
      built = true
      root.classList.add('ready')
    } else {
      rebuildTimer = window.setTimeout(() => { engine.rebuild(); wake() }, 200)
    }
    wake()
  })
  // Panels are measured to frame each portal, so wait for their real font sizes.
  document.fonts.ready.then(() => observer.observe(canvas))

  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || reduced) return
    look.tx = (e.clientX / innerWidth) * 2 - 1
    look.ty = 1 - (e.clientY / innerHeight) * 2
    wake()
  }, { passive: true })

  if (debug) Object.assign(window, { worlds: { engine, scroll } })
}

themeButton.addEventListener('click', () => {
  theme = theme === 'night' ? 'day' : 'night'
  showTheme()
  if (!engine) return
  engine.setTheme(theme)
  fade = 1
  wake()
})
