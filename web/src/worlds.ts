// The worlds: each one's rendered plates (from its manifest), its openings into other worlds, and
// what its panel says. The main worlds form a ring, each one's portal leading into the next and the
// last back to the first; doors (other openings, named in the manifest) lead off the ring, into
// pocket worlds or across to other worlds, and every pocket's own portal leads on somewhere.
import type { Rect, Span } from './camera.ts'
import type { Pixels } from './compose.ts'
import type { Motes } from './motes.ts'
import { scene, type Door, type Manifest } from './plates.ts'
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
import tinyHeistScene from './scenes/tiny-heist.json' with { type: 'json' }
import quiznestScene from './scenes/quiznest.json' with { type: 'json' }
import tossScene from './scenes/toss.json' with { type: 'json' }
import strataScene from './scenes/strata.json' with { type: 'json' }
import tidewatchScene from './scenes/tidewatch.json' with { type: 'json' }
import satchelScene from './scenes/satchel.json' with { type: 'json' }
import slideloreScene from './scenes/slidelore.json' with { type: 'json' }
import afterglowScene from './scenes/afterglow.json' with { type: 'json' }

export type Theme = 'day' | 'night'
/** Paints the `r` part of a plate (in its uv) at `w` by `h` texels, ready to upload; `fast` while nothing on screen moves (see compose.ts). */
export type Painter = (r: Rect, w: number, h: number, theme: Theme, fast: boolean) => Promise<Pixels>

/**
 * One plate of a world, listed far to near in drawing order. `z` is its nearest depth; a depth map,
 * from `near` to `far` (see shader.ts), gives its shape, otherwise it is flat at `z`.
 */
export interface Layer {
  z: number
  span: Span
  paint: Painter
  depth?: { url: string; near: number; far: number }
  images?: (theme: Theme, crops: string) => string[] // what paint() draws, decoded while it paints: the whole plate, and the close-up crops around the opening named `crops` ('' for none)
  drawn?: Rect // the part of the plate that holds pixels at all (its images are cropped to what they draw)
  density?: (r: Rect, theme: Theme) => number // the sharpest its images are over r, in texels per plate height
  clips?: Clip[]
}

/**
 * A short muted loop drawn over the `rect` part of its plate (a screen playing, say), rendered on
 * the plate's own pixel grid so its edges match the still. A theme without a source shows the still.
 */
export interface Clip { rect: Rect; src: Partial<Record<Theme, string>> }

/**
 * The opening into the next world: a hole in plate `layer`, on a plane at depth `z`, in that plate's
 * uv (0..1 across, 0..1 down). `r` rounds a rect's corners, and an arch's top ones only. `detail`
 * lists its sharper crops, coarsest first, in opening sizes.
 */
export interface Portal { layer: number; z: number; cx: number; cy: number; hw: number; hh: number; r: number; shape: 'rect' | 'arch' | 'ellipse'; detail?: number[] }

/** A screen from a project's own repository, served from public/case/<world id>/; `still` stands in for an animation under reduced motion. */
export interface Shot { src: string; alt: string; w: number; h: number; still?: string }

/** A project's case study: its screens, the problem, how it works, its numbers and what it is built with. */
export interface Story {
  shots: Shot[]
  problem: string
  how: string[]
  stats: { value: string; label: string }[]
  stack: string[]
  tools?: { name: string; line: string }[] // for a world that holds several projects
}

interface Panel { title: string; line: string; proof: string[]; links: { label: string; href: string }[]; story?: Story }

/** An opening of a world into another: its portal (exit 0, the dive's way on) or one of its doors. */
interface Exit { name: string; to: number; portal: Portal }

/** A world as written below: its accent colour, where it is (a few words), its plates and openings, its motes and its panel. */
interface Entry {
  id: string; color: string; place: string; layers: Layer[]; portal: Portal; doors: Door[]; motes: Motes; panel: Panel
  to?: string // where its portal leads: the next main world unless it says
  opens?: Record<string, string> // where each of its doors leads, by door name
  host?: string // for a pocket world: the main world whose door leads into it
}

/**
 * A world, linked: its exits (the portal first) and its way in, the world and exit you come out of
 * when zooming back out of it: the main world before it, or for a pocket world its host's door.
 */
export interface World extends Entry { exits: Exit[]; parent: [number, number]; pocket: boolean }

