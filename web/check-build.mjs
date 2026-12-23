/**
 * Verifies the built site actually contains what the page promises.
 *
 * Run: npm run check   (after npm run build)
 *
 * Everything is asserted against the built html, so it also proves the page is readable with no
 * JavaScript, and against the built files, so no world ships with a missing plate.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const DIST = 'dist'
const UNLINKED = ['tiny-heist'] // projects with no public page to link to yet
const failures = []
const ok = (label, cond) => { if (!cond) failures.push(label) }

if (!existsSync(join(DIST, 'index.html'))) {
  console.error('dist/index.html does not exist -- the build did not run')
  process.exit(1)
}
const html = readFileSync(join(DIST, 'index.html'), 'utf8')

// Every rendered world has its panel in the markup, with somewhere to go, and every file it draws.
const scenes = readdirSync('src/scenes').filter((f) => f.endsWith('.json'))
const scripts = readdirSync(join(DIST, 'assets')).filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(DIST, 'assets', f), 'utf8')).join('')
const panels = [...html.matchAll(/<section class="panel[ "][\s\S]*?<\/section>/g)].map((m) => m[0])
ok(`one panel per world (${panels.length} panels, ${scenes.length} worlds)`, panels.length === scenes.length)
for (const p of panels) {
  const id = /aria-labelledby="world-([^"]+)"/.exec(p)?.[1]
  ok(`${id}: panel has a title`, /class="title"/.test(p))
  ok(`${id}: panel links somewhere`, UNLINKED.includes(id) || /<a href="https?:\/\/|<a href="mailto:|<a href="\//.test(p))
}
for (const f of scenes) {
  const id = f.replace(/\.json$/, '')
  const m = JSON.parse(readFileSync(join('src/scenes', f), 'utf8'))
  for (const l of m.layers) {
    const plates = Object.values(l.images).flat().map((i) => i.src)
    for (const src of [...plates, ...(l.depth ? [l.depth.src] : []), ...(l.clips ?? []).flatMap((c) => Object.values(c.src))]) ok(`${id}: ${src} shipped`, existsSync(join(DIST, 'worlds', id, src)))
    // browsers that decode AVIF ask for it in place of every plate's WebP (plates.ts)
    for (const src of plates) ok(`${id}: ${src} has its AVIF`, existsSync(join(DIST, 'worlds', id, src.replace(/\.webp$/, '.avif'))))
  }
  ok(`${id}: portal on a real layer`, m.layers[m.portal.layer] !== undefined)
  // browsers keep these files for good (netlify.toml), so their addresses must change when they do
  ok(`${id}: files are addressed by their contents`, new RegExp(`\\b${id}["']?:["'\`][0-9a-f]{8}["'\`]`).test(scripts))
  // an opening that lists sharper crops must ship them, or its rim blurs as the dive closes in
  for (const p of [m.portal, ...(m.doors ?? [])]) {
    const crop = new RegExp(`^[a-z]+/[a-z-]+${p.name ? `\\.${p.name}` : ''}\\.x[\\d.]+\\.webp$`)
    for (const [theme, list] of Object.entries(m.layers[p.layer]?.images ?? {})) {
      if (p.detail?.length) ok(`${id}: ${theme} ${p.name ?? 'portal'} has its sharper crops`, list.some((i) => crop.test(i.src)))
    }
  }
}

// Every case study shows its project's screens, each described, all shipped, and light enough to open quickly.
const stories = panels.filter((p) => p.includes('class="story"'))
stories.forEach((p, i) => {
  const shots = [...p.matchAll(/<img src="([^"]+)" alt="([^"]*)"/g)]
  ok(`case study ${i + 1} shows screens`, shots.length > 0)
  const files = [...shots.map((m) => m[1]), ...[...p.matchAll(/srcset="([^"]+)"/g)].map((m) => m[1])]
  for (const f of files) ok(`${f} shipped`, existsSync(join(DIST, f)))
  for (const [, src, alt] of shots) ok(`${src} has alt text`, alt.trim().length > 0)
  const bytes = files.filter((f) => existsSync(join(DIST, f))).reduce((n, f) => n + statSync(join(DIST, f)).size, 0)
  ok(`case study ${i + 1} screens within 300 KB (${Math.round(bytes / 1024)} KB)`, bytes <= 300 * 1024)
})
ok('every case study is checked', stories.length === 8)

// Every project must be reachable.
const DESTINATIONS = [
  'snazzlebop.com', 'sonar-sleep.onrender.com', 'petri-kz0k.onrender.com', 'labledger-web.onrender.com',
  'github.com/MaXiMo000/arcanum', 'maximo000.github.io/firedrill', 'aninest-frontend.onrender.com',
  'maximo000.github.io/invariant', 'maximo000.github.io/carabiner', 'github.com/MaXiMo000/escrow',
  'github.com/MaXiMo000/drift', 'github.com/MaXiMo000/parity', 'github.com/MaXiMo000/playhead',
  'quiz-app-cp2h.onrender.com', 'github.com/MaXiMo000/toss', 'github.com/MaXiMo000/strata', 'github.com/MaXiMo000/tidewatch',
  'pypi.org/project/satchel-reader', 'maximo000.github.io/slidelore', 'github.com/MaXiMo000/afterglow',
]
for (const url of DESTINATIONS) ok(`reachable: ${url}`, html.includes(url))

// No two links may announce the same thing (WCAG 2.4.4): "Code" appears in several panels, so
// each carries a label that says whose code it is.
const names = []
for (const m of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)) {
  const aria = /aria-label="([^"]*)"/.exec(m[1])
  const name = aria ? aria[1] : m[2].replace(/<[^>]+>/g, '').trim()
  if (name) names.push(name)
}
const seen = new Map()
for (const n of names) seen.set(n, (seen.get(n) || 0) + 1)
const ambiguous = [...seen].filter(([, c]) => c > 1).map(([n]) => n)
ok(`every link has a distinct accessible name${ambiguous.length ? ` (repeated: ${ambiguous.join(', ')})` : ''}`, ambiguous.length === 0)

// Contact routes somewhere.
ok('email link present', html.includes('mailto:'))
ok('CV is linked and shipped', html.includes('ritish-saini-cv.pdf') && existsSync(join(DIST, 'ritish-saini-cv.pdf')))
ok('link preview image shipped', existsSync(join(DIST, 'og.jpg')))
ok('robots.txt and sitemap.xml written', existsSync(join(DIST, 'robots.txt')) && existsSync(join(DIST, 'sitemap.xml')))
ok('no unreplaced placeholders', !html.includes('__SITE__') && !['panels', 'gauge', 'index', 'contact'].some((p) => html.includes(`<!--${p}-->`)))
ok('contact card lists the email and CV', /id="contact-card"[\s\S]*?mailto:[\s\S]*?ritish-saini-cv\.pdf[\s\S]*?<\/div>/.test(html))

// Every world but the first has its own page, so a shared link previews that world.
for (const f of scenes.map((f) => f.replace(/\.json$/, '')).filter((id) => id !== 'desk')) {
  const page = join(DIST, f, 'index.html')
  if (!existsSync(page)) { ok(`${f}: has its own page`, false); continue }
  const w = readFileSync(page, 'utf8')
  ok(`${f}: page has its own address`, w.includes(`/${f}/" />`) && w.includes(`og:url" content="`) && !w.includes('og:url" content="https://ritishsaini.tech/"'))
  ok(`${f}: preview image shipped`, w.includes(`/og/${f}.jpg`) && existsSync(join(DIST, 'og', `${f}.jpg`)))
}
ok('one index entry per world', (html.match(/class="(entry|inside)" type="button" data-world=/g) || []).length === scenes.length)
const pockets = panels.filter((p) => p.startsWith('<section class="panel pocket"')).length
ok('one gauge ring per main world', (html.match(/class="ring"/g) || []).length === scenes.length - pockets)
// Every door leads somewhere, and every pocket world can be reached through one.
const doors = [...html.matchAll(/class="door" type="button" data-world="(\d+)"/g)].map((m) => Number(m[1])) // not the ways back out
ok('every door leads to a world', doors.every((i) => i >= 0 && i < scenes.length))
panels.forEach((p, i) => { if (p.startsWith('<section class="panel pocket"')) ok(`pocket world ${i} has a door into it`, doors.includes(i)) })

// The security headers are a deploy artefact; if _headers stops being copied, the site silently
// loses its CSP and nothing else notices.
const headers = existsSync(join(DIST, '_headers')) ? readFileSync(join(DIST, '_headers'), 'utf8') : ''
ok('_headers shipped', headers.length > 0)
ok('CSP present', headers.includes('Content-Security-Policy'))
ok('CSP still default-src none', headers.includes("default-src 'none'"))
ok('CSP lets the screens play their own loops', headers.includes("media-src 'self'"))
ok('HSTS present', headers.includes('Strict-Transport-Security'))
ok('frame-ancestors locked', headers.includes("frame-ancestors 'none'"))

// Source maps expose the unminified tree to anyone who asks.
const maps = readdirSync(join(DIST, 'assets')).filter((f) => f.endsWith('.map'))
ok(`no source maps published (found ${maps.length})`, maps.length === 0)

if (failures.length) {
  console.error(`FAIL (${failures.length})`)
  for (const f of failures) console.error(`  - ${f}`)
  process.exit(1)
}
console.log(`ok  (build verified: ${scenes.length} worlds, ${DESTINATIONS.length} destinations)`)
