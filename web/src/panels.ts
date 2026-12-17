// The words of each world, as real HTML over the canvas (written into the page at build time, see
// markup.ts): one panel per world, and the gauge that shows where you are and warps to any world.
import { REST, panelOpacity, wrap, type Aim } from './camera.ts'
import type { World } from './worlds.ts'

/** Brings the panels and gauge to life; returns their per-frame update and where each world's portal should sit. */
export function createPanels(host: HTMLElement, gauge: HTMLElement, worlds: World[], go: (world: number) => void) {
  const n = worlds.length
  const panels = [...host.querySelectorAll<HTMLElement>('.panel')]
  const rings = [...gauge.querySelectorAll<HTMLButtonElement>('.ring')]
  if (panels.length !== n || rings.length !== n) throw new Error('the page markup does not match the worlds')
  rings.forEach((b, i) => b.addEventListener('click', () => go(i)))

  const shown = worlds.map(() => -1)
  let current = -1

  /** For each world, the centre of the largest part of the screen its panel leaves free, in NDC. */
  function aims(): Aim[] {
    const vw = innerWidth, vh = innerHeight
    return panels.map((p) => {
      const b = p.getBoundingClientRect()
      const [x0, y0, x1, y1] = [
        [0, 0, vw, b.top], [0, b.bottom, vw, vh], [0, 0, b.left, vh], [b.right, 0, vw, vh],
      ].sort((m, n) => Math.max(0, n[2] - n[0]) * Math.max(0, n[3] - n[1]) - Math.max(0, m[2] - m[0]) * Math.max(0, m[3] - m[1]))[0]
      return { x: (x0 + x1) / vw - 1, y: 1 - (y0 + y1) / vh }
    })
  }

  function update(u: number) {
    const k = Math.floor(u), f = u - k, i = wrap(k, n)
    for (let j = 0; j < n; j++) {
      const o = j === i ? Math.round(panelOpacity(f) * 1000) / 1000 : 0
      if (o === shown[j]) continue
      shown[j] = o
      const p = panels[j]
      p.style.opacity = String(o)
      p.style.transform = `translate3d(0, ${((f < REST ? 1 : -1) * (1 - o) * 14).toFixed(2)}px, 0)`
      p.style.visibility = o > 0 ? 'visible' : 'hidden'
      p.inert = o < 0.5
    }
    if (i !== current) {
      rings[current]?.removeAttribute('aria-current')
      rings[i].setAttribute('aria-current', 'step')
      current = i
    }
  }
  return { update, aims }
}
