import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import { contactHTML, gaugeHTML, indexHTML, panelsHTML, worldPage } from './src/markup.ts'
import { WORLDS } from './src/worlds.ts'

/**
 * The only place the public origin is written down: og:url, og:image, canonical, robots.txt and
 * sitemap.xml all come from it. SITE_URL (set in the host's environment) wins.
 */
const SITE = (process.env.SITE_URL || 'https://ritishsaini.tech').replace(/\/+$/, '')

/**
 * Writes the page's words into index.html (readable before any script runs, see markup.ts), the
 * public origin into its links, a page per world at its own address, and robots.txt and sitemap.xml.
 */
function page(): Plugin {
  return {
    name: 'page',
    transformIndexHtml(html) {
      let out = html.replace('<!--panels-->', panelsHTML(WORLDS)).replace('<!--gauge-->', gaugeHTML(WORLDS))
        .replace('<!--index-->', indexHTML(WORLDS)).replace('<!--contact-->', contactHTML(WORLDS)).replaceAll('__SITE__', SITE)
      // Visit counts, off unless UMAMI_WEBSITE_ID is set: the script and its beacon go through /u/
      // (proxied in netlify.toml), so the page only ever talks to its own origin.
      const umami = process.env.UMAMI_WEBSITE_ID
      if (umami) {
        if (!/^[0-9a-f-]{36}$/i.test(umami)) throw new Error('UMAMI_WEBSITE_ID is not a uuid')
        out = out.replace('</head>', `<script defer src="/u/script.js" data-website-id="${umami}"></script></head>`)
      }
      return out
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n` })
      this.emitFile({
        type: 'asset',
        fileName: 'sitemap.xml',
        source: '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
          + `  <url><loc>${SITE}/</loc><changefreq>monthly</changefreq><priority>1.0</priority></url>\n`
          + WORLDS.slice(1).map((w) => `  <url><loc>${SITE}/${w.id}/</loc><changefreq>monthly</changefreq><priority>0.8</priority></url>\n`).join('')
          + '</urlset>\n',
      })
    },
    // Every world but the first (the page itself) gets its own address, /petri, for sharing.
    writeBundle({ dir = 'dist' }) {
      const html = readFileSync(join(dir, 'index.html'), 'utf8')
      for (const w of WORLDS.slice(1)) {
        mkdirSync(join(dir, w.id), { recursive: true })
        writeFileSync(join(dir, w.id, 'index.html'), worldPage(html, w, SITE))
      }
    },
  }
}

/**
 * A fingerprint of each world's rendered files. It goes into their addresses (see plates.ts), so
 * browsers may keep them for good (netlify.toml) and still fetch a world afresh once it changes.
 */
function fingerprints() {
  return Object.fromEntries(WORLDS.map(({ id }) => {
    const hash = createHash('sha256'), dir = join(import.meta.dirname, 'public/worlds', id)
    const files = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => f.includes('.')) // not the folders
    for (const f of files.sort()) hash.update(f).update(readFileSync(join(dir, f)))
    return [id, hash.digest('hex').slice(0, 8)]
  }))
}

export default defineConfig({ plugins: [page()], define: { __PRINTS__: JSON.stringify(fingerprints()) } })
