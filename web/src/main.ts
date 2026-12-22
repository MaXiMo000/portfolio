// Worlds Within: one endless zoom through the work. Wires the canvas, scroll, panels, cursor and
// theme together and runs the frame loop: while motion is welcome and someone is there (the motes
// drift, the camera breathes), otherwise only while something on screen is changing.
import './styles.css'
import { REST, wrap } from './camera.ts'
import { createCursor } from './cursor.ts'
import { createEngine, type Effects, type Engine } from './engine.ts'
import { createScroll } from './input.ts'
import { createMenu } from './menu.ts'
import { createPanels } from './panels.ts'
import { loadDepths, pickFormat, preload, setDetail } from './plates.ts'
import { createResidency } from './residency.ts'
import { createSound } from './sound.ts'
import { createStories } from './story.ts'
import { WORLDS, type Theme } from './worlds.ts'

const THEME_FADE = 0.3 // seconds
const REVEAL = 1.8 // seconds for the first view to open
const READY_LATEST = 12000 // ms: show whatever is painted by then, even if the network is slow
const PEEK = 0.04 // how far a hovered portal draws the camera in, in worlds of scroll
const SLOW = 1 / 40 // frames slower than this on average, in seconds, make the canvas less dense, then the lens lighter
const IDLE = 30000 // ms without input before the worlds slow to a hold, to save battery
const WARP_OUT = 0.45 // seconds for the lens to shut on a warp to a far world
const WARP_IN = 0.9 // seconds for it to open again on arrival
const WARP_LATEST = 8000 // ms: open on whatever is painted by then

const root = document.documentElement
const canvas = document.querySelector<HTMLCanvasElement>('#stage')!
const hint = document.querySelector<HTMLElement>('#hint')!
const count = document.querySelector<HTMLElement>('#intro .count')!
const themeButton = document.querySelector<HTMLButtonElement>('#theme')!
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
const debug = new URLSearchParams(location.search).has('debug')
// On a slow connection or with data saving on, the worlds skip their sharper crops and their loops
// and only the next world is kept ready (see residency.ts).
const net = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection
const lite = net?.saveData === true || /2g|3g/.test(net?.effectiveType ?? '')
setDetail(!lite)
/** The world a link names (/petri, or #petri from older links), or the first. */
const linked = () => {
  const id = location.hash.slice(1) || location.pathname.replace(/^\/+|\/+$/g, '')
  return Math.max(0, WORLDS.findIndex((w) => w.id === id))
}
const start = linked()

let theme: Theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'night' : 'day'
const showTheme = () => {
  root.dataset.theme = theme
  themeButton.setAttribute('aria-label', theme === 'night' ? 'Switch to day' : 'Switch to night')
}
showTheme()

// Without WebGL2, or if the worlds fail to load, the panels stay a plain page (see below).
let engine: Engine | null = null
try {
  await pickFormat()
  if ('WebGL2RenderingContext' in window) preload(WORLDS[start].layers, theme) // the first world loads alongside the code and depth maps
  await loadDepths(WORLDS.flatMap((w) => w.layers))
  engine = createEngine(canvas, WORLDS, theme, () => { residency?.relayout(); wake() }) // a lost GPU context came back
} catch {
  engine = null
}
const residency = engine && createResidency(engine, WORLDS, theme, start, lite, () => wake())
const scroll = engine && createScroll(reduced, () => {
  hint.classList.add('gone')
  stir()
})
// Going to a world: the next one is a dive; a farther one is a warp, so the worlds in between (not
// painted yet) never flash past: the lens shuts with a rush, the view moves while it is dark, and it
// opens on the world once that is painted.
let warp: { to: number; landed: boolean; since: number } | null = null
const go = (j: number) => {
  const k = Math.floor(scroll!.target - REST + 1e-6), d = wrap(j - wrap(k, WORLDS.length), WORLDS.length)
  if (d < 2 || reduced || !root.classList.contains('ready')) return scroll!.go(REST + k + d)
  warp = { to: k + d, landed: false, since: 0 }
  root.classList.add('warping')
  stir()
}
const hud = {
  zoom: document.querySelector<HTMLElement>('#zoom')!,
  gauge: document.querySelector<HTMLElement>('#gauge')!,
  chapter: document.querySelector<HTMLElement>('#chapter')!,
}
let panels: ReturnType<typeof createPanels> | null = null
try {
  panels = createPanels(document.querySelector('#panels')!, hud, WORLDS, reduced, go)
} catch {
  engine = null // the page's markup does not match the worlds: show it as a plain page
}
const sound = createSound(WORLDS)
const cursor = engine && !reduced && matchMedia('(pointer: fine)').matches ? createCursor(root) : null

