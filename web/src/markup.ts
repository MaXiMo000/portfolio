// The page's words as HTML, written into index.html at build time so every word is there before any
// script runs (search engines, link previews, no JavaScript). The page script then brings them to life.
import { countOf, numberOf, type Story, type World } from './worlds.ts'

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&${({ '&': 'amp', '<': 'lt', '>': 'gt', '"': 'quot', "'": '#39' })[c]};`)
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

/** A world's links; the label names the world too, since "Code" appears in several places. */
const linksHTML = (w: World) => w.panel.links.map((l) =>
  `<a href="${escape(l.href)}" aria-label="${escape(`${l.label} · ${w.panel.title}`)}"><span>${escape(l.label)}</span>${ARROW}</a>`).join('')

/**
 * A case study's screens, in a strip that scrolls sideways. They load lazily, so nothing is fetched
 * until the strip is on screen: in the case-study dialog, or on the plain page.
 */
function shotsHTML(s: Story, title: string) {
  return `<div class="shots" role="region" aria-label="${escape(`Screens of ${title}`)}" tabindex="0">` + s.shots.map((p) => {
    const img = `<img src="${p.src}" alt="${escape(p.alt)}" width="${p.w}" height="${p.h}" loading="lazy" decoding="async">`
    return p.still ? `<picture><source media="(prefers-reduced-motion: reduce)" srcset="${p.still}">${img}</picture>` : img
  }).join('') + `</div>`
}

/** A case study's body: in its panel for readers without JavaScript, and in the case-study dialog. */
export function storyHTML(s: Story) {
  const list = (items: string[]) => items.map((x) => `<li>${escape(x)}</li>`).join('')
  return `<div class="story-body">`
    + `<section class="story-problem"><h3>The problem</h3><p>${escape(s.problem)}</p></section>`
    + `<section class="story-how"><h3>How it works</h3><ol>${list(s.how)}</ol></section>`
    + (s.tools ? `<section class="story-tools"><h3>The tools</h3><ul>${s.tools.map((t) => `<li><b>${escape(t.name)}</b> ${escape(t.line)}</li>`).join('')}</ul></section>` : '')
    + `<section class="story-stats"><h3>In numbers</h3><dl>${s.stats.map((t) => `<div><dt>${escape(t.label)}</dt><dd>${escape(t.value)}</dd></div>`).join('')}</dl></section>`
    + `<section class="story-stack"><h3>Built with</h3><ul>${list(s.stack)}</ul></section>`
    + `</div>`
}

/** The case-study dialog for world i, with the case studies before and after it. */
export function caseHTML(worlds: World[], i: number, prev: number, next: number) {
  const w = worlds[i]
  return `<article class="case" style="--accent:${w.color}">`
    + `<header class="case-head"><p class="case-kicker">${countOf(worlds, i)} · Case study</p><button class="close" type="button">Close</button></header>`
    + `<div class="case-grid"><div class="case-intro"><h2 id="case-title">${escape(w.panel.title)}</h2>`
    + `<p class="line">${escape(w.panel.line)}</p><p class="links">${linksHTML(w)}</p>${shotsHTML(w.panel.story!, w.panel.title)}</div>${storyHTML(w.panel.story!)}</div>`
    + `<footer class="case-foot"><button type="button" data-world="${prev}"><span aria-hidden="true">←</span> ${escape(worlds[prev].panel.title)}</button>`
    + `<button type="button" data-world="${next}">${escape(worlds[next].panel.title)} <span aria-hidden="true">→</span></button></footer></article>`
}

/** A world as a place to be in or go back to: its title, unless that names something else than a place. */
const asPlace = (w: World) => ({ desk: 'the desk', home: 'the house' })[w.id] ?? w.panel.title

/** A button to world i, through exit `exit` of the world it is in: named, as the world behind a door may also be the one the path came from. */
const doorHTML = (i: number, exit: number, label: string, text: string) =>
  `<button class="door${exit < 0 ? ' back' : ''}" type="button" data-world="${i}" data-exit="${exit}" aria-label="${escape(label)}">${escape(text)}</button>`

/** The way back out of pocket world i to the world the path came from: its host, or another world that leads there (see panels.ts). */
export function backHTML(worlds: World[], i: number, from: number) {
  const place = asPlace(worlds[from])
  return doorHTML(from, -1, `Back to ${place}, out of ${worlds[i].panel.title}`, `Back to ${place}`)
}

/**
 * World i's doors, as buttons that dive through them, and the way back out of a pocket world: every
 * way through works by keyboard, and on a narrow screen that leaves a door off to the side.
 */
function doorsHTML(worlds: World[], i: number) {
  const w = worlds[i]
  const ways = w.exits.slice(1).map(({ to }, e) => doorHTML(to, e + 1, `Step inside ${worlds[to].panel.title}`, worlds[to].panel.title))
  if (w.pocket) ways.push(backHTML(worlds, i, w.parent[0]))
  if (!ways.length) return ''
  return `<p class="doors" style="${at(0.58)}">${w.exits.length > 1 ? '<span class="label">Step inside</span>' : ''}${ways.join('')}</p>`
}

/** One panel per world: where it is, its title, line, proof, links and doors, and its case study if it has one. */
export function panelsHTML(worlds: World[]) {
  return worlds.map((w, i) => {
    const title = i === 0 ? 'h1' : 'h2'
    const proof = w.panel.proof.length
      ? `<ul class="proof">${w.panel.proof.map((p, k) => `<li style="${at(0.36 + k * 0.08)}">${escape(p)}</li>`).join('')}</ul>`
      : ''
    const more = w.panel.story ? `<button class="more" type="button" data-story="${i}">Case study</button>` : ''
    const links = w.panel.links.length || more ? `<p class="links" style="${at(0.5)}">${more}${linksHTML(w)}</p>` : ''
    const story = w.panel.story ? `<div class="story">${shotsHTML(w.panel.story, w.panel.title)}${storyHTML(w.panel.story)}</div>` : ''
    return `<section class="panel${w.pocket ? ' pocket' : ''}" style="--accent:${w.color}" data-n="${numberOf(worlds, i)}" aria-labelledby="world-${w.id}">`
      + `<p class="kicker"><span class="count">${countOf(worlds, i)}</span>`
      // the place name decodes on arrival (panels.ts); screen readers get it whole
      + `<span class="place"><span class="sr">${escape(w.place)}</span><span aria-hidden="true">${escape(w.place)}</span></span></p>`
      + `<${title} class="title" id="world-${w.id}" tabindex="-1"><span class="sr">${escape(w.panel.title)}</span><span aria-hidden="true">${letters(w.panel.title)}</span></${title}>`
      + `<p class="line" style="${at(0.24)}">${escape(w.panel.line)}</p>${proof}${links}${doorsHTML(worlds, i)}${story}</section>`
  }).join('\n')
}

/** The index: one row per main world, to go there, with the pocket worlds inside it as chips on its row. */
export function indexHTML(worlds: World[]) {
  const pocket = (host: number) => worlds.flatMap((p, j) => (p.pocket && p.parent[0] === host
    ? [`<button class="inside" type="button" data-world="${j}" style="--accent:${p.color}" aria-label="${escape(`${p.panel.title}, a world within ${asPlace(worlds[host])}`)}">${escape(p.panel.title)}</button>`]
    : []))
  let row = 0
  return worlds.map((w, i) => {
    if (w.pocket) return ''
    const inside = pocket(i)
    return `<li style="--i:${row++}"><button class="entry" type="button" data-world="${i}" style="--accent:${w.color}">`
      + `<span class="num">${numberOf(worlds, i)}</span><span class="name">${escape(w.panel.title)}</span><span class="where">${escape(w.place)}</span></button>`
      + (inside.length ? `<span class="insides">${inside.join('')}</span>` : '') + '</li>'
  }).join('')
}

/** The gauge: one ring per main world, to go there. */
export function gaugeHTML(worlds: World[]) {
  return worlds.filter((w) => !w.pocket).map((w) =>
    `<button class="ring" type="button" style="--accent:${w.color}" aria-label="${escape(w.panel.title)}">`
    + `<span class="ring-label" aria-hidden="true">${escape(w.panel.title)}</span></button>`).join('')
}

/** The contact card behind the corner button: the ways to reach me from the last world, one tap from any world. */
export function contactHTML(worlds: World[]) {
  const home = worlds.find((w) => w.id === 'home')
  if (!home) throw new Error('the worlds have no home world to take contact links from')
  return `<p class="heading" id="contact-title">Get in touch</p><ul>` + home.panel.links.map((l) => {
    const text = l.href.startsWith('mailto:') ? l.href.slice('mailto:'.length) : l.label
    return `<li><a href="${escape(l.href)}">${escape(text)}</a></li>`
  }).join('') + `</ul>`
}

/**
 * A world's own page (/petri/, where the host serves it): the same page with that world's title, description, address and
 * preview image, so a shared link shows that world. The page script opens on it (see main.ts).
 */
export function worldPage(html: string, w: World, site: string) {
  const title = escape(`${w.panel.title} · Ritish Saini`), line = escape(w.panel.line)
  const url = `${site}/${w.id}/`, image = `${site}/og/${w.id}.jpg`
  const swaps: [RegExp, string][] = [
    [/(<title>)[^<]*/, title],
    [/(<meta name="description" content=")[^"]*/, line],
    [/(<meta property="og:title" content=")[^"]*/, title],
    [/(<meta property="og:description" content=")[^"]*/, line],
    [/(<meta property="og:image" content=")[^"]*/, image],
    [/(<meta property="og:url" content=")[^"]*/, url],
    [/(<meta name="twitter:image" content=")[^"]*/, image],
    [/(<link rel="canonical" href=")[^"]*/, url],
  ]
  for (const [re, value] of swaps) {
    if (!re.test(html)) throw new Error(`index.html has no ${re.source}`)
    html = html.replace(re, (_, head: string) => head + value)
  }
  return html
}
