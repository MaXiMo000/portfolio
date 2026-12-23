// A world's own page and the contact card.
import assert from 'node:assert/strict'
import test from 'node:test'
import { backHTML, contactHTML, worldPage } from '../src/markup.ts'
import { WORLDS } from '../src/worlds.ts'

const HEAD = '<title>Home</title><meta name="description" content="d" /><meta property="og:title" content="t" />'
  + '<meta property="og:description" content="d" /><meta property="og:image" content="i" /><meta property="og:url" content="u" />'
  + '<meta name="twitter:image" content="i" /><link rel="canonical" href="u" />'

test("a world's page carries its own title, address and preview image", () => {
  const petri = WORLDS.find((w) => w.id === 'petri')!
  const page = worldPage(HEAD, petri, 'https://example.test')
  assert.match(page, /<title>petri · Ritish Saini<\/title>/)
  assert.match(page, /og:url" content="https:\/\/example\.test\/petri\/"/)
  assert.match(page, /canonical" href="https:\/\/example\.test\/petri\/"/)
  assert.equal(page.match(/og\/petri\.jpg/g)?.length, 2) // og:image and twitter:image
  assert.ok(!page.includes('content="d"'), 'both descriptions are the world\'s own')
})

test('a page missing a tag to rewrite is an error, not a page that previews the wrong world', () => {
  assert.throws(() => worldPage('<title>Home</title>', WORLDS[1], 'https://example.test'), /description/)
})

test('the contact card offers every way to reach me, the email written out', () => {
  const card = contactHTML(WORLDS)
  assert.match(card, /href="mailto:[^"]+">[^<]+@[^<]+</)
  assert.match(card, /ritish-saini-cv\.pdf/)
  assert.match(card, /linkedin\.com/)
})

test('the way back names the world the path came from', () => {
  const at = (id: string) => WORLDS.findIndex((w) => w.id === id), back = backHTML(WORLDS, at('petri'), at('desk'))
  assert.match(back, new RegExp(`class="door back"[^>]* data-world="${at('desk')}" data-exit="-1" aria-label="Back to the desk, out of petri">Back to the desk<`))
  assert.match(backHTML(WORLDS, at('petri'), at('arcanum')), />Back to arcanum</)
})
