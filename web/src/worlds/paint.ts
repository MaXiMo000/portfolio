// Placeholder plates, painted in code so the engine can be judged before the rendered plates exist.
// Each painter fills one depth layer of one world, for day or night. Shapes stay near the centre,
// where every aspect ratio sees them; the edges are margin for wide screens and drift.
import type { Painter, Portal, Theme } from './worlds.ts'

type G = CanvasRenderingContext2D

function rr(g: G, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath()
  g.roundRect(x, y, w, h, r)
}

function vgrad(g: G, w: number, h: number, top: string, bottom: string) {
  const v = g.createLinearGradient(0, 0, 0, h)
  v.addColorStop(0, top)
  v.addColorStop(1, bottom)
  g.fillStyle = v
  g.fillRect(0, 0, w, h)
}

function glow(g: G, x: number, y: number, r: number, color: string, alpha = 1) {
  const c = g.createRadialGradient(x, y, 0, x, y, r)
  c.addColorStop(0, color)
  c.addColorStop(1, 'transparent')
  g.globalAlpha = alpha
  g.fillStyle = c
  g.fillRect(x - r, y - r, 2 * r, 2 * r)
  g.globalAlpha = 1
}

const night = (t: Theme) => t === 'night'

/** Body of a device framing a portal opening, with a dark bezel and a lit screen behind the cut. */
function device(g: G, w: number, h: number, p: Portal, body: string, pad: [number, number, number, number], screen: string) {
  const cx = p.cx * w, cy = p.cy * h, hw = p.hw * w, hh = p.hh * h
  const [l, t, r, b] = pad
  rr(g, cx - hw - l, cy - hh - t, 2 * hw + l + r, 2 * hh + t + b, Math.min(l, t) * 0.9)
  g.fillStyle = body
  g.fill()
  const bez = Math.min(l, t) * 0.35
  rr(g, cx - hw - bez, cy - hh - bez, 2 * hw + 2 * bez, 2 * hh + 2 * bez, p.r * w + bez)
  g.fillStyle = '#0b0b10'
  g.fill()
  rr(g, cx - hw, cy - hh, 2 * hw, 2 * hh, p.r * w)
  g.fillStyle = screen
  g.fill()
}

