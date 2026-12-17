// The page's words as HTML, written into index.html at build time so every word is there before any
// script runs (search engines, link previews, no JavaScript). The page script then brings them to life.
import type { World } from './worlds.ts'

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&${({ '&': 'amp', '<': 'lt', '>': 'gt', '"': 'quot', "'": '#39' })[c]};`)
const pad = (i: number) => String(i).padStart(2, '0')

/** One panel per world: its number, title, line, proof and links. */
export function panelsHTML(worlds: World[]) {
  return worlds.map((w, i) => {
    const title = i === 0 ? 'h1' : 'h2'
    const proof = w.panel.proof.length ? `<ul class="proof">${w.panel.proof.map((p) => `<li>${escape(p)}</li>`).join('')}</ul>` : ''
    const links = w.panel.links.length
      // the label names the world too, since "Code" appears in several panels
      ? `<p class="links">${w.panel.links.map((l) => `<a href="${escape(l.href)}" aria-label="${escape(`${l.label} · ${w.panel.title}`)}">${escape(l.label)}</a>`).join('')}</p>`
      : ''
    return `<section class="panel" style="--accent:${w.color}" aria-labelledby="world-${w.id}">`
      + `<p class="kicker">${pad(i + 1)} / ${pad(worlds.length)}</p>`
      + `<${title} class="title" id="world-${w.id}">${escape(w.panel.title)}</${title}>`
      + `<p class="line">${escape(w.panel.line)}</p>${proof}${links}</section>`
  }).join('\n')
}

/** The gauge: one ring per world, to warp there. */
export function gaugeHTML(worlds: World[]) {
  return worlds.map((w) =>
    `<button class="ring" type="button" style="--accent:${w.color}" aria-label="${escape(w.panel.title)}">`
    + `<span class="ring-label" aria-hidden="true">${escape(w.panel.title)}</span></button>`).join('')
}
