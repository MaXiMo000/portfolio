// Worlds Within: one endless zoom through the work. Wires the canvas, scroll, path, panels, cursor
// and theme together and runs the frame loop: while motion is welcome and someone is there (the motes
// drift, the camera breathes), otherwise only while something on screen is changing.
import './styles.css'
import { AHEAD, REST } from './camera.ts'
import { createCursor } from './cursor.ts'
import { createEngine, type Effects, type Engine } from './engine.ts'
import { createGaze } from './gaze.ts'
import { createScroll } from './input.ts'
import { createMenu } from './menu.ts'
import { createPace } from './pace.ts'
import { createPanels } from './panels.ts'
import { pickFormat, preload, setDetail } from './plates.ts'
import { createResidency, type Keep } from './residency.ts'
import { createRoute } from './route.ts'
import { createSound } from './sound.ts'
import { createStories } from './story.ts'
import { WORLDS, type Theme } from './worlds.ts'

const THEME_SPREAD = 0.9 // seconds for a new theme to spread from its button over the whole screen
const THEME_FADE = 0.3 // or to fade in, where motion is not welcome
const THEME_WORDS = 0.6 // the share of that still to go when the page's own colours turn
const REVEAL = 1.8 // seconds for the first view to open
const READY_LATEST = 12000 // ms: show whatever is painted by then, even if the network is slow
const MOVES = 0.02 // worlds a second from which the view counts as moving
const IDLE = 30000 // ms without input before the worlds slow to a hold, to save battery
const WARP_OUT = 0.45 // seconds for the lens to shut on a warp to a far world
const WARP_IN = 0.9 // seconds for it to open again on arrival
const WARP_LATEST = 8000 // ms: open on whatever is painted by then
const UPLOADS = { moving: 3, resting: 6 } // ms of a frame that new textures may take while the view moves, and while it rests; while it is dark, all of it
const RESTING = 1500 // ms at rest before the worlds behind the doors are fetched, so a door opens at once
const WAIT_AT = 0.85 // how far into a dive the view waits for the world beyond to be painted
const WAIT_LATEST = 5000 // ms: then it goes on regardless, as that world's words are there already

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
const route = createRoute(WORLDS, start) // the path the view is on (see route.ts); a world's way in leads back out of it

let theme: Theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'night' : 'day' // the one asked for
let shown = theme // the one on screen, or spreading over it
let painted: Theme | null = null // the one asked for, once the world on screen is painted in it
/** Turns the page's own colours, and what the button says, to a theme. */
const showTheme = (t: Theme) => {
  root.dataset.theme = t
  themeButton.setAttribute('aria-label', t === 'night' ? 'Switch to day' : 'Switch to night')
}
showTheme(theme)