export const desk: Record<'wall' | 'table' | 'front', Painter> & { tv: (p: Portal) => Painter } = {
  wall(g, w, h, t) {
    vgrad(g, w, h, night(t) ? '#1a1623' : '#efe3cf', night(t) ? '#2a2033' : '#d6c1a0')
    const x = w * 0.27, y = h * 0.16, ww = w * 0.13, wh = h * 0.34
    const sky = g.createLinearGradient(0, y, 0, y + wh)
    sky.addColorStop(0, night(t) ? '#0c1636' : '#9ccbf2')
    sky.addColorStop(1, night(t) ? '#1d2b57' : '#e6f1fb')
    g.fillStyle = sky
    g.fillRect(x, y, ww, wh)
    if (night(t)) glow(g, x + ww * 0.7, y + wh * 0.3, wh * 0.18, '#f4f1d8', 0.9)
    g.strokeStyle = night(t) ? '#3b2b2a' : '#8a6f52'
    g.lineWidth = w * 0.006
    g.strokeRect(x, y, ww, wh)
    g.beginPath()
    g.moveTo(x + ww / 2, y)
    g.lineTo(x + ww / 2, y + wh)
    g.stroke()
    if (!night(t)) glow(g, w * 0.42, h * 0.62, h * 0.45, 'rgba(255,236,200,.8)', 0.5)
  },
  table(g, w, h, t) {
    const top = h * 0.66
    const wood = g.createLinearGradient(0, top, 0, h)
    wood.addColorStop(0, night(t) ? '#3d2819' : '#946039')
    wood.addColorStop(1, night(t) ? '#24170e' : '#6a4224')
    g.fillStyle = wood
    g.fillRect(w * 0.08, top, w * 0.84, h - top)
    g.fillStyle = night(t) ? '#5a3b25' : '#b47a4a'
    g.fillRect(w * 0.08, top, w * 0.84, h * 0.012)
    // desk lamp on the left; lit at night
    const lx = w * 0.36, ly = top
    g.strokeStyle = night(t) ? '#c8c2b8' : '#2b2b30'
    g.lineWidth = w * 0.004
    g.beginPath()
    g.moveTo(lx, ly)
    g.lineTo(lx + w * 0.02, ly - h * 0.22)
    g.lineTo(lx + w * 0.055, ly - h * 0.3)
    g.stroke()
    g.beginPath()
    g.moveTo(lx + w * 0.04, ly - h * 0.33)
    g.lineTo(lx + w * 0.08, ly - h * 0.24)
    g.lineTo(lx + w * 0.025, ly - h * 0.26)
    g.closePath()
    g.fillStyle = night(t) ? '#e7dcc6' : '#2b2b30'
    g.fill()
    if (night(t)) glow(g, lx + w * 0.06, ly - h * 0.02, h * 0.3, 'rgba(255,196,120,.9)', 0.85)
  },
  tv: (p) => (g, w, h, t) => {
    const hw = p.hw * w, hh = p.hh * h
    // antennas, legs, then the body around the screen
    g.strokeStyle = night(t) ? '#bfb6a8' : '#3b3b40'
    g.lineWidth = w * 0.003
    g.beginPath()
    g.moveTo(p.cx * w - hw * 0.3, p.cy * h - hh * 1.5)
    g.lineTo(p.cx * w - hw * 1.1, p.cy * h - hh * 2.6)
    g.moveTo(p.cx * w + hw * 0.3, p.cy * h - hh * 1.5)
    g.lineTo(p.cx * w + hw * 1.2, p.cy * h - hh * 2.5)
    g.stroke()
    g.fillStyle = night(t) ? '#2a1d17' : '#4a3326'
    g.fillRect(p.cx * w - hw * 1.2, p.cy * h + hh * 1.45, hw * 0.25, hh * 0.5)
    g.fillRect(p.cx * w + hw * 1.25, p.cy * h + hh * 1.45, hw * 0.25, hh * 0.5)
    device(g, w, h, p, night(t) ? '#8e2f22' : '#c8462f', [hw * 0.5, hh * 0.45, hw * 0.95, hh * 0.45], '#9fe7f5')
    for (const k of [0.35, 0.75]) {
      g.beginPath()
      g.arc(p.cx * w + hw * 1.45, p.cy * h - hh + hh * 2 * k, hw * 0.16, 0, Math.PI * 2)
      g.fillStyle = '#e9c46a'
      g.fill()
    }
    if (night(t)) glow(g, p.cx * w, p.cy * h, hw * 4, 'rgba(150,230,255,.5)', 0.6)
  },
  front(g, w, h, t) {
    // a mug and a stack of books at the bottom edges, framing the view
    rr(g, w * 0.17, h * 0.76, w * 0.05, h * 0.16, w * 0.008)
    g.fillStyle = night(t) ? '#c9c2b6' : '#f2ede4'
    g.fill()
    const books = night(t) ? ['#2f4a3a', '#5a2a2a', '#2c3550'] : ['#3f6b52', '#8a3b3b', '#3d4c75']
    books.forEach((c, i) => {
      g.fillStyle = c
      g.fillRect(w * (0.74 - i * 0.006), h * (0.9 - i * 0.05), w * 0.12, h * 0.05)
    })
  },
}