const ENTRIES: Entry[] = [
  {
    id: 'desk',
    color: '#d9932f',
    place: 'At the desk',
    ...scene('desk', deskScene as Manifest),
    opens: { poster: 'tiny-heist', window: 'home' },
    motes: { kind: 'drift', count: 150, size: 0.0032, speed: 0, twinkle: 0, light: 0.85, colors: { day: ['#fff4dc90', '#ffe6b880'], night: ['#ffc878b0', '#ffe2b090', '#ff9f5a90'] } },
    panel: {
      title: 'Ritish Saini',
      line: 'I build systems that refuse to guess. Backend and AI engineer: Python, FastAPI, LLM systems.',
      proof: ['Scroll, swipe or use the arrow keys: forward dives into the work, sideways looks around. Anything that lights up is a door, too.'],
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
    opens: { screen: 'quiznest', wheel: 'toss' },
    motes: { kind: 'fall', count: 170, size: 0.0036, speed: 0.05, twinkle: 0.7, light: 0.9, colors: { day: ['#ffd166d0', '#ff6b2cc0', '#ff4fa3c0'], night: ['#ffd166e0', '#ff6b2cd0', '#7cf0ffd0'] } },
    panel: {
      title: 'Snazzlebop',
      line: 'A party game show where your friends are the contestants: 37 games, phones as controllers, the TV as the stage.',
      proof: [
        'On every CI run, bots play every game over real connections and check every frame, so no phone sees another player’s secrets.',
        '160 rooms and 1,440 live connections on one laptop core with no errors; taps answered in 4 ms at the median.',
      ],
      story: {
        shots: [
          { src: '/case/snazzlebop/tv.webp', w: 1138, h: 640, alt: 'The TV stage during Property Tycoon: the board, every player’s money, and the room code for joining from a phone' },
          { src: '/case/snazzlebop/lobby.webp', w: 1024, h: 640, alt: 'The lobby: a five-letter room code and QR code for friends to join, and the games to pick from' },
          { src: '/case/snazzlebop/split.webp', w: 1024, h: 640, alt: 'Split or Steal on a phone: the reveal, where two players split the pot and one steals it' },
        ],
        problem: 'A party game show where friends are the contestants: one room code, no sign-up, the show on a TV and everyone playing from their phones, for 1 to 8 players plus an audience.',
        how: [
          'One Python process holds every room in memory. Each game is a pure class with the clock and randomness passed in, and phone moves run under the room’s lock.',
          'A game’s per-player view is the only way its state leaves it; on every CI run, bots play every game over real WebSockets, checking each frame against an allow-list.',
          'Each connection has a one-slot mailbox, so a slow phone never holds up the room, and signed snapshots in Postgres let games survive restarts and deploys.',
        ],
        stats: [
          { value: '1,440', label: 'WebSockets held on one laptop core' },
          { value: '4 ms', label: 'median tap response at that load' },
          { value: '1,300+', label: 'trivia questions in 15 categories' },
        ],
        stack: ['Python', 'FastAPI', 'WebSockets', 'React', 'TypeScript', 'PostgreSQL'],
      },
      links: [{ label: 'Play', href: 'https://snazzlebop.com' }],
    },
  },
  {
    id: 'sonar-sleep',
    color: '#6ff0c8',
    place: 'In a bedroom at night',
    ...scene('sonar-sleep', sonarSleepScene as Manifest),
    opens: { painting: 'strata' },
    motes: { kind: 'drift', count: 110, size: 0.003, speed: 0, twinkle: 0.2, light: 0.9, colors: { day: ['#eef8ff70', '#ffffff60'], night: ['#7fe8ff90', '#b8f3ff70'] } },
    panel: {
      title: 'sonar-sleep',
      line: 'Tracks your breathing overnight with inaudible sound from your phone. No wearable, no camera.',
      proof: [
        'In a simulated bedroom the breathing rate stays within one breath a minute for at least 90% of samples, through clock drift and dropped audio.',
        'On simulated eight-hour nights it finds every planted breathing dip within three seconds.',
      ],
      story: {
        shots: [
          { src: '/case/sonar-sleep/first-screen.webp', w: 296, h: 640, alt: 'The first screen on a phone: the tracker locked onto a simulated sleeper 0.77 m away, breathing 15 times a minute' },
          { src: '/case/sonar-sleep/report.webp', w: 296, h: 640, alt: 'The report of a made-up sample night: 0.7 breathing dips an hour, the average rate and the rate through the night' },
        ],
        problem: 'A contact-free breathing monitor for general wellness: the phone’s own speaker sends inaudible sonar and measures chest movement overnight, with no wearable, no camera and no app store. The first screen shows its tracker following a simulated sleeper before anything asks for a microphone. It is not a medical device.',
        how: [
          'An AudioWorklet plays 18–22 kHz chirps; each microphone frame is mixed with the chirp and Fourier-transformed into range bins about 4.3 cm wide.',
          'The tracker picks the range bin with the strongest breathing motion, fits a circle to its phase trajectory and turns phase into millimeters of chest movement.',
          'Frames are cut where the direct speaker-to-mic sound arrives, so dropped audio and clock drift never reach the tracker. Raw audio never leaves the device.',
        ],
        stats: [
          { value: '90%', label: 'samples within one breath a minute, simulated' },
          { value: '3 s', label: 'to find each planted dip, simulated nights' },
          { value: '7–40', label: 'breaths a minute tested' },
        ],
        stack: ['TypeScript', 'React', 'Web Audio', 'Hono', 'SQLite', 'WebAuthn'],
      },
      links: [{ label: 'Try it', href: 'https://sonar-sleep.onrender.com' }, { label: 'Code', href: 'https://github.com/MaXiMo000/sonar-sleep' }],
    },
  },
  {
    id: 'petri',
    color: '#7fc8a9',
    place: 'Inside a living rock pool',
    ...scene('petri', petriScene as Manifest),
    opens: { bubble: 'tidewatch' },
    motes: { kind: 'bubble', count: 120, size: 0.006, speed: 0.07, twinkle: 0, light: 0.7, colors: { day: ['#e6fbff80', '#c9f1ff70'], night: ['#9ff6e090', '#7cc8ff80'] } },
    panel: {
      title: 'petri',
      line: 'A shared rock pool where creatures that visitors design breed, mutate and evolve, all on one server.',
      proof: [
        'A full pool still takes every new design: it retires the oldest of the biggest family instead of turning anyone away.',
        'Tested on two Node versions and in a real browser, with zero runtime dependencies.',
      ],
      story: {
        shots: [
          { src: '/case/petri/pool.webp', w: 1024, h: 640, alt: 'The rock pool with one creature’s field-guide card open: its species, generation and family history' },
          { src: '/case/petri/landing.webp', w: 1219, h: 640, alt: 'The pool’s front page, crowded with creatures that visitors designed' },
        ],
        problem: 'A shared online rock pool: anyone can design a sea creature, release it, and follow its family as it mutates and evolves alongside everyone else’s, live and around the clock.',
        how: [
          'One Node process runs the simulation around the clock and streams it as server-sent events: the whole pool on connect, then small shared updates.',
          'Server and browser share the simulation code; the page eases between updates and draws the water in WebGL.',
          'No dependencies and no build step: files are served from memory with content-hashed URLs, saves swap whole files, and a restart replays the time it missed.',
        ],
        stats: [
          { value: '0', label: 'dependencies, and no build step' },
          { value: '5', label: 'creature body types' },
          { value: '1 h', label: 'of downtime replayed after a restart' },
        ],
        stack: ['Node.js', 'JavaScript', 'Server-sent events', 'WebGL', 'Web Audio', 'Docker'],
      },
      links: [{ label: 'Visit the pool', href: 'https://petri-kz0k.onrender.com' }, { label: 'Code', href: 'https://github.com/MaXiMo000/petri' }],
    },
  },
  {
    id: 'labledger',
    color: '#e8913a',
    place: 'On a lab bench',
    ...scene('labledger', labledgerScene as Manifest),
    opens: { window: 'satchel' },
    motes: { kind: 'drift', count: 120, size: 0.003, speed: 0, twinkle: 0, light: 0.85, colors: { day: ['#ffffff80', '#fff1d970'], night: ['#ffd9a890', '#ffffff70'] } },
    panel: {
      title: 'LabLedger',
      line: 'Reads lab reports from any laboratory, maps every result to its standard code and charts it over time.',
      proof: [
        'On 88 hand-checked rows from five real reports, 81 now map to the right code and none wrong, up from 30 mapped with at least 8 wrong. The rest go to a person.',
        'One access gate guards every patient route, and a route that skips it fails the build.',
      ],
      story: {
        shots: [
          { src: '/case/labledger/results.webp', w: 1024, h: 640, alt: 'The results page for a sample patient: each test under its standard name, its latest value against its range' },
          { src: '/case/labledger/review.webp', w: 1024, h: 640, alt: 'The review queue: a sodium result LabLedger would not accept alone, with the LOINC code it suggests to confirm' },
        ],
        problem: 'Lab results from different laboratories use different names and units, so one test’s history is scattered across PDFs. LabLedger reads the reports, maps every result to its standard LOINC code and charts it over time; anything uncertain goes to a person. The demo opens with no account and no server to wait for: it is the pipeline’s own answers for six generated reports, saved with the site.',
        how: [
          'A six-stage cascade, from a confirmed alias through curated names and fuzzy matching to an LLM that may only pick from a numbered list of candidates.',
          'Units convert only through a hand-audited table per code, and critical-limit flags have three states, so an unchecked result never reads as an all-clear.',
          'Every patient route declares one gate that checks reach, second factor and audit together; a test drives each route and fails the build if one skips it.',
        ],
        stats: [
          { value: '81/88', label: 'real-report rows mapped right, none wrong' },
          { value: '58,252', label: 'LOINC codes in the local table' },
          { value: '500+', label: 'backend tests on a real MongoDB' },
        ],
        stack: ['Python', 'FastAPI', 'MongoDB', 'Redis', 'React', 'Gemini'],
      },
      links: [{ label: 'Try the demo', href: 'https://labledger-web.onrender.com/demo' }, { label: 'Code', href: 'https://github.com/MaXiMo000/LabLedger' }],
    },
  },
  {
    id: 'arcanum',
    color: '#8b7bff',
    place: 'In the database vault',
    ...scene('arcanum', arcanumScene as Manifest),
    opens: { card: 'satchel' },
    motes: { kind: 'rise', count: 150, size: 0.0034, speed: 0.05, twinkle: 0.6, light: 1, colors: { day: ['#c9c0ffb0', '#ffffffa0'], night: ['#a99bffe0', '#d6ceffc0', '#7f6bffd0'] } },
    panel: {
      title: 'arcanum',
      line: 'A relational database written from scratch. It runs in your browser tab, with a live view of everything happening inside it.',
      proof: [
        'Power is cut at random moments across 60 seeded runs, some in the middle of recovery, and every run must come back intact.',
        '122 hand-written and 400 random queries must return exactly what SQLite returns, and a thousand random interleavings must each match a serial order.',
      ],
      story: {
        shots: [
          { src: '/case/arcanum/demo.webp', w: 960, h: 600, still: '/case/arcanum/demo-still.webp', alt: 'arcanum in a browser tab: five new rows split a B+tree leaf, then Pull the plug stops the engine mid-write and a count shows every saved row came back' },
        ],
        problem: 'Databases are black boxes to most people who use them. arcanum is a relational database written from scratch in pure Python, built so you can watch it work: every internal step is an event, streamed to a live view.',
        how: [
          'Its own pager, B+tree, SQL parser, cost-based optimizer, executor, write-ahead log and crash recovery, with no SQLite or Postgres underneath.',
          'Multi-version concurrency with snapshots, lock waits and deadlock detection; serializable transactions run on serializable snapshot isolation.',
          'It runs in the visitor’s own tab with no server: Python compiled to WebAssembly, in a Web Worker, on the browser’s private file system. Pull the plug and it stops dead mid-write; a fresh worker replays the log and brings back every acknowledged commit.',
        ],
        stats: [
          { value: '60', label: 'seeded runs of random power cuts' },
          { value: '1,000', label: 'random interleavings checked serializable' },
          { value: '2.5 s', label: 'from a cold load to the first query, on a laptop' },
        ],
        stack: ['Python', 'WebAssembly', 'FastAPI', 'React', 'TypeScript', 'three.js'],
      },
      links: [{ label: 'Try it', href: 'https://maximo000.github.io/arcanum/' }, { label: 'Code', href: 'https://github.com/MaXiMo000/arcanum' }],
    },
  },
  {
    id: 'firedrill',
    color: '#86e9de',
    place: 'At the restore drill',
    ...scene('firedrill', firedrillScene as Manifest),
    opens: { fusebox: 'tidewatch' },
    motes: { kind: 'drift', count: 120, size: 0.003, speed: 0, twinkle: 0.3, light: 0.9, colors: { day: ['#ffffff80', '#dffaf690'], night: ['#86e9dea0', '#e6fffb80'] } },
    panel: {
      title: 'firedrill',
      line: 'Restores a database backup into a throwaway container and fails the build if it does not come back.',
      proof: [
        'A dump cut off mid-table restores with psql exiting 0 and 9,710 of 20,000 rows back. firedrill flags it before restoring.',
        'Restored into the version its header claims, the published pagila dump has 140 failing statements; firedrill reads every one.',
      ],
      story: {
        shots: [
          { src: '/case/firedrill/demo.svg', w: 956, h: 664, alt: 'firedrill restoring a dump that was cut off mid-write and reporting ARCHIVE_TRUNCATED, which psql alone restores with exit 0' },
        ],
        problem: 'A backup nobody has restored proves nothing. firedrill restores a PostgreSQL, MySQL or MariaDB backup into a throwaway, version-matched container and fails CI the day it stops being restorable.',
        how: [
          'It reads the server version from the dump itself, restores into a matching container, then checks structure, volume, meaning and integrity in turn.',
          'Anything that could not run, from missing Docker to an unreadable archive, reports that it could not verify, with a non-zero exit; never a pass.',
          'It never trusts exit codes: restore output is classified line by line, and a plain dump missing its completion line is flagged as truncated before restoring.',
        ],
        stats: [
          { value: '9,710', label: 'of 20,000 rows back, and psql exits 0' },
          { value: '140', label: 'pagila statements failing at its stated version' },
          { value: '13–18', label: 'PostgreSQL versions tested end to end' },
        ],
        stack: ['Python', 'Docker', 'PostgreSQL', 'MySQL', 'SQLite', 'GitHub Actions'],
      },
      links: [{ label: 'Docs', href: 'https://maximo000.github.io/firedrill/' }, { label: 'Code', href: 'https://github.com/MaXiMo000/firedrill' }],
    },
  },
  {
    id: 'aninest',
    color: '#ff2d78',
    place: 'In the night market',
    ...scene('aninest', aninestScene as Manifest),
    opens: { lantern: 'quiznest' },
    motes: { kind: 'glow', count: 140, size: 0.0035, speed: 0, twinkle: 0.5, light: 1, colors: { day: ['#fff1c990', '#ffd27a80'], night: ['#ff9d4de0', '#ffcf7ad0', '#ff4f8bd0'] } },
    panel: {
      title: 'AniNest',
      line: 'An anime and manga tracker that keeps answering when the services it depends on go down.',
      proof: [
        'With every data provider hanging at once, 88.3% of requests are still answered, at a 6 ms median.',
        'Integration tests, an outage drill, and browser tests that play every game in Chromium.',
      ],
      story: {
        shots: [
          { src: '/case/aninest/home.webp', w: 1024, h: 640, alt: 'AniNest’s home page: free episodes, today’s puzzle and search by vibe, above a featured title that is airing now' },
          { src: '/case/aninest/games.webp', w: 1024, h: 640, alt: 'The Game Zone: daily puzzles and streak games built from AniNest’s own data' },
        ],
        problem: 'A home base for anime and manga fans: discover and track what you watch and read, write reviews, watch official free episodes, play games, and hear about new episodes and chapters. It leans on outside data services that go down.',
        how: [
          'No framework on either side: a Vite single-page app in plain JavaScript and an Express API on SQLite; only the server talks to outside services.',
          'Every outside call goes through one helper with an 8-second timeout and a breaker per host that stops calling for 30 s after five failures in a row.',
          'A cache keeps the last good copy of pages and rankings, served when a service is down, or after 1.5 s when it is slow. The home page carries a saved copy of its own, so it opens while the server is still waking.',
        ],
        stats: [
          { value: '88.3%', label: 'requests answered with every provider hanging' },
          { value: '6 ms', label: 'median response during that outage' },
          { value: '11', label: 'games with 13 leaderboards' },
        ],
        stack: ['JavaScript', 'Vite', 'Node.js', 'Express', 'SQLite', 'Playwright'],
      },
      links: [{ label: 'Visit', href: 'https://aninest-frontend.onrender.com' }, { label: 'Code', href: 'https://github.com/MaXiMo000/AniNest' }],
    },
  },
  {
    id: 'workshop',
    color: '#3fb950',
    place: 'In the workshop',
    ...scene('workshop', workshopScene as Manifest),
    opens: { board: 'slidelore' },
    motes: { kind: 'drift', count: 140, size: 0.0032, speed: 0, twinkle: 0, light: 0.85, colors: { day: ['#fff4dc90', '#ffffff70'], night: ['#ffd59ab0', '#fff0d090'] } },
    panel: {
      title: 'The proof tools',
      line: 'Open-source tools that check what software actually did against what it claimed, and keep the evidence.',
      proof: [
        'invariant checks every rule with a real verifier: pass, fail or unverified, and unverified never passes.',
        'The others each prove one thing: new security findings, silently stopped jobs, undeclared traffic, broken API contracts, an agent session replayed.',
      ],
      story: {
        shots: [
          { src: '/case/workshop/playhead.webp', w: 1024, h: 640, alt: 'playhead replaying an agent session: edits on a timeline, and one flagged because the file on disk is not what the agent said it wrote' },
          { src: '/case/workshop/carabiner.svg', w: 956, h: 740, alt: 'carabiner scanning a repo, locking the existing findings as a baseline, then failing only on a new unpinned action' },
          { src: '/case/workshop/escrow.svg', w: 804, h: 626, alt: 'escrow checking three jobs, then flagging a nightly backup that silently stopped pinging' },
        ],
        problem: 'Software often reports success it cannot back up: a security control that never ran, a scheduled job that silently stopped, a device talking where it should not. These six tools check what systems claim, and keep the evidence.',
        how: [
          'In invariant and carabiner, a check that could not run is reported as unverified and fails the build; it never counts as a pass.',
          'invariant runs the others as verifiers: one file of named checks against real systems, written up as evidence with a checksum manifest.',
          'Each is measured on real inputs: carabiner on 40 well-known repositories, escrow on the 100 most-starred, drift on real network logs.',
        ],
        tools: [
          { name: 'invariant', line: 'Runs named checks against real systems and writes a proof bundle, not just pass or fail.' },
          { name: 'carabiner', line: 'One-command repository security: a baseline for new findings, and drills proving protections fire.' },
          { name: 'escrow', line: 'Flags scheduled jobs that silently stopped running, not just ones that failed.' },
          { name: 'drift', line: 'Checks a device’s real network traffic against its declared allow-list.' },
          { name: 'parity', line: 'Checks each live API response against its OpenAPI or GraphQL schema.' },
          { name: 'playhead', line: 'Replays an AI coding agent’s edits and commands on a timeline you can scrub.' },
        ],
        stats: [
          { value: '40', label: 'repositories in carabiner’s benchmark' },
          { value: '24', label: 'top-100 repos with a schedule needing attention' },
          { value: '171', label: 'devices drift checked from real logs' },
        ],
        stack: ['Python', 'FastAPI', 'React', 'Scapy', 'Docker', 'GitHub Actions'],
      },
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
    opens: { attic: 'afterglow' },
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
  // The pocket worlds: smaller projects, each inside an item of a main world (its host's door in `opens`).
  {
    id: 'tiny-heist',
    color: '#c77dff',
    place: 'In the giant’s bedroom',
    host: 'desk',
    to: 'snazzlebop',
    ...scene('tiny-heist', tinyHeistScene as Manifest),
    motes: { kind: 'drift', count: 110, size: 0.003, speed: 0, twinkle: 0, light: 0.85, colors: { day: ['#fff4dc90', '#ffffff60'], night: ['#d9b3ffa0', '#ffffff60'] } },
    panel: {
      title: 'Tiny Heist',
      line: 'A co-op stealth heist for Roblox: tiny thieves carry a sleeping giant’s treasures back to their mouse hole without waking her.',
      proof: [
        '21 treasures, from a cookie crumb to Grandma’s false teeth, each in four looks. A test builds every one and checks it stands upright.',
        'Crews of up to 8. A loud crew gets no rest: Grandma hunts where the noise was, so no two nights go the same way.',
      ],
      links: [],
    },
  },
  {
    id: 'quiznest',
    color: '#5b8cff',
    place: 'At the quiz tournament',
    host: 'snazzlebop',
    to: 'aninest',
    ...scene('quiznest', quiznestScene as Manifest),
    motes: { kind: 'glow', count: 110, size: 0.0032, speed: 0, twinkle: 0.5, light: 1, colors: { day: ['#ffffff80', '#cfe0ff80'], night: ['#8fb0ffc0', '#ffd27ac0'] } },
    panel: {
      title: 'QuizNest',
      line: 'An AI quiz app: it writes the questions, grades written answers and runs live quiz battles between players.',
      proof: [
        'Scores are graded on the server against each quiz’s stored answers, never the ones a player sends.',
        '201 backend and 55 frontend tests run on every push, and the build fails if one breaks or a suite stops loading.',
      ],
      links: [
        { label: 'Try it', href: 'https://quiz-app-cp2h.onrender.com' },
        { label: 'Code', href: 'https://github.com/MaXiMo000/Quiz-App' },
      ],
    },
  },
  {
    id: 'toss',
    color: '#ff7a59',
    place: 'Between your devices',
    host: 'snazzlebop',
    to: 'slidelore',
    ...scene('toss', tossScene as Manifest),
    motes: { kind: 'drift', count: 100, size: 0.003, speed: 0, twinkle: 0, light: 0.85, colors: { day: ['#ffffff80', '#fff1d970'], night: ['#ffc9a8a0', '#ffffff60'] } },
    panel: {
      title: 'Toss',
      line: 'Flick photos and files between your own phone, tablet and computer: aim at a device and they land on its screen.',
      proof: [
        'Everything is sealed on your device with AES-256-GCM. The key never reaches the server, which only passes encrypted bytes along.',
        'Files up to 4 GB arrive byte for byte, never re-compressed, and lost pieces are sent again until the file is whole.',
      ],
      links: [{ label: 'Code', href: 'https://github.com/MaXiMo000/toss' }],
    },
  },
  {
    id: 'strata',
    color: '#c9974a',
    place: 'Over the map table',
    host: 'sonar-sleep',
    to: 'afterglow',
    ...scene('strata', strataScene as Manifest),
    motes: { kind: 'drift', count: 140, size: 0.0032, speed: 0, twinkle: 0, light: 0.85, colors: { day: ['#fff4dc90', '#ffffff70'], night: ['#ffd59ab0', '#fff0d090'] } },
    panel: {
      title: 'strata',
      line: 'A time-travel map of New York: type an address and slide back through two centuries of maps laid over today’s city.',
      proof: [
        '3,510 historical maps from 123 different years, 1609 to 2000, each with its source, its license and how far off it is in meters.',
        'Ten random Manhattan addresses each show 35 to 67 years of maps.',
      ],
      links: [{ label: 'Code', href: 'https://github.com/MaXiMo000/strata' }],
    },
  },
  {
    id: 'tidewatch',
    color: '#4fb7c9',
    place: 'Out at sea',
    host: 'petri',
    to: 'petri',
    ...scene('tidewatch', tidewatchScene as Manifest),
    motes: { kind: 'drift', count: 130, size: 0.003, speed: 0, twinkle: 0.4, light: 0.9, colors: { day: ['#ffffff90', '#dff4fa80'], night: ['#bfeaf5a0', '#ffffff70'] } },
    panel: {
      title: 'Tidewatch',
      line: 'Your infrastructure as a living sea: services are islands, requests are ships of light, and latency rolls in as fog and storms.',
      proof: [
        'With 41 services on screen, the simplest view now takes 9 draw calls a frame instead of 121.',
        'Under load in CI, 20 connections knock at once: 5 get in, the rest are turned away, and memory stays flat.',
      ],
      links: [{ label: 'Code', href: 'https://github.com/MaXiMo000/tidewatch' }],
    },
  },
  {
    id: 'satchel',
    color: '#b5793f',
    place: 'On the window seat',
    host: 'arcanum',
    to: 'strata',
    ...scene('satchel', satchelScene as Manifest),
    motes: { kind: 'drift', count: 100, size: 0.003, speed: 0, twinkle: 0, light: 0.85, colors: { day: ['#fff4dc80', '#ffffff60'], night: ['#ffd9a890', '#ffffff50'] } },
    panel: {
      title: 'satchel',
      line: 'A small local archive of what you read: it saves a page’s text once, into one file you can search with no network and no account.',
      proof: [
        'Checked against twelve real pages, from Paul Graham and Wikipedia to arXiv: all twelve save.',
        'Essays keep their paragraphs. One that used to come back as a single 66,000-character line now keeps all 234.',
      ],
      links: [
        { label: 'PyPI', href: 'https://pypi.org/project/satchel-reader/' },
        { label: 'Code', href: 'https://github.com/MaXiMo000/satchel' },
      ],
    },
  },
  {
    id: 'slidelore',
    color: '#ffb020',
    place: 'In the lecture hall',
    host: 'workshop',
    to: 'desk',
    ...scene('slidelore', slideloreScene as Manifest),
    motes: { kind: 'drift', count: 170, size: 0.0032, speed: 0, twinkle: 0, light: 0.9, colors: { day: ['#ffffff80', '#fff4dc80'], night: ['#ffe2b0a0', '#ffffff70'] } },
    panel: {
      title: 'Slidelore',
      line: '100 slide layouts in 64 looks, free for people and AI assistants: type your words, pick a look, download a deck you can still edit.',
      proof: [
        'Every test run sets real text in all 19,200 combinations of layout, look and sample, and fails on any overflow, overlap or weak contrast.',
        'A deck doctor scores any PowerPoint file in the browser, without uploading it.',
      ],
      links: [
        { label: 'Open it', href: 'https://maximo000.github.io/slidelore' },
        { label: 'Code', href: 'https://github.com/MaXiMo000/slidelore' },
      ],
    },
  },
  {
    id: 'afterglow',
    color: '#ff8a5b',
    place: 'In the city of code',
    host: 'home',
    to: 'tidewatch',
    ...scene('afterglow', afterglowScene as Manifest),
    motes: { kind: 'rise', count: 140, size: 0.0032, speed: 0.03, twinkle: 0.6, light: 1, colors: { day: ['#ffffff60', '#ffe9d080'], night: ['#ffb27ac0', '#ffe3b0a0', '#ff6b4ac0'] } },
    panel: {
      title: 'Afterglow',
      line: 'Paste a public GitHub repository and its whole history grows into a night city you can scroll through and fly over.',
      proof: [
        'Repositories are treated as hostile: a path like ../../etc/passwd or a terminal escape code comes out as plain text, never as a file path.',
        'Every pull request checks the city’s draw calls per frame against a budget: at most 60 on the simple tier.',
      ],
      links: [{ label: 'Code', href: 'https://github.com/MaXiMo000/afterglow' }],
    },
  },
]

/** Resolves every world's exits and way in; a door a world names must exist in its manifest. */
export function connect(entries: Entry[]): World[] {
  const index = new Map(entries.map((e, i) => [e.id, i]))
  const find = (id: string, from: string) => {
    const i = index.get(id)
    if (i === undefined) throw new Error(`${from} leads to ${id}, which is not a world`)
    return i
  }
  const main = entries.flatMap((e, i) => (e.host ? [] : [i]))
  const worlds = entries.map((e): World => {
    const ring = main.indexOf(index.get(e.id)!)
    const to = e.to ? find(e.to, e.id) : main[(ring + 1) % main.length]
    const exits: Exit[] = [{ name: 'portal', to, portal: e.portal }]
    for (const [name, id] of Object.entries(e.opens ?? {})) {
      const door = e.doors.find((d) => d.name === name)
      if (!door) throw new Error(`${e.id} has no door called ${name}`)
      exits.push({ name, to: find(id, e.id), portal: door.portal })
    }
    return { ...e, exits, parent: [0, 0], pocket: e.host !== undefined }
  })
  for (const [i, w] of worlds.entries()) {
    const from = w.host === undefined ? main[(main.indexOf(i) - 1 + main.length) % main.length] : find(w.host, w.id)
    const e = worlds[from].exits.findIndex((x) => x.to === i)
    if (e < 0) throw new Error(`${worlds[from].id} has no way into ${w.id}`)
    w.parent = [from, e]
  }
  return worlds
}

export const WORLDS: World[] = connect(ENTRIES)

const pad = (n: number) => String(n).padStart(2, '0')

/** A world's number as its panel shows it: 04 for the fourth main world, 03.1 for the first pocket world inside the third. */
export function numberOf(worlds: World[], i: number): string {
  const w = worlds[i]
  if (!w.pocket) return pad(worlds.filter((x) => !x.pocket).indexOf(w) + 1)
  const host = w.parent[0], pockets = worlds[host].exits.filter((x) => worlds[x.to].pocket)
  return `${numberOf(worlds, host)}.${pockets.findIndex((x) => x.to === i) + 1}`
}

/** A world's place in the count: 04 / 10 for a main world, 03.1 for a pocket world. */
export const countOf = (worlds: World[], i: number) => numberOf(worlds, i) + (worlds[i].pocket ? '' : ` / ${pad(worlds.filter((w) => !w.pocket).length)}`)

/** The main world a world belongs to on the ring: itself, or a pocket world's host. */
export const mainOf = (worlds: World[], i: number) => (worlds[i].pocket ? worlds[i].parent[0] : i)
