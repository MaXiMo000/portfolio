// The chain of worlds: what each one is made of, where its portal opens, and what its panel says.
// Placeholder painters stand in for the rendered plates.
import { bedroom, desk, studio } from './paint.ts'

export type Theme = 'day' | 'night'
export type Painter = (g: CanvasRenderingContext2D, w: number, h: number, theme: Theme) => void

interface Layer { z: number; paint: Painter }

/** The opening into the next world, in its plate's UV space (0..1 across, 0..1 down). */
export interface Portal { z: number; cx: number; cy: number; hw: number; hh: number; r: number; shape: 'rect' | 'ellipse' }

interface Panel { title: string; line: string; proof: string[]; links: { label: string; href: string }[] }

export interface World { id: string; color: string; layers: Layer[]; portal: Portal; panel: Panel }

const TV: Portal = { z: 6, cx: 0.5, cy: 0.52, hw: 0.05, hh: 0.085, r: 0.012, shape: 'rect' }
const PHONE: Portal = { z: 6, cx: 0.5, cy: 0.5, hw: 0.026, hh: 0.12, r: 0.008, shape: 'rect' }
const GLASS: Portal = { z: 6, cx: 0.5, cy: 0.56, hw: 0.03, hh: 0.075, r: 0, shape: 'ellipse' }

export const WORLDS: World[] = [
  {
    id: 'desk',
    color: '#d9932f',
    layers: [
      { z: 14, paint: desk.wall },
      { z: 9, paint: desk.table },
      { z: 6, paint: desk.tv(TV) },
      { z: 3.5, paint: desk.front },
    ],
    portal: TV,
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
    color: '#e0457b',
    layers: [
      { z: 14, paint: studio.backdrop },
      { z: 9, paint: studio.stage },
      { z: 6, paint: studio.podium(PHONE) },
      { z: 3.5, paint: studio.crowd },
    ],
    portal: PHONE,
    panel: {
      title: 'Snazzlebop',
      line: 'A party game show where your friends are the contestants: 37 games, phones as controllers, the TV as the stage.',
      proof: [
        'Every CI run plays all 43 games and checks 19,794 frames, so no phone sees another player’s secrets.',
        '160 rooms, 1,440 live connections, no errors; taps answered in 4 ms.',
      ],
      links: [{ label: 'Play', href: 'https://snazzlebop.com' }],
    },
  },
  {
    id: 'sonar-sleep',
    color: '#3f5fd9',
    layers: [
      { z: 14, paint: bedroom.wall },
      { z: 9, paint: bedroom.bed },
      { z: 6, paint: bedroom.glass(GLASS) },
      { z: 3.5, paint: bedroom.blanket },
    ],
    portal: GLASS,
    panel: {
      title: 'sonar-sleep',
      line: 'Your phone becomes a contact-free breathing sonar.',
      proof: [
        'Tracking stays above 90% even when the phone drops audio and its speaker and mic drift apart.',
        'A simulated four-minute night runs in four seconds in CI.',
      ],
      links: [{ label: 'Code', href: 'https://github.com/MaXiMo000/sonar-sleep' }],
    },
  },
]