export const studio: Record<'backdrop' | 'stage' | 'crowd', Painter> & { podium: (p: Portal) => Painter } = {
  backdrop(g, w, h, t) {
    vgrad(g, w, h, night(t) ? '#160b28' : '#3a2560', night(t) ? '#2b1146' : '#5b3a8a')
    // marquee arch of bulbs
    const n = 46
    for (let i = 0; i < n; i++) {
      const a = Math.PI * (i / (n - 1))
      const x = w * 0.5 - Math.cos(a) * w * 0.3, y = h * 0.62 - Math.sin(a) * h * 0.5
      glow(g, x, y, w * 0.007, night(t) ? '#ffd27a' : '#fff1c9', 0.95)
    }
    if (night(t)) {
      for (const x of [0.3, 0.7]) {
        const c = g.createLinearGradient(w * x, 0, w * 0.5, h)
        c.addColorStop(0, 'rgba(255,230,190,.28)')
        c.addColorStop(1, 'transparent')
        g.fillStyle = c
        g.beginPath()
        g.moveTo(w * x - w * 0.01, 0)
        g.lineTo(w * x + w * 0.01, 0)
        g.lineTo(w * 0.56, h)
        g.lineTo(w * 0.44, h)
        g.closePath()
        g.fill()
      }
    }
  },
  stage(g, w, h, t) {
    const floor = g.createLinearGradient(0, h * 0.7, 0, h)
    floor.addColorStop(0, night(t) ? '#2a1236' : '#4b2a63')
    floor.addColorStop(1, night(t) ? '#0e0614' : '#2a173b')
    g.fillStyle = floor
    g.fillRect(0, h * 0.7, w, h * 0.3)
    // prize wheel, left
    const cx = w * 0.33, cy = h * 0.45, r = h * 0.17
    const cols = ['#e0457b', '#f4d35e', '#2ec4b6', '#f7f3e3']
    for (let i = 0; i < 12; i++) {
      g.beginPath()
      g.moveTo(cx, cy)
      g.arc(cx, cy, r, (i / 12) * Math.PI * 2, ((i + 1) / 12) * Math.PI * 2)
      g.fillStyle = cols[i % 4]
      g.fill()
    }
    g.lineWidth = w * 0.004
    g.strokeStyle = '#f4d35e'
    g.beginPath()
    g.arc(cx, cy, r, 0, Math.PI * 2)
    g.stroke()
    // big screen, right
    rr(g, w * 0.6, h * 0.26, w * 0.12, h * 0.26, w * 0.006)
    g.fillStyle = '#0b0b10'
    g.fill()
    rr(g, w * 0.605, h * 0.275, w * 0.11, h * 0.23, w * 0.004)
    g.fillStyle = night(t) ? '#2ec4b6' : '#7fe3d8'
    g.fill()
  },
  podium: (p) => (g, w, h, t) => {
    const hw = p.hw * w, hh = p.hh * h, cx = p.cx * w, cy = p.cy * h
    g.beginPath()
    g.moveTo(cx - hw * 3.2, cy + hh * 1.25)
    g.lineTo(cx + hw * 3.2, cy + hh * 1.25)
    g.lineTo(cx + hw * 3.8, h)
    g.lineTo(cx - hw * 3.8, h)
    g.closePath()
    g.fillStyle = night(t) ? '#a82f5a' : '#e0457b'
    g.fill()
    device(g, w, h, p, '#16161c', [hw * 0.22, hh * 0.12, hw * 0.22, hh * 0.14], '#f4d35e')
    if (night(t)) glow(g, cx, cy, hh * 1.6, 'rgba(244,211,94,.45)', 0.7)
  },
  crowd(g, w, h, t) {
    g.fillStyle = night(t) ? '#07030c' : '#1c0f29'
    for (let i = 0; i < 26; i++) {
      const x = w * (0.08 + i * 0.033) + (i % 2) * w * 0.01
      const y = h * (0.97 - (i % 3) * 0.015)
      g.beginPath()
      g.arc(x, y, h * 0.045, 0, Math.PI * 2)
      g.fill()
    }
  },
}