// Without WebGL2, or if the worlds fail to load, the panels stay a plain page (see below).
let engine: Engine | null = null
try {
  await pickFormat()
  if ('WebGL2RenderingContext' in window) preload(WORLDS[start].layers, theme, 'portal') // the first world loads while the engine starts
  engine = createEngine(canvas, WORLDS, route, theme, () => { residency?.relayout(); wake() }) // a lost GPU context came back
} catch {
  engine = null
}
const residency = engine && createResidency(engine, WORLDS, theme, start, () => wake())
const gaze = engine && createGaze(engine, reduced)
const scroll = engine && createScroll(canvas, reduced, {
  moved() {
    hint.classList.add('gone')
    stir()
  },
  onward() { // into the opening that is open, as the mouse is on it or its chip or it is looked at, or else along the path
    if (fx.hover >= 0) lead(Math.floor(scroll!.pos), fx.hover)
  },
  zoom(x, y) { // into the opening there, or else along the path
    const e = pick(...ndc(x, y), 2)
    if (e >= 0) lookAt(Math.floor(scroll!.pos), e)
  },
  look(d, done) { // aside, at the next opening over; nowhere while the view is on its way through a world
    const k = Math.floor(scroll!.pos), e = gaze!.swipe(k, resting() ? d : 0, done)
    if (e >= 0) {
      onStage = false // what the mouse was left on no longer counts, until it moves
      lookAt(k, e)
    }
    stir()
  },
  depth: (u) => engine!.zoomAt(u),
})
// Going to a world: the one the path came from is a zoom back out; one that an opening leads into is a
// dive through it; any other is a warp, so the worlds in between (not painted yet) never flash past:
// the lens shuts with a rush, the view moves while it is dark, and it opens on the world once that is
// painted.
let warp: { world: number; to: number | null; since: number } | null = null // to: its index on the path, once there
let paths = 0 // counts changes of path, so the worlds to keep are worked out again
let restingSince = 0 // since when the view has been at rest, on this path
/** Leads the path on from world(k) through its opening e. */
const lead = (k: number, e: number) => {
  if (route.exit(k) === e) return
  route.branch(k, e)
  paths++
  restingSince = performance.now()
}
/** Looks at opening e of world(k), which the path then leads through. */
const lookAt = (k: number, e: number) => {
  gaze!.look(k, e)
  lead(k, e)
}
/** Puts the view at the start of world j, on a path of its own; returns its index there. */
const land = (j: number) => {
  const k = route.restart(Math.floor(scroll!.pos), j)
  paths++
  scroll!.jump(k)
  return k
}
const go = (j: number, through = -1) => { // through: the opening clicked, when more than one leads there
  if (!scroll) return document.querySelector(`#world-${WORLDS[j].id}`)?.closest('.panel')?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' }) // the plain page
  // an opening is one of the world on screen; any other choice sets out from the world the view is heading for
  const at = Math.floor(scroll.pos), k = through >= 0 ? at : Math.round(scroll.target - REST)
  const way = warp ? null : route.way(k, j, through, at)
  if (way) {
    if (way.exit >= 0) lookAt(k, way.exit)
    return scroll.go(REST + way.k)
  }
  if (reduced || !root.classList.contains('ready')) return scroll.go(REST + land(j))
  warp = { world: j, to: null, since: 0 }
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
  panels = createPanels(document.querySelector('#panels')!, hud, WORLDS, route, reduced, go)
} catch {
  engine = null // the page's markup does not match the worlds: show it as a plain page
}
const sound = createSound(WORLDS, route)
const cursor = engine && !reduced && matchMedia('(pointer: fine)').matches ? createCursor(root) : null

let running = false, last = 0, fade = 0, revealFrom = -1, opened = reduced ? 1 : 0, shut = 0, linkedWorld = start, hoverAt = 0
let drawnAt = NaN // the k of the world on screen in the last frame, whose openings the engine knows the places of
const clock0 = performance.now()
// The worlds' own clock, in seconds, for the motes, the grain and the breathing camera: it runs at
// `life` speed, which eases to 0 once no one has touched the page for IDLE and back up on input.
let ambient = 0, life = reduced ? 0 : 1, stirred = clock0
const look = { x: 0, y: 0, tx: 0, ty: 0 }
const fx: Effects = { time: 0, velocity: 0, reveal: reduced ? 1 : 0, grain: !reduced, share: 1, light: false, pointer: [0, 0], push: 0, live: !reduced && !lite, hover: -1, turn: gaze?.turn ?? AHEAD, resting: false, spare: Infinity, instant: reduced, from: null }
let onStage = false, under = -1 // whether the mouse is over the scene, and the opening it was on in the last frame
let chip: { world: number; exit: number } | null = null // the door whose chip in a panel is hovered or focused

