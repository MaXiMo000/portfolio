import { defineConfig, type Plugin } from 'vite'
import { gaugeHTML, indexHTML, panelsHTML } from './src/markup.ts'
import { WORLDS } from './src/worlds.ts'

/**
 * The only place the public origin is written down: og:url, og:image, canonical, robots.txt and
 * sitemap.xml all come from it. SITE_URL (set in the host's environment) wins.
 */
const SITE = (process.env.SITE_URL || 'https://ritishsaini.tech').replace(/\/+$/, '')

/**
 * Writes the page's words into index.html (readable before any script runs, see markup.ts), the
 * public origin into its links, and robots.txt and sitemap.xml next to it.
 */
function page(): Plugin {
  return {
    name: 'page',
    transformIndexHtml(html) {
      let out = html.replace('<!--panels-->', panelsHTML(WORLDS)).replace('<!--gauge-->', gaugeHTML(WORLDS))
        .replace('<!--index-->', indexHTML(WORLDS)).replaceAll('__SITE__', SITE)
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
          + `  <url><loc>${SITE}/</loc><changefreq>monthly</changefreq><priority>1.0</priority></url>\n</urlset>\n`,
      })
    },
  }
}

export default defineConfig({ plugins: [page()] })