export const bedroom: Record<'wall' | 'bed' | 'blanket', Painter> & { glass: (p: Portal) => Painter } = {
  wall(g, w, h, t) {
    vgrad(g, w, h, night(t) ? '#0c1330' : '#e3ebf6', night(t) ? '#17214a' : '#c3d2ea')
    const x = w * 0.6, y = h * 0.14, ww = w * 0.12, wh = h * 0.32
    g.fillStyle = night(t) ? '#0a1840' : '#bfe0fb'
    g.fillRect(x, y, ww, wh)
    if (night(t)) glow(g, x + ww * 0.3, y + wh * 0.35, wh * 0.16, '#f2f4ff', 0.9)
    else glow(g, x + ww * 0.5, y + wh * 0.5, wh * 0.9, 'rgba(255,250,230,.9)', 0.6)
    g.fillStyle = night(t) ? '#2a3366' : '#9fb4d8'
    g.fillRect(x - ww * 0.18, y - h * 0.02, ww * 0.18, wh + h * 0.06)
    g.fillRect(x + ww, y - h * 0.02, ww * 0.18, wh + h * 0.06)
  },
  bed(g, w, h, t) {
    rr(g, w * 0.2, h * 0.58, w * 0.34, h * 0.3, w * 0.01)
    g.fillStyle = night(t) ? '#26305c' : '#8ea6d4'
    g.fill()
    rr(g, w * 0.22, h * 0.53, w * 0.08, h * 0.08, w * 0.015)
    g.fillStyle = night(t) ? '#c9d2f0' : '#f5f7fc'
    g.fill()
    // the sleeper under the blanket
    g.beginPath()
    g.ellipse(w * 0.38, h * 0.6, w * 0.12, h * 0.07, 0, Math.PI, 0)
    g.fillStyle = night(t) ? '#3a4a86' : '#b3c5ea'
    g.fill()
    if (night(t)) {
      g.strokeStyle = 'rgba(120,220,255,.45)'
      g.lineWidth = w * 0.0025
      for (let i = 1; i <= 5; i++) {
        g.beginPath()
        g.arc(w * 0.5, h * 0.6, h * 0.06 * i, Math.PI * 1.05, Math.PI * 1.6)
        g.stroke()
      }
    }
  },
  glass: (p) => (g, w, h, t) => {
    const hw = p.hw * w, hh = p.hh * h, cx = p.cx * w, cy = p.cy * h
    // nightstand under the glass
    g.fillStyle = night(t) ? '#3a2a24' : '#b08a66'
    g.fillRect(cx - hw * 4, cy + hh * 1.35, hw * 8, h - cy - hh * 1.35)
    // glass body around the water
    rr(g, cx - hw * 1.35, cy - hh * 1.6, hw * 2.7, hh * 2.95, hw * 0.4)
    g.fillStyle = night(t) ? 'rgba(160,190,255,.25)' : 'rgba(255,255,255,.55)'
    g.fill()
    g.lineWidth = w * 0.002
    g.strokeStyle = night(t) ? 'rgba(200,220,255,.7)' : 'rgba(90,110,140,.6)'
    g.stroke()
    g.beginPath()
    g.ellipse(cx, cy, hw, hh, 0, 0, Math.PI * 2)
    g.fillStyle = night(t) ? '#2f7dbf' : '#8fd3ff'
    g.fill()
    // the phone on the stand, its screen glowing
    rr(g, cx + hw * 2, cy + hh * 1.05, hw * 1.6, hh * 0.3, hw * 0.1)
    g.fillStyle = '#121218'
    g.fill()
    if (night(t)) glow(g, cx + hw * 2.8, cy + hh * 1.2, hh, 'rgba(120,220,255,.5)', 0.8)
  },
  blanket(g, w, h, t) {
    g.fillStyle = night(t) ? '#1e2749' : '#7f97c8'
    g.beginPath()
    g.moveTo(0, h * 0.86)
    g.quadraticCurveTo(w * 0.2, h * 0.8, w * 0.36, h * 0.92)
    g.lineTo(w * 0.36, h)
    g.lineTo(0, h)
    g.closePath()
    g.fill()
    g.beginPath()
    g.moveTo(w, h * 0.88)
    g.quadraticCurveTo(w * 0.8, h * 0.83, w * 0.66, h * 0.95)
    g.lineTo(w * 0.66, h)
    g.lineTo(w, h)
    g.closePath()
    g.fill()
  },
}