let running = false, last = 0, fade = 0, shownWorld = start, revealFrom = -1, opened = reduced ? 1 : 0, shut = 0, linkedWorld = start
const clock0 = performance.now()
// The worlds' own clock, in seconds, for the motes, the grain and the breathing camera: it runs at
// `life` speed, which eases to 0 once no one has touched the page for IDLE and back up on input.
let ambient = 0, life = reduced ? 0 : 1, stirred = clock0
const look = { x: 0, y: 0, tx: 0, ty: 0 }
const fx: Effects = { time: 0, velocity: 0, reveal: reduced ? 1 : 0, grain: !reduced, light: false, pointer: [0, 0], push: 0, live: !reduced && !lite }
let onStage = false, overPortal = false, peek = 0 // the mouse is over the scene, over the portal; how far it peeks in

/** Whether a point (NDC) is inside the portal on screen, while its world rests. */
function inPortal(x: number, y: number) {
  const f = scroll!.pos - Math.floor(scroll!.pos), p = engine!.portal()
  if (f < 0.04 || f > 0.24 || !root.classList.contains('ready')) return false
  const dx = (x - p.x) / p.rx, dy = (y - p.y) / p.ry
  return p.ellipse ? dx * dx + dy * dy < 1 : Math.abs(dx) < 1 && Math.abs(dy) < 1
}
const meter = debug ? Object.assign(document.body.appendChild(document.createElement('pre')), { className: 'meter' }) : null
let frames = 0, slow = 0, meterAt = 0
let density = Math.min(devicePixelRatio, 1.5) // canvas pixels per CSS pixel: denser costs fill without adding detail the plates have
let pace = 0, paced = 0 // average frame time, and how many seconds of frames it has seen

/** Someone is there: the worlds come (back) to life. */
function stir() {
  stirred = performance.now()
  wake()
}

function wake() {
  if (running || !engine) return
  running = true
  last = performance.now()
  requestAnimationFrame(tick)
}

