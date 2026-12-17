// The chain of worlds: each one's rendered plates (from its manifest), where its portal opens, and
// what its panel says. The last world's portal leads back to the first.
import type { Rect, Span } from './camera.ts'
import type { Motes } from './motes.ts'
import { scene, type Manifest } from './plates.ts'
import deskScene from './scenes/desk.json' with { type: 'json' }
import snazzlebopScene from './scenes/snazzlebop.json' with { type: 'json' }
import sonarSleepScene from './scenes/sonar-sleep.json' with { type: 'json' }
import petriScene from './scenes/petri.json' with { type: 'json' }
import labledgerScene from './scenes/labledger.json' with { type: 'json' }
import arcanumScene from './scenes/arcanum.json' with { type: 'json' }
import firedrillScene from './scenes/firedrill.json' with { type: 'json' }
import aninestScene from './scenes/aninest.json' with { type: 'json' }
import workshopScene from './scenes/workshop.json' with { type: 'json' }
import homeScene from './scenes/home.json' with { type: 'json' }

export type Theme = 'day' | 'night'
export type Painter = (g: CanvasRenderingContext2D, w: number, h: number, theme: Theme) => void

/**
 * One plate of a world, listed far to near in drawing order. `z` is its nearest depth; a depth map,
 * stored between `near` and `far`, gives its shape, otherwise it is flat at `z`.
 */
export interface Layer {
  z: number
  span: Span
  paint: Painter
  depth?: { url: string; near: number; far: number; inverse?: boolean } // inverse: the map stores 1 / depth
  images?: (theme: Theme) => string[] // what paint() draws, decoded while it paints
  density?: (r: Rect, theme: Theme) => number // the sharpest its images are over r, in texels per plate height
}

/**
 * The opening into the next world: a hole in plate `layer`, on a plane at depth `z`, in that plate's
 * uv (0..1 across, 0..1 down). `detail` lists its sharper crops, coarsest first, in opening sizes.
 */
export interface Portal { layer: number; z: number; cx: number; cy: number; hw: number; hh: number; r: number; shape: 'rect' | 'ellipse'; detail?: number[] }

interface Panel { title: string; line: string; proof: string[]; links: { label: string; href: string }[] }

/** A world: its accent colour, where it is (a few words), its plates and portal, its motes and its panel. */
export interface World { id: string; color: string; place: string; layers: Layer[]; portal: Portal; motes: Motes; panel: Panel }

