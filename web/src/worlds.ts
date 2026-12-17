// The chain of worlds: each one's rendered plates (from its manifest), where its portal opens, and
// what its panel says. The last world's portal leads back to the first.
import type { Rect, Span } from './camera.ts'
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

export interface World { id: string; color: string; layers: Layer[]; portal: Portal; panel: Panel }

export const WORLDS: World[] = [
  {
    id: 'desk',
    color: '#d9932f',
    ...scene('desk', deskScene as Manifest),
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
    ...scene('snazzlebop', snazzlebopScene as Manifest),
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
    ...scene('sonar-sleep', sonarSleepScene as Manifest),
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
    ...scene('petri', petriScene as Manifest),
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
    ...scene('labledger', labledgerScene as Manifest),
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
    ...scene('arcanum', arcanumScene as Manifest),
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
    ...scene('firedrill', firedrillScene as Manifest),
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
    ...scene('aninest', aninestScene as Manifest),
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
    ...scene('workshop', workshopScene as Manifest),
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
    ...scene('home', homeScene as Manifest),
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
