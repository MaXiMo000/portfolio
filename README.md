# portfolio

The portfolio of **Ritish Saini**, backend and AI engineer. Live at
**[ritishsaini.tech](https://ritishsaini.tech)**.

**Worlds Within** is one endless zoom. Every project is a rendered world hidden inside an object in
the world before it; scrolling dives through that object into the next world, and the last world
leads back to the first.

| # | World | The way in |
|---|---|---|
| 1 | A lamp-lit study | the retro TV's screen |
| 2 | [Snazzlebop](https://snazzlebop.com): a game-show studio | the centre contestant's phone |
| 3 | [sonar-sleep](https://sonar-sleep.onrender.com): a bedroom at night | the glass of water |
| 4 | [petri](https://petri-kz0k.onrender.com): a sunlit rock pool | a rising bubble |
| 5 | [LabLedger](https://labledger-web.onrender.com): a lab after hours | the glowing flask |
| 6 | [arcanum](https://github.com/MaXiMo000/arcanum): an archive vault | the keyhole |
| 7 | [firedrill](https://maximo000.github.io/firedrill/): a backup restore hall | the restore chamber's porthole |
| 8 | [AniNest](https://aninest-frontend.onrender.com): a night market | the middle lantern |
| 9 | The proof tools: a workshop | the magnifier's lens |
| 10 | Home: a cottage behind a picket fence; experience and contact | the lit window |

Each world has a day and a night version; the button in the corner switches between them.

## How it works

Each world is built and lit in Blender and rendered with Cycles from one camera into a few depth
layers (plates) with transparency, for day and for night, plus a small depth map per layer and
sharper crops around the portal. `src/scenes/<world>.json` describes them; the images live in
`public/worlds/<world>/`. Every plate ships as WebP and as a smaller AVIF, encoded from the WebP at
the lowest quality that stays visually the same; browsers that decode AVIF get it, the rest get
WebP. Depth maps are 8-bit grayscale PNG.

The screens in the worlds play short loops of the real apps (gameplay filmed from Snazzlebop's TV,
LabLedger's results, playhead's timeline on the workshop projector). Each loop is relit in
Blender: three renders of the screen's crop on the plate's own pixel grid (the picture black, white
and a uv ramp) give how the room lights the glass, how much each pixel gains from the picture and
which point of the picture it sees, so every frame of footage lands on the screen as Cycles would
render it, and the plate around it is untouched.

In the browser a small WebGL2 engine (no libraries) draws each plate as a mesh shaped by its depth
map, so moving the camera gives real parallax. A world's portal is a hole in its plate; the next
world is drawn through it under the stencil buffer, recursively, scaled so that when the opening
fills the screen the next world's first frame is already there, pixel for pixel. Scroll scrubs a
dive that is constant in scale (log space), with focus blur by depth, and the start view of every
world is framed so its portal sits clear of the text panel on every screen.

Each world is alive: motes (dust, embers, bubbles, fireflies) float in its own 3D space, so they
move with parallax, rush past on a dive and show through portals, and the camera breathes and
follows the pointer. Screen loops play over their plates, in the plate's own uv and depth, so
they move with the world and show through portals exactly as at their own world. The frame goes to the screen through a lens pass: bloom around lights, a zoom
blur and slight colour fringing that grow with the dive's speed, a vignette and film grain. Panels
are scrubbed by the scroll too: titles rise in letter by letter as a world arrives and fly past as
the dive begins, and mid-dive the next world's name flies at you.

Every project has a case study (its screens, the problem, how it works, its numbers and stack),
opened from its panel over its world, with every figure and screen taken from the project's own
repository. The screens load only once a case study opens. Hovering a portal
draws the camera a little way in, and a click goes through it; passing through at speed floods the
frame with light. The index in the
corner lists every world; going to a far one warps there: the lens shuts with a rush and opens on
the world once it is painted, so the worlds in between never flash past. Every world has its own
address (`/petri/`), kept up to date as you dive, to share or bookmark; each is a real page with that
world's title, description and preview image, so a shared link shows the world it names. A contact
card (email, LinkedIn, GitHub, CV) opens from the corner in every world, with or without JavaScript. Day and night spread from the
toggle as a widening circle. An optional soundscape, generated in the browser with no audio files,
gives each world a chord that crossfades into the next on a dive, with wind that rises with the
dive's speed; passing through a portal rings the arriving world's chord, and a theme switch chimes.

Only the world on screen and its neighbours hold textures, at full or reduced sharpness; images are
decoded while their textures are painted, then let go. Decoding and drawing happen in a worker, so
painting never holds up a frame: the page only uploads each finished texture. The first world's
plates are fetched as soon as the code starts, alongside the depth maps. A theme switch waits only
for the world on screen to paint in the new theme, crossfades, then frees the old one; the
neighbours follow behind, their portals shut until they are ready. A world's loops play only while it is drawn near the camera,
pause when out of sight and let go of their video with its textures.

On a slow connection or with data saving on, the worlds load without their sharper crops and
loops, and only the next world is kept ready. On a screen that cannot keep up, the canvas first drops to one pixel per CSS pixel; if frames are
still slow, the lens turns lighter (no bloom, a zoom blur with half the samples, half the motes).
After 30 seconds without input the motes, grain and breathing camera glide to a hold and the frame
loop stops, saving battery; any input brings them back. With reduced motion the worlds hold still,
the view steps from world to world, and the theme crossfades.

## Project layout

```
web/
  index.html          the page; the build writes every panel into it
  vite.config.ts      the build: panel markup, site origin, robots.txt, sitemap.xml
  check-build.mjs     verifies the built site (npm run check)
  src/
    main.ts           wires canvas, scroll, panels, cursor, theme, warps and world links; runs the frame loop
    worlds.ts         the chain of worlds, their motes and each panel's words
    markup.ts         panels, case studies, gauge, index, contact card and each world's own page as HTML
    panels.ts         scrubbed panel reveals, the gauge, the zoom readout, and where each portal should sit
    camera.ts         geometry of the endless zoom: portals, dives, handoffs, lens shifts
    engine.ts         the WebGL2 compositor
    motes.ts          each world's floating specks, drawn in its own space
    post.ts           the lens: bloom, zoom blur, fringing, vignette, grain, the opening iris
    cursor.ts         the trailing cursor ring and links that lean towards the pointer
    menu.ts           the index of every world
    story.ts          the case-study dialog
    sound.ts          the optional generated soundscape
    plates.ts         loads a world's plate images and depth maps
    residency.ts      keeps nearby worlds painted and lets go of the rest
    compose.ts        decodes plate images and composes them into texture pixels
    paint.worker.ts   runs compose.ts off the page's thread
    textures.ts       sizes plate textures and uploads them to the GPU
    input.ts          wheel, touch and keyboard scroll: a damped spring that lands on a world once the hand rests
    styles.css, fonts.css
    scenes/           one manifest per world
  public/
    worlds/           the rendered plates and screen loops, by world
    case/             each case study's screens (WebP, or animated SVG terminal demos), by world
    og/               each world's link preview (1200x630), rendered from the world at rest
    fonts/            self-hosted woff2
  tests/              geometry, scroll and living-layer tests (node --test)
```

## Running it

```bash
npm install --prefix web
npm run dev --prefix web
```

| Script | Does |
|---|---|
| `npm run build` | typecheck and bundle into `dist/` |
| `npm run check` | verify the build: every world's panel and plates, links, headers |
| `npm test` | geometry tests (handoffs, dives, texture coverage) and the living layer (motes, screen loops, zoom readout, chords) |
| `npm run lint` | oxlint |
| `npm run fonts` | re-download the self-hosted fonts and regenerate `src/fonts.css` |

Handoffs must match to the pixel. To measure one, open the dev server with `?debug`, scroll until
the worlds either side of handoff `k` (world `k`'s start) are painted, and compare
`worlds.engine.snapshot(k - 1e-7)` with `worlds.engine.snapshot(k)`: no channel may differ by more
than 2/255.

## Configuration

Set these in the build environment; `.env.example` lists them.

| Variable | Effect |
|---|---|
| `SITE_URL` | the public origin used for canonical, og:url, og:image, robots.txt and sitemap.xml (default `https://ritishsaini.tech`) |
| `UMAMI_WEBSITE_ID` | optional visit counts; the script and beacon are proxied through `/u/`, so the page stays same-origin |

## Accessibility and fallbacks

- Every word is real HTML, written into the page at build time; the canvas is `aria-hidden`.
- Without JavaScript or WebGL2 the panels become a plain, scrollable page, case studies included.
- `prefers-reduced-motion`: no zoom, no drifting motes, screen loops, grain or custom cursor; worlds change with a short crossfade.
- Where a browser refuses to play the loops (a phone saving power, say), the screens show their rendered stills.
- Wheel, touch, arrow keys, Page Up/Down, the gauge and the index all move between worlds; the index is a modal dialog (focus stays inside, Escape closes it).
- Sound is off until the visitor turns it on.

## Deploying

Netlify (`netlify.toml`, base directory `web`). `public/_headers` sets a same-origin Content
Security Policy, HSTS and `frame-ancestors 'none'`; nothing on the page talks to a third party.
CI builds the site, runs `npm run check`, and publishes a Lighthouse report.

## Domain

`ritishsaini.tech` (`A @ 75.2.60.5`, `CNAME www -> ritishsaini.netlify.app`). `www` and the
`netlify.app` address both redirect to it.