/** A point on the page in NDC: -1 to 1 across and up. */
const ndc = (x: number, y: number): [number, number] => [(x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2]

/** Whether a world rests on screen, so that what is in it can be looked at and opened. */
function resting() {
  const f = scroll!.pos - Math.floor(scroll!.pos)
  return f > 0.04 && f < 0.24 && root.classList.contains('ready') && !warp
}

/** The opening of the world on screen at a point (NDC), while the world rests; or -1. */
const pick = (x: number, y: number, reach = 1) => (resting() ? gaze!.under(x, y, fx.hover, reach) : -1)

/** The opening the mouse is on, or -1. */
const pointed = () => (onStage ? pick(fx.pointer[0], fx.pointer[1]) : -1)

let keptFor = '' // what the kept worlds were worked out for
let doorsOf = NaN // the k of the world whose doors these are
const doors = new Set<number>() // the exits whose worlds are kept as well, until the view moves on: those pointed at, and once it has rested, all
/**
 * The worlds to keep painted, most urgent first: the path around the view (with the crops its dives
 * need), the worlds behind the portals of this one and the next even where the path goes through a
 * door, then those behind this one's doors, small, so a door opens at once.
 */
function keep(k: number, still: boolean) {
  if (k !== doorsOf) {
    doorsOf = k
    doors.clear()
  }
  const here = route.world(k), exits = WORLDS[here].exits, back = scroll!.target < k // on the way back out
  if (fx.hover >= 0) doors.add(fx.hover)
  if (still && !lite) for (let e = 0; e < exits.length; e++) doors.add(e)
  const key = `${k} ${paths} ${fx.hover} ${doors.size} ${back}`
  if (key === keptFor) return
  keptFor = key
  const list: Keep[] = [[here, 1, route.exit(k)]]
  if (back) list.push([route.world(k - 1), 1, route.exit(k - 1)])
  if (!back || !lite) list.push([route.world(k + 1), 1, route.exit(k + 1)])
  if (!lite) list.push([exits[0].to, 0.5, -1], [route.world(k - 1), 0.5, route.exit(k - 1)], [route.world(k + 2), 0.25, -1], [WORLDS[route.world(k + 1)].exits[0].to, 0.25, -1])
  if (fx.hover >= 0) list.push([exits[fx.hover].to, 0.5, -1])
  for (const e of doors) list.push([exits[e].to, 0.25, -1])
  residency!.at(here)
  residency!.keep(list)
}

/** Whether world(k) has nothing to show yet. */
const dark = (k: number) => !engine!.painted(route.world(k))
let freeAt = 0 // when nothing last held the view back
/**
 * Holds the view back from a world with nothing to show yet: before the opening it is on its way
 * into, or in the start view of the world it is on its way out of.
 */
function hold(sc: NonNullable<typeof scroll>, now: number) {
  const k = Math.floor(sc.pos)
  sc.least = dark(k - 1) ? k + 0.01 : -Infinity
  sc.most = dark(k + 1) ? Math.max(k + WAIT_AT, sc.pos) : Infinity
  if (sc.target >= sc.least && sc.target <= sc.most) freeAt = now
  else if (now - freeAt > WAIT_LATEST) {
    sc.least = -Infinity
    sc.most = Infinity
  }
}
const meter = debug ? Object.assign(document.body.appendChild(document.createElement('pre')), { className: 'meter' }) : null
let frames = 0, slow = 0, meterAt = 0
const density = Math.min(devicePixelRatio, 1.5) // canvas pixels per CSS pixel: denser costs fill without adding detail the plates have
const pace = createPace()

/** Someone is there: the worlds come (back) to life. */
function stir() {
  stirred = performance.now()
  wake()
}

function wake() {
  if (running || !engine) return
  running = true
  last = freeAt = performance.now()
  requestAnimationFrame(tick)
}

/** Has a theme that is painted spread from its button as a widening circle, or fade in where motion is not welcome. */
function turn(to: Theme) {
  themeButton.removeAttribute('aria-busy')
  painted = null
  if (to === shown) return residency!.settle(to) // switched back before the other showed
  const b = themeButton.getBoundingClientRect()
  shown = to
  engine!.setTheme(to)
  fx.from = reduced ? null : ndc(b.left + b.width / 2, b.top + b.height / 2)
  fade = 1
  sound.chime(to, scroll!.pos)
}

function tick(now: number) {
  const raw = Math.max(now - last, 0) / 1000, dt = Math.min(raw, 0.05), sc = scroll! // the loop runs only with an engine, so with scroll
  last = now
  const time = (now - clock0) / 1000
  const alive = !reduced && now - stirred < IDLE ? 1 : 0
  life += (alive - life) * (1 - Math.exp(-dt * 2))
  if (Math.abs(alive - life) < 1e-3) life = alive
  ambient += dt * life
  hold(sc, now)
  let busy = sc.update(dt) || life > 0 // where motion is welcome, the worlds are alive while someone is there
  const ease = 1 - Math.exp(-dt * 3)
  look.x += (look.tx - look.x) * ease
  look.y += (look.ty - look.y) * ease
  if (Math.abs(look.tx - look.x) + Math.abs(look.ty - look.y) > 1e-4) busy = true
  if (fade > 0) {
    fade = Math.max(0, fade - dt / (reduced ? THEME_FADE : THEME_SPREAD))
    if (fade < THEME_WORDS && root.dataset.theme !== shown) showTheme(shown)
    if (fade === 0) residency!.settle(shown)
    busy = true
  } else if (painted) {
    turn(painted)
    busy = true
  }
  if (revealFrom >= 0 && opened < 1) {
    opened = 1 - (1 - Math.min((time - revealFrom) / REVEAL, 1)) ** 3
    busy = true
  }
  if (warp) { // shut the lens, move while it is dark, then wait for the world to be painted
    busy = true
    if (warp.to === null) {
      shut = Math.min(1, shut + dt / WARP_OUT)
      if (shut === 1) {
        warp.to = land(warp.world) // it drifts from the start view onto its resting point as the lens opens
        warp.since = now
      }
    } else if (engine!.progress(warp.world, theme) >= 1 || now - warp.since > WARP_LATEST) {
      sc.go(REST + warp.to)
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
  fx.velocity = sc.velocity + (warp?.to === null ? 8 * shut : 0) // the warp's rush, in the lens's zoom blur
  const began = performance.now()
  const k = Math.floor(sc.pos)
  if (Math.abs(sc.velocity) > 1e-4 || Math.abs(sc.target - sc.pos) > 1e-3) restingSince = now
  const still = !warp && now - restingSince > RESTING
  const i = route.world(k), rests = resting(), chosen = gaze!.looked(k)
  if (rests && !chosen && (still || (reduced && k !== drawnAt))) lead(k, 0) // back out of a door, the portal is the way on again
  if (gaze!.update(k, i, dt, rests ? now - restingSince : 0, sc.target < k + REST - 0.04)) busy = true
  // an opening that is hovered, or looked at, opens (a door, like an iris) and draws the camera a little way in; a click goes through it
  const placed = k === drawnAt // a new world's openings have no place until it is drawn
  const at = placed ? pointed() : -1
  const over = at >= 0 || !placed || !rests ? at : chip?.world === i ? chip.exit : chosen || -1
  if (at !== under) {
    under = at
    cursor?.label(at < 0 ? '' : `Enter ${WORLDS[WORLDS[i].exits[at].to].panel.title}`)
    canvas.classList.toggle('enter', at >= 0)
  }
  if (over !== fx.hover) {
    fx.hover = over
    hoverAt = now
    panels!.mark(i, over)
  }
  if (!placed) {
    busy = true
    chip = null // not every browser says that a button has lost the focus when its panel leaves
  }
  if (now - hoverAt < 400) busy = true // the door's iris is still moving
  fx.push += ((onStage && !reduced ? 1 : 0) - fx.push) * ease
  fx.resting = alive > 0 && still
  const ready = root.classList.contains('ready')
  fx.spare = !ready || warp?.to != null ? Infinity : restingSince === now ? UPLOADS.moving : UPLOADS.resting // dark before the first view opens and in the middle of a warp
  fx.share = pace.frame(raw, Math.abs(sc.velocity) > MOVES, ready)
  fx.light = pace.light
  engine!.render(sc.pos, Math.max(-1, Math.min(1, look.x + bx)), Math.max(-1, Math.min(1, look.y + by)), fade * fade * (3 - 2 * fade), fx)
  keep(k, still)
  linkTo(sc.pos)
  panels!.update(sc.pos, time, engine!.zoomAt(sc.pos) - engine!.zoomAt(REST))
  sound.update(sc.pos, engine!.speed(), theme)
  cursor?.update(dt)
  if (reduced && k !== drawnAt) canvas.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: 'ease-out' })
  drawnAt = k
  if (meter) {
    frames++
    if (dt > 1 / 50) slow++
    if (now - meterAt > 500) {
      meter.textContent = `${Math.round((frames * 1000) / (now - meterAt))} fps · ${(performance.now() - began).toFixed(1)} ms · ${slow} slow · ${engine!.memory().toFixed(0)} MB · ${(density * fx.share).toFixed(2)}x${fx.light ? ' · light' : ''}${life < 1 ? ` · life ${life.toFixed(2)}` : ''}`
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
  const i = route.world(k)
  if (i === linkedWorld) return
  linkedWorld = i
  history.replaceState(null, '', `/${i ? `${WORLDS[i].id}/` : ''}${location.search}`) // the host serves a world's page at /petri/
}

let built = false, rebuildTimer = 0

/** Sizes the canvas to the screen and lays the worlds out for it. */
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
  scroll!.target = REST + Math.floor(scroll!.pos) // the first panel rises in as the camera settles
  wake()
}

if (!engine) { // the panels become a plain page, scrolled to a linked world
  root.classList.add('flat')
  if (start) document.querySelector(`#world-${WORLDS[start].id}`)?.closest('.panel')?.scrollIntoView()
}
else {
  scroll!.pos = scroll!.target = 0 // index 0 of the path: the world the address names
  // Panels are measured to frame each portal, so wait for their real font sizes.
  document.fonts.ready.then(() => new ResizeObserver(fit).observe(canvas))
  residency!.ready.then(arrive)
  setTimeout(arrive, READY_LATEST)
  const counting = setInterval(() => {
    count.textContent = String(Math.round(engine.progress(route.world(Math.floor(scroll!.pos)), theme) * 100)).padStart(3, '0')
    if (root.classList.contains('ready')) clearInterval(counting)
  }, 50)

  document.querySelector('#brand')!.addEventListener('click', () => go(0))
  createStories(document.querySelector<HTMLDialogElement>('#case')!, document.querySelector('#panels')!, WORLDS, go)
  createMenu(document.querySelector<HTMLDialogElement>('#index')!, document.querySelector('#menu')!, () => route.world(Math.floor(scroll!.pos)), go)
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
    fx.pointer = ndc(e.clientX, e.clientY)
    onStage = e.target === canvas
    if (reduced) {
      if (pointed() !== under) wake()
      return
    }
    look.tx = fx.pointer[0]
    look.ty = fx.pointer[1]
    stir()
  }, { passive: true })
  addEventListener('pointerdown', stir, { passive: true })
  addEventListener('keydown', stir)
  document.documentElement.addEventListener('pointerleave', () => {
    onStage = false
    wake()
  })
  canvas.addEventListener('click', (e) => { // a click or tap on an opening goes through it
    const through = pick(...ndc(e.clientX, e.clientY))
    if (through >= 0) go(WORLDS[route.world(Math.floor(scroll!.pos))].exits[through].to, through)
  })
  // a door's chip in a panel opens the door it names in the scene, so it is clear which item it means
  const panelsHost = document.querySelector<HTMLElement>('#panels')!
  for (const [on, off] of [['pointerover', 'pointerout'], ['focusin', 'focusout']]) {
    panelsHost.addEventListener(on, (e) => {
      const door = (e.target as Element).closest<HTMLElement>('.door:not(.back)')
      if (!door) return
      chip = { world: [...panelsHost.querySelectorAll('.panel')].indexOf(door.closest('.panel')!), exit: Number(door.dataset.exit) }
      stir()
    })
    panelsHost.addEventListener(off, () => {
      chip = null
      wake()
    })
  }
  addEventListener('hashchange', () => { // a link to another world, followed on this page
    linkedWorld = linked()
    go(linkedWorld)
  })
  document.addEventListener('visibilitychange', () => {
    sound.pause(document.hidden)
    if (!document.hidden) stir()
  })

  if (debug) Object.assign(window, { worlds: { engine, scroll, route } })
}

// A theme switch paints the world on screen in the new theme first; the frame loop then turns to it.
themeButton.addEventListener('click', () => {
  theme = theme === 'night' ? 'day' : 'night'
  if (!engine) return showTheme(theme)
  const next = theme
  themeButton.setAttribute('aria-busy', 'true') // turns meanwhile
  void residency!.switchTo(next).then(() => {
    if (theme !== next) return // switched again meanwhile
    painted = next
    wake()
  })
})
