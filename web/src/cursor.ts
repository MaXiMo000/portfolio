// A cursor for mice and trackpads: a dot on the pointer and a ring that trails it, swelling over
// anything clickable; links and buttons lean towards the pointer as it nears them.
const TRAIL = 14 // ring follow rate, 1/s
const PULL = 0.28 // how far a link leans towards the pointer, as a share of the distance
const REACH = 18 // pixels around a link where it starts to lean

export function createCursor(root: HTMLElement) {
  const el = document.createElement('div')
  el.id = 'cursor'
  el.setAttribute('aria-hidden', 'true')
  el.innerHTML = '<span class="trail"></span><span class="tip"></span>'
  const tag = document.createElement('span') // a word beside the ring, outside its blending so it stays readable
  tag.id = 'cursor-tag'
  tag.setAttribute('aria-hidden', 'true')
  document.body.append(el, tag)
  const [ring, dot] = el.children as unknown as [HTMLElement, HTMLElement]

  const at = { x: innerWidth / 2, y: innerHeight / 2 }, trail = { ...at }
  let leaning: HTMLElement | null = null

  function lean(target: HTMLElement | null, x: number, y: number) {
    if (leaning && leaning !== target) {
      leaning.style.removeProperty('--mx')
      leaning.style.removeProperty('--my')
    }
    leaning = target
    if (!target) return
    const b = target.getBoundingClientRect()
    target.style.setProperty('--mx', `${((x - (b.left + b.width / 2)) * PULL).toFixed(1)}px`)
    target.style.setProperty('--my', `${((y - (b.top + b.height / 2)) * PULL).toFixed(1)}px`)
  }

  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return
    at.x = e.clientX
    at.y = e.clientY
    dot.style.transform = `translate3d(${at.x}px, ${at.y}px, 0)`
    el.classList.add('on')
    root.classList.add('has-cursor') // the system pointer hides only once this one is showing
    const hit = (e.target as Element | null)?.closest?.<HTMLElement>('a, button') ?? null
    el.classList.toggle('over', hit !== null)
    // a link keeps leaning while the pointer is a little way out, so it does not snap back at its edge
    let near: HTMLElement | null = hit?.matches('.links a, .links .more') ? hit : null
    if (!near && leaning) {
      const b = leaning.getBoundingClientRect()
      if (e.clientX > b.left - REACH && e.clientX < b.right + REACH && e.clientY > b.top - REACH && e.clientY < b.bottom + REACH) near = leaning
    }
    lean(near, e.clientX, e.clientY)
  }, { passive: true })
  document.documentElement.addEventListener('pointerleave', () => {
    el.classList.remove('on')
    lean(null, 0, 0)
  })
  addEventListener('pointerdown', () => el.classList.add('down'))
  addEventListener('pointerup', () => el.classList.remove('down'))

  return {
    /** Shows a word in the ring (empty for none). */
    label(text: string) {
      if (text) tag.textContent = text
      el.classList.toggle('labelled', text !== '')
      tag.classList.toggle('on', text !== '')
    },
    /** Moves the ring towards the pointer; true while it is still catching up. */
    update(dt: number) {
      const k = 1 - Math.exp(-dt * TRAIL)
      trail.x += (at.x - trail.x) * k
      trail.y += (at.y - trail.y) * k
      ring.style.transform = `translate3d(${trail.x.toFixed(1)}px, ${trail.y.toFixed(1)}px, 0)`
      tag.style.transform = `translate3d(${(trail.x + 46).toFixed(1)}px, ${(trail.y + 30).toFixed(1)}px, 0)`
      return Math.abs(at.x - trail.x) + Math.abs(at.y - trail.y) > 0.2
    },
  }
}