function tick(now: number) {
  const raw = Math.max(now - last, 0) / 1000, dt = Math.min(raw, 0.05), sc = scroll! // the loop runs only with an engine, so with scroll
  last = now
  const time = (now - clock0) / 1000
  const alive = !reduced && now - stirred < IDLE ? 1 : 0
  life += (alive - life) * (1 - Math.exp(-dt * 2))
  if (Math.abs(alive - life) < 1e-3) life = alive
  ambient += dt * life
  let busy = sc.update(dt) || life > 0 // where motion is welcome, the worlds are alive while someone is there
  const ease = 1 - Math.exp(-dt * 3)
  look.x += (look.tx - look.x) * ease
  look.y += (look.ty - look.y) * ease
  if (Math.abs(look.tx - look.x) + Math.abs(look.ty - look.y) > 1e-4) busy = true
  if (fade > 0) {
    fade = Math.max(0, fade - dt / THEME_FADE)
    if (fade === 0) residency!.settle()
    busy = true
  }
  if (revealFrom >= 0 && opened < 1) {
    opened = 1 - (1 - Math.min((time - revealFrom) / REVEAL, 1)) ** 3
    busy = true
  }
  if (warp) { // shut the lens, move while it is dark, then wait for the world to be painted
    busy = true
    if (!warp.landed) {
      shut = Math.min(1, shut + dt / WARP_OUT)
      if (shut === 1) {
        sc.jump(warp.to) // the world's start view: it drifts onto its resting point as the lens opens
        warp.landed = true
        warp.since = now
      }
    } else if (engine!.progress(wrap(warp.to, WORLDS.length), theme) >= 1 || now - warp.since > WARP_LATEST) {
      sc.go(warp.to + REST)
      warp = null
      root.classList.remove('warping')
    }
  } else if (shut > 0) {
    shut = Math.max(0, shut - dt / WARP_IN)
    busy = true
  }
  const open = 1 - shut * shut * (3 - 2 * shut)
  fx.reveal = opened * open
  // the camera breathes, a slow drift on top of where the pointer steers it
  const bx = 0.34 * Math.sin(ambient * 0.23) + 0.16 * Math.sin(ambient * 0.61 + 1.3) // 0 with reduced motion, as ambient stays 0
  const by = 0.28 * Math.sin(ambient * 0.19 + 0.7) + 0.12 * Math.sin(ambient * 0.53 + 2.1)
  fx.time = ambient
  fx.live = life > 0 && !lite // the loops hold their frame once the worlds have stilled
  fx.velocity = sc.velocity + (warp && !warp.landed ? 8 * shut : 0) // the warp's rush, in the lens's zoom blur
  const start = performance.now()
  // hovering a portal draws the camera a little way in, and a click goes through it
  const over = onStage && inPortal(fx.pointer[0], fx.pointer[1])
  if (over !== overPortal) {
    overPortal = over
    cursor?.label(over ? 'Enter' : '')
    canvas.classList.toggle('enter', over)
  }
  const lean = over && !reduced ? 1 : 0 // without motion, the portal is still a way in but the camera holds still
  peek += (lean - peek) * (1 - Math.exp(-dt * 4))
  fx.push += ((onStage && !reduced ? 1 : 0) - fx.push) * ease
  if (Math.abs(peek - lean) > 1e-3) busy = true
  engine!.render(sc.pos + peek * PEEK, Math.max(-1, Math.min(1, look.x + bx)), Math.max(-1, Math.min(1, look.y + by)), fade * fade * (3 - 2 * fade), fx)
  residency!.at(wrap(Math.floor(sc.pos), WORLDS.length))
  linkTo(sc.pos)
  panels!.update(sc.pos, time, engine!.zoomAt(sc.pos) - engine!.zoomAt(REST))
  sound.update(sc.pos, engine!.speed(), theme)
  cursor?.update(dt)
  if (reduced) {
    const world = Math.floor(sc.pos)
    if (world !== shownWorld) canvas.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: 'ease-out' })
    shownWorld = world
  }
  // A screen that cannot keep up draws fewer pixels, then, if that is not enough, through a lighter
  // lens with fewer motes. A frame counts as at most 0.1 s, so the one late frame after the page was
  // in the background barely moves the average, while a screen that is always that slow still does.
  if (!fx.light && root.classList.contains('ready')) {
    pace += (Math.min(raw, 0.1) - pace) * 0.05
    if ((paced += raw) > 2 && pace > SLOW) {
      if (density > 1) {
        density = 1
        fit()
      } else fx.light = true
      pace = paced = 0
    }
  }
  if (meter) {
    frames++
    if (dt > 1 / 50) slow++
    if (now - meterAt > 500) {
      meter.textContent = `${Math.round((frames * 1000) / (now - meterAt))} fps · ${(performance.now() - start).toFixed(1)} ms · ${slow} slow · ${engine!.memory().toFixed(0)} MB · ${density}x${fx.light ? ' · light' : ''}${life < 1 ? ` · life ${life.toFixed(2)}` : ''}`
      frames = 0
      meterAt = now
    }
  }
  running = busy
  if (busy) requestAnimationFrame(tick)
}

/** The address names the world resting on screen (/petri/; none for the first), so it can be shared or bookmarked. */
function linkTo(pos: number) {
  const k = Math.round(pos - REST)
  if (warp || Math.abs(pos - REST - k) > 0.02) return
  const i = wrap(k, WORLDS.length)
  if (i === linkedWorld) return
  linkedWorld = i
  history.replaceState(null, '', `/${i ? `${WORLDS[i].id}/` : ''}${location.search}`) // the host serves a world's page at /petri/
}

let built = false, rebuildTimer = 0

/** Sizes the canvas to the screen at the current density and lays the worlds out for it. */
function fit() {
  const w = Math.max(1, Math.round(canvas.clientWidth * density)), h = Math.max(1, Math.round(canvas.clientHeight * density))
  if (w === canvas.width && h === canvas.height && built) return
  canvas.width = w
  canvas.height = h
  engine!.resize(w, h, panels!.aims())
  clearTimeout(rebuildTimer)
  if (!built) {
    residency!.relayout()
    built = true
  } else {
    rebuildTimer = window.setTimeout(() => residency!.relayout(), 200)
  }
  wake()
}