export const WORLDS: World[] = [
  {
    id: 'desk',
    color: '#d9932f',
    place: 'At the desk',
    ...scene('desk', deskScene as Manifest),
    motes: { kind: 'drift', count: 150, size: 0.0032, speed: 0, twinkle: 0, light: 0.85, colors: { day: ['#fff4dc90', '#ffe6b880'], night: ['#ffc878b0', '#ffe2b090', '#ff9f5a90'] } },
    panel: {
      title: 'Ritish Saini',
      line: 'I build systems that refuse to guess. Backend and AI engineer: Python, FastAPI, LLM systems.',
      proof: ['Scroll, swipe or press the arrow keys to dive into the work.'],
      links: [
        { label: 'GitHub', href: 'https://github.com/MaXiMo000' },
        { label: 'LinkedIn', href: 'https://www.linkedin.com/in/ritish-saini-2540a5253' },
        { label: 'CV', href: '/ritish-saini-cv.pdf' },
      ],
    },
  },
  {
    id: 'snazzlebop',
    color: '#ff6b2c',
    place: 'On the game show stage',
    ...scene('snazzlebop', snazzlebopScene as Manifest),
    motes: { kind: 'fall', count: 170, size: 0.0036, speed: 0.05, twinkle: 0.7, light: 0.9, colors: { day: ['#ffd166d0', '#ff6b2cc0', '#ff4fa3c0'], night: ['#ffd166e0', '#ff6b2cd0', '#7cf0ffd0'] } },
    panel: {
      title: 'Snazzlebop',
      line: 'A party game show where your friends are the contestants: 37 games, phones as controllers, the TV as the stage.',
      proof: [
        'Every CI run plays all 43 games and checks about 26,500 frames, so no phone sees another player’s secrets.',
        '160 rooms, 1,440 live connections, no errors; taps answered in 4 ms.',
      ],
      links: [{ label: 'Play', href: 'https://snazzlebop.com' }],
    },
  },
  {
    id: 'sonar-sleep',
    color: '#6ff0c8',
    place: 'In a bedroom at night',
    ...scene('sonar-sleep', sonarSleepScene as Manifest),
    motes: { kind: 'drift', count: 110, size: 0.003, speed: 0, twinkle: 0.2, light: 0.9, colors: { day: ['#eef8ff70', '#ffffff60'], night: ['#7fe8ff90', '#b8f3ff70'] } },
    panel: {
      title: 'sonar-sleep',
      line: 'Tracks your breathing overnight with inaudible sound from your phone. No wearable, no camera.',
      proof: [
        'Breathing stays within one breath a minute for at least 90% of the night, even when audio drops out and the clock drifts.',
        'On simulated eight-hour nights it finds every planted breathing dip within three seconds.',
      ],
      links: [{ label: 'Try it', href: 'https://sonar-sleep.onrender.com' }, { label: 'Code', href: 'https://github.com/MaXiMo000/sonar-sleep' }],
    },
  },
  {
    id: 'petri',
    color: '#7fc8a9',
    place: 'Inside a living rock pool',
    ...scene('petri', petriScene as Manifest),
    motes: { kind: 'bubble', count: 120, size: 0.006, speed: 0.07, twinkle: 0, light: 0.7, colors: { day: ['#e6fbff80', '#c9f1ff70'], night: ['#9ff6e090', '#7cc8ff80'] } },
    panel: {
      title: 'petri',
      line: 'A shared rock pool where creatures that visitors design breed, mutate and evolve, all on one server.',
      proof: [
        'A full pool still takes every new design: it retires the oldest of the biggest family instead of turning anyone away.',
        'Tested on two Node versions and in a real browser, with zero runtime dependencies.',
      ],
      links: [{ label: 'Visit the pool', href: 'https://petri-kz0k.onrender.com' }, { label: 'Code', href: 'https://github.com/MaXiMo000/petri' }],
    },
  },
  {
    id: 'labledger',
    color: '#e8913a',
    place: 'On a lab bench',
    ...scene('labledger', labledgerScene as Manifest),
    motes: { kind: 'drift', count: 120, size: 0.003, speed: 0, twinkle: 0, light: 0.85, colors: { day: ['#ffffff80', '#fff1d970'], night: ['#ffd9a890', '#ffffff70'] } },
    panel: {
      title: 'LabLedger',
      line: 'Reads lab reports from any laboratory, maps every result to its standard code and charts it over time.',
      proof: [
        'On 88 hand-checked rows from five real reports, correct matches rose from 30 to 81 and wrong ones fell to zero. Unclear rows go to a person.',
        'One access check guards all 19 patient routes, and a test fails if a new route skips it.',
      ],
      links: [{ label: 'Try the demo', href: 'https://labledger-web.onrender.com' }, { label: 'Code', href: 'https://github.com/MaXiMo000/LabLedger' }],
    },
  },
  {
    id: 'arcanum',
    color: '#8b7bff',
    place: 'In the database vault',
    ...scene('arcanum', arcanumScene as Manifest),
    motes: { kind: 'rise', count: 150, size: 0.0034, speed: 0.05, twinkle: 0.6, light: 1, colors: { day: ['#c9c0ffb0', '#ffffffa0'], night: ['#a99bffe0', '#d6ceffc0', '#7f6bffd0'] } },
    panel: {
      title: 'arcanum',
      line: 'A relational database written from scratch, with a live view of everything happening inside it.',
      proof: [
        'Power is cut at random moments across 60 seeded runs, some in the middle of recovery, and every run must come back intact.',
        '522 queries must return exactly what SQLite returns, and 1,000 random interleavings must each match a serial order.',
      ],
      links: [{ label: 'Code', href: 'https://github.com/MaXiMo000/arcanum' }],
    },
  },
  {
    id: 'firedrill',
    color: '#86e9de',
    place: 'At the restore drill',
    ...scene('firedrill', firedrillScene as Manifest),
    motes: { kind: 'drift', count: 120, size: 0.003, speed: 0, twinkle: 0.3, light: 0.9, colors: { day: ['#ffffff80', '#dffaf690'], night: ['#86e9dea0', '#e6fffb80'] } },
    panel: {
      title: 'firedrill',
      line: 'Restores a database backup into a throwaway container and fails the build if it does not come back.',
      proof: [
        'A 2,000-customer dump cut off at 60% restores with psql reporting success. firedrill catches it.',
        'The published pagila dump has 140 statements that fail while psql still exits cleanly.',
      ],
      links: [{ label: 'Docs', href: 'https://maximo000.github.io/firedrill/' }, { label: 'Code', href: 'https://github.com/MaXiMo000/firedrill' }],
    },
  },
  {
    id: 'aninest',
    color: '#ff2d78',
    place: 'In the night market',
    ...scene('aninest', aninestScene as Manifest),
    motes: { kind: 'glow', count: 140, size: 0.0035, speed: 0, twinkle: 0.5, light: 1, colors: { day: ['#fff1c990', '#ffd27a80'], night: ['#ff9d4de0', '#ffcf7ad0', '#ff4f8bd0'] } },
    panel: {
      title: 'AniNest',
      line: 'An anime and manga tracker that keeps answering when the services it depends on go down.',
      proof: [
        'With every data provider hanging at once, 88.3% of requests are still answered, 95% of them within 1.5 seconds.',
        '322 automated tests across the server, the app and a real browser.',
      ],
      links: [{ label: 'Visit', href: 'https://aninest-frontend.onrender.com' }, { label: 'Code', href: 'https://github.com/MaXiMo000/AniNest' }],
    },
  },
  {
    id: 'workshop',
    color: '#3fb950',
    place: 'In the workshop',
    ...scene('workshop', workshopScene as Manifest),
    motes: { kind: 'drift', count: 140, size: 0.0032, speed: 0, twinkle: 0, light: 0.85, colors: { day: ['#fff4dc90', '#ffffff70'], night: ['#ffd59ab0', '#fff0d090'] } },
    panel: {
      title: 'The proof tools',
      line: 'Open-source tools that check what software actually did against what it claimed, and keep the evidence.',
      proof: [
        'invariant checks every rule with a real verifier: pass, fail or unverified, and unverified never passes.',
        'The others each prove one thing: new security findings, silently stopped jobs, undeclared traffic, broken API contracts, an agent session replayed.',
      ],
      links: [
        { label: 'invariant', href: 'https://maximo000.github.io/invariant/' },
        { label: 'carabiner', href: 'https://maximo000.github.io/carabiner/' },
        { label: 'escrow', href: 'https://github.com/MaXiMo000/escrow' },
        { label: 'drift', href: 'https://github.com/MaXiMo000/drift' },
        { label: 'parity', href: 'https://github.com/MaXiMo000/parity' },
        { label: 'playhead', href: 'https://github.com/MaXiMo000/playhead' },
      ],
    },
  },
  {
    id: 'home',
    color: '#f0b45a',
    place: 'Home',
    ...scene('home', homeScene as Manifest),
    motes: { kind: 'glow', count: 130, size: 0.0034, speed: 0, twinkle: 0.8, light: 1, colors: { day: ['#ffffff70', '#fff7c260'], night: ['#d9ff7ae0', '#fff27ad0'] } },
    panel: {
      title: 'Experience',
      line: 'Backend developer at Wizcommerce, April 2025 to September 2026: production APIs on a multi-tenant platform.',
      proof: [
        '30+ REST APIs on FastAPI with 30% faster data retrieval, and search on Elasticsearch about 40% faster.',
        'PostgreSQL and SQLAlchemy rework cut database load by 25%; long-running work moved onto Celery, with Sentry alerts.',
        'B.Tech in Computer Science Engineering, Chitkara University, 2022 to 2026, CGPA 9.02.',
      ],
      links: [
        { label: 'Email', href: 'mailto:ritishsaini1995@gmail.com' },
        { label: 'LinkedIn', href: 'https://www.linkedin.com/in/ritish-saini-2540a5253' },
        { label: 'GitHub', href: 'https://github.com/MaXiMo000' },
        { label: 'CV', href: '/ritish-saini-cv.pdf' },
      ],
    },
  },
]
