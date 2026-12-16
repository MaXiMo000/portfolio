// The words of each world, as real HTML over the canvas: one panel per world, and the gauge that
// shows where you are and warps to any world.
import { REST, panelOpacity, wrap } from './camera.ts'
import type { World } from './worlds.ts'

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = '') {
  const e = document.createElement(tag)
  if (className) e.className = className
  if (text) e.textContent = text
  return e
}

/** Builds the panels and gauge; returns the per-frame update for scroll position u. */
export function createPanels(host: HTMLElement, gauge: HTMLElement, worlds: World[], go: (world: number) => void) {
  const n = worlds.length
  const pad = (i: number) => String(i).padStart(2, '0')

  const panels = worlds.map((w, i) => {
    const s = el('section', 'panel')
    s.style.setProperty('--accent', w.color)
    s.setAttribute('aria-labelledby', `world-${w.id}`)
    const title = el(i === 0 ? 'h1' : 'h2', 'title', w.panel.title)
    title.id = `world-${w.id}`
    s.append(el('p', 'kicker', `${pad(i + 1)} / ${pad(n)}`), title, el('p', 'line', w.panel.line))
    if (w.panel.proof.length) {
      const list = el('ul', 'proof')
      for (const item of w.panel.proof) list.append(el('li', '', item))
      s.append(list)
    }
    if (w.panel.links.length) {
      const links = el('p', 'links')
      for (const l of w.panel.links) {
        const a = el('a', '', l.label)
        a.href = l.href
        links.append(a)
      }
      s.append(links)
    }
    host.append(s)
    return s
  })

  const rings = worlds.map((w, i) => {
    const b = el('button', 'ring')
    b.type = 'button'
    b.style.setProperty('--accent', w.color)
    b.setAttribute('aria-label', w.panel.title)
    const label = el('span', 'ring-label', w.panel.title)
    label.setAttribute('aria-hidden', 'true')
    b.append(label)
    b.addEventListener('click', () => go(i))
    gauge.append(b)
    return b
  })

  const shown = worlds.map(() => -1)
  let current = -1

  return function update(u: number) {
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
}
