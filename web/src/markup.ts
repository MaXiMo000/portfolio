// The page's words as HTML, written into index.html at build time so every word is there before any
// script runs (search engines, link previews, no JavaScript). The page script then brings them to life.
import type { World } from './worlds.ts'

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&${({ '&': 'amp', '<': 'lt', '>': 'gt', '"': 'quot', "'": '#39' })[c]};`)
const pad = (i: number) => String(i).padStart(2, '0')
/** When a part of a panel starts to arrive, as a share of the panel's arrival (see styles.css). */
const at = (d: number) => `--d:${d.toFixed(3)}`

/** A title split for its reveal: each word stays whole, and its letters rise one after another. */
function letters(title: string) {
  const n = title.length
  let i = 0
  return title.split(' ').map((word) => {
    const chars = [...word].map((c) => `<span class="c" style="${at((i++ / n) * 0.4)}">${escape(c)}</span>`).join('')
    i++ // the space
    return `<span class="w">${chars}</span>`
  }).join(' ')
}

const ARROW = '<svg class="arrow" viewBox="0 0 12 12" aria-hidden="true"><path d="M3.5 8.5l5-5M4.5 3.5h4v4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'

/** One panel per world: where it is, its title, line, proof and links. */
export function panelsHTML(worlds: World[]) {
  return worlds.map((w, i) => {
    const title = i === 0 ? 'h1' : 'h2'
    const proof = w.panel.proof.length
      ? `<ul class="proof">${w.panel.proof.map((p, k) => `<li style="${at(0.36 + k * 0.08)}">${escape(p)}</li>`).join('')}</ul>`
      : ''
    const links = w.panel.links.length
      // the label names the world too, since "Code" appears in several panels
      ? `<p class="links" style="${at(0.5)}">${w.panel.links.map((l) => `<a href="${escape(l.href)}" aria-label="${escape(`${l.label} · ${w.panel.title}`)}"><span>${escape(l.label)}</span>${ARROW}</a>`).join('')}</p>`
      : ''
    return `<section class="panel" style="--accent:${w.color}" data-n="${pad(i + 1)}" aria-labelledby="world-${w.id}">`
      + `<p class="kicker"><span class="count">${pad(i + 1)} / ${pad(worlds.length)}</span>`
      // the place name decodes on arrival (panels.ts); screen readers get it whole
      + `<span class="place"><span class="sr">${escape(w.place)}</span><span aria-hidden="true">${escape(w.place)}</span></span></p>`
      + `<${title} class="title" id="world-${w.id}"><span class="sr">${escape(w.panel.title)}</span><span aria-hidden="true">${letters(w.panel.title)}</span></${title}>`
      + `<p class="line" style="${at(0.24)}">${escape(w.panel.line)}</p>${proof}${links}</section>`
  }).join('\n')
}

/** The index: one entry per world, to warp there. */
export function indexHTML(worlds: World[]) {
  return worlds.map((w, i) =>
    `<li><button class="entry" type="button" data-world="${i}" style="--accent:${w.color};--i:${i}">`
    + `<span class="num">${pad(i + 1)}</span><span class="name">${escape(w.panel.title)}</span><span class="where">${escape(w.place)}</span></button></li>`).join('')
}

/** The gauge: one ring per world, to warp there. */
export function gaugeHTML(worlds: World[]) {
  return worlds.map((w) =>
    `<button class="ring" type="button" style="--accent:${w.color}" aria-label="${escape(w.panel.title)}">`
    + `<span class="ring-label" aria-hidden="true">${escape(w.panel.title)}</span></button>`).join('')
}