/** The first world is painted (or the wait ran out): the intro steps aside and the view opens. */
function arrive() {
  if (root.classList.contains('ready')) return
  root.classList.add('ready')
  revealFrom = (performance.now() - clock0) / 1000
  scroll!.target = start + REST // the first panel rises in as the camera settles
  wake()
}

if (!engine) { // the panels become a plain page, scrolled to a linked world
  root.classList.add('flat')
  if (start) document.querySelector(`#world-${WORLDS[start].id}`)?.closest('.panel')?.scrollIntoView()
}
else {
  scroll!.pos = scroll!.target = start
  // Panels are measured to frame each portal, so wait for their real font sizes.
  document.fonts.ready.then(() => new ResizeObserver(fit).observe(canvas))
  residency!.ready.then(arrive)
  setTimeout(arrive, READY_LATEST)
  const counting = setInterval(() => {
    count.textContent = String(Math.round(engine.progress(start, theme) * 100)).padStart(3, '0')
    if (root.classList.contains('ready')) clearInterval(counting)
  }, 50)

  document.querySelector('#brand')!.addEventListener('click', () => go(0))
  createStories(document.querySelector<HTMLDialogElement>('#case')!, document.querySelector('#panels')!, WORLDS, go)
  createMenu(document.querySelector<HTMLDialogElement>('#index')!, document.querySelector('#menu')!, () => wrap(Math.floor(scroll!.pos), WORLDS.length), go)
  const soundButton = document.querySelector<HTMLButtonElement>('#sound')!
  soundButton.addEventListener('click', () => soundButton.setAttribute('aria-pressed', String(sound.toggle())))
  let hovered: Element | null = null
  addEventListener('pointerover', (e) => { // a tick for each new thing to click
    const hit = (e.target as Element | null)?.closest?.('a, button') ?? null
    if (hit && hit !== hovered) sound.tick()
    hovered = hit
  }, { passive: true })
  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return
    fx.pointer[0] = (e.clientX / innerWidth) * 2 - 1
    fx.pointer[1] = 1 - (e.clientY / innerHeight) * 2
    onStage = e.target === canvas
    if (reduced) return
    look.tx = fx.pointer[0]
    look.ty = fx.pointer[1]
    stir()
  }, { passive: true })
  addEventListener('pointerdown', stir, { passive: true })
  addEventListener('keydown', stir)
  document.documentElement.addEventListener('pointerleave', () => { onStage = false })
  canvas.addEventListener('click', (e) => { // a click or tap on the portal goes through it
    if (inPortal((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2)) go(wrap(Math.floor(scroll!.pos) + 1, WORLDS.length))
  })
  addEventListener('hashchange', () => { // a link to another world, followed on this page
    linkedWorld = linked()
    go(linkedWorld)
  })
  document.addEventListener('visibilitychange', () => {
    sound.pause(document.hidden)
    if (!document.hidden) stir()
  })

  if (debug) Object.assign(window, { worlds: { engine, scroll } })
}

// A theme switch paints the new theme first, then spreads it from the button as a widening circle
// (or crossfades, where view transitions are missing or motion is not welcome).
themeButton.addEventListener('click', () => {
  theme = theme === 'night' ? 'day' : 'night'
  if (!engine) return showTheme()
  const next = theme
  themeButton.setAttribute('aria-busy', 'true') // turns while the world on screen paints in the new theme
  void residency!.switchTo(next).then(() => {
    if (theme !== next) return // switched again meanwhile
    themeButton.removeAttribute('aria-busy')
    sound.chime(next, scroll!.pos)
    if (reduced || !('startViewTransition' in document)) {
      showTheme()
      engine.setTheme(next)
      fade = 1
      return wake()
    }
    const b = themeButton.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2
    root.style.setProperty('--reveal-x', `${x}px`)
    root.style.setProperty('--reveal-y', `${y}px`)
    root.style.setProperty('--reveal-r', `${Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))}px`)
    const swap = document.startViewTransition(() => {
      showTheme()
      engine.setTheme(next)
    })
    void swap.finished.finally(() => residency!.settle())
    wake()
  })
})
