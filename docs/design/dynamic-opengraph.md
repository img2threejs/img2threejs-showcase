# Dynamic OpenGraph per showcase demo

Status: design, not implemented. Base `8f79d4fe6bfe1af02e44bff94e25b62f629b6111` (`origin/main`, 2026-12-14).

Evidence labels used below: **[observed]** = read from the repo or measured in this session,
**[probe]** = result of a throwaway prototype run outside the repo (`/tmp`), **[unverified]** =
platform behaviour stated from memory that the test plan must confirm.

## 1. Goal, non-goals, files in scope

### Goal

A link to one demo, pasted into Slack, Facebook, X, Discord, Zalo or iMessage, shows that demo's
title, description and image. The home page keeps the current default card.

### Non-goals

- Changing what a link that is **already shared** in the hash form shows. `https://img2threejs.io/#/demo/<id>`
  reaches the server as `GET /`; no change on our side can give it a per-demo card (see 2.1).
  Such links keep opening the right demo for people.
- Per-exhibit cards for the workbench route `#/x/<id>` and the drawer routes. They are the home
  surface and keep the default card (open question Q3).
- OG tags for the standalone experiences (`iphone-duo.html`, `greenvale.html`,
  `skybound-adventure.html`, `/phoenix/`, `/living-room/`, `/modern-bedroom/`,
  `/warm-modern-house/`). They already have crawlable path URLs and currently carry no
  `og:`/`twitter:` tags at all **[observed]**; that is a separate, smaller task (Q4).
- Moving off GitHub Pages, adding a server, an edge function, a paid API or a third-party
  prerender service.
- Rendering images during the CI build.

### Files in scope for the implementation

| File | Change |
|---|---|
| `src/share.ts` (new) | Pure helpers, no `import.meta.env`: `demoPath(id)`, `resolveRoute`, `canonicalAddress`, `shareDescription`. |
| `src/share-catalog.ts` (new) | The one union of the three catalogs as `ShareEntry[]`. |
| `src/router.ts`, `src/main.ts` | Demo route addressable by path; address normalisation; `popstate`. |
| `src/analytics.ts` | `reportableLocation()` keeps reporting `/demo/<id>` (no new GA rows). |
| `index.html` | Replace markers around the per-page head block and the fallback body; intro bootstrap reads the path. |
| `scripts/share-pages.mjs` (new) | Generator: `dist/demo/<id>/index.html`, sitemap entries. |
| `scripts/check-share-pages.mjs` (new) | Build-failing check over `dist/`. |
| `scripts/share-pages.test.mjs`, `tests/share/route.test.ts`, `tests/share/e2e.mjs` (new) | Unit and e2e tests. |
| `scripts/make-og-demo.mjs`, `scripts/og-demo.template.html` (new) | Offline 1200×630 card generator. |
| `public/og/<id>.jpg` (new) | Committed cards. |
| `scripts/demos-json.mjs` | Adds `shareUrl`; `url` unchanged. |
| `scripts/check-showcase-safety.mjs` | Adds a PR-side rule for `public/og/`. |
| `src/pages/demo.ts`, `src/pages/workbench.ts` | Copy-link control. |
| `package.json` | New scripts, `postbuild` order. |
| `README.md`, `CONTRIBUTING.md`, `docs/ANALYTICS.md`, `public/llms.txt` | Links and contributor docs. |

Not touched: `.github/workflows/deploy.yml`, `public/CNAME`, DNS, Cloudflare settings,
`vite.config.ts`.

## 2. Current state

### 2.1 Why every demo link shows the default card

- All OG/Twitter tags live in one static document, `index.html`:
  `<title>` line 6, `meta[name=description]` lines 7-10, `link[rel=canonical]` line 61,
  `og:*` lines 74-92 (`og:image` = `https://img2threejs.io/og-cover.png`, declared 2400×1260 on
  lines 86-87), `twitter:*` lines 99-108, JSON-LD lines 110-148.
- The comment at `index.html:65-73` already states the cause: the router is hash-based, a crawler
  never receives the fragment, and "per-exhibit previews would need prerendered per-route HTML,
  which the Actions build does not produce today".
- The router reads only `location.hash`: `parseRoute` (`src/router.ts:28-45`), `currentRoute`
  (`:47-49`), `onRouteChange` listens to `hashchange` only (`:51-55`). `src/main.ts:237-243` wires
  `render(route)` (`:178`) to it.
- Confirmed against production **[observed]**:

  ```text
  $ curl -s -A "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)" \
      "https://img2threejs.io/#/demo/eos-m6-lens-studio" | grep -o '<meta property="og:\(title\|url\|image\)" content="[^"]*"'
  <meta property="og:url" content="https://img2threejs.io/"
  <meta property="og:title" content="img2threejs — Live Three.js Model Showcases"
  <meta property="og:image" content="https://img2threejs.io/og-cover.png"
  ```

  The local server log for the same request shape shows `"GET / HTTP/1.1"` **[probe]**: the
  fragment is never part of the request.

### 2.2 Build

- Vite 5.4.21, TypeScript 5.9.3, tsx 4.23.15, Node v20.18.1, npm 10.8.2 **[observed]**.
- `vite.config.ts:9` sets `base: '/'`. Four HTML entries (`:27-32`): `index.html`,
  `iphone-duo.html`, `greenvale.html`, `skybound-adventure.html`.
- `package.json` scripts: `prebuild` (line 8) runs the three integrity checks and four workspace
  builds; `build` (line 10) is `tsc --noEmit` + `vite build`; `postbuild` (line 11) is
  `check:tropical-island -- --dist`, `test:source`, `scripts/check-pages-size.mjs`,
  `build:demos-json`.
- The built `dist/index.html` is 11,214 bytes; every asset reference in it is root-absolute
  (`/assets/index-*.js`, `/assets/index-*.css`, `/favicon.svg`) and Vite keeps the three HTML
  comments **[observed]**. That is what makes the same shell bootable from `/demo/<id>/`.
- `scripts/check-pages-size.mjs:6` fails the build above 1,000,000,000 bytes. The baseline build
  is **993,685,244 bytes in 801 files**: 6,314,756 bytes of headroom **[observed]**. This is the
  tightest constraint on the image plan (section 4, risk R1).

### 2.3 Hosting and deploy

- `.github/workflows/deploy.yml`: on push to `main` (line 5) or manual dispatch; `npm ci` (28),
  `npm run build` (29), `npm run publish:source` (31), `actions/upload-pages-artifact@v3` with
  `path: dist` (34-36), `actions/deploy-pages@v4` (46). GitHub Pages, static files only.
- `public/CNAME` contains `img2threejs.io`; `src/site-data.ts:26` has
  `SITE_URL = 'https://img2threejs.io/'` and `:14-22` records that the `github.io` path and the
  `pages.dev` deploy are retired.
- Production is **GitHub Pages behind a Cloudflare proxy** **[observed]**: response headers carry
  `server: cloudflare` together with `x-github-request-id`, `x-fastly-request-id` and
  `via: 1.1 varnish`; `dig NS img2threejs.io` returns `jo.ns.cloudflare.com` /
  `coen.ns.cloudflare.com`; A records are `104.21.77.95`, `172.67.206.117`.
  HTML is served with `cache-control: max-age=600`.
- Host behaviour that the design depends on **[observed]**:
  `GET https://img2threejs.io/living-room` → `301` to `/living-room/` (directory index with a
  trailing-slash redirect); `GET https://img2threejs.io/demo/eos-m6-lens-studio/` → `404` today.
- No server-side redirects, rewrites, headers or functions are configured in the repo (no
  `_redirects`, `_headers`, `404.html`, `wrangler.*`) **[observed]**.
- PR gate: `.github/workflows/pr-safety-check.yml` calls a reusable `node-quality.yml` with
  `post-build-check: showcase-safety`. `.github/CODEOWNERS` leaves `/src/demos/`,
  `/public/references/` and `/src/demos/registry.ts` ownerless; everything else, including
  `package.json`, `src/main.ts`, `src/router.ts` and `.github/`, needs `@hoainho`.

### 2.4 Demo registry and existing metadata

`#/demo/<id>` is served by three catalogs, chosen in `src/main.ts:24-28`:

| Catalog | File | Entries | Share-relevant fields |
|---|---|---|---|
| Three.js demos | `src/demos/registry.ts` (`authored` line 124, `demos` line 1761, `getDemo` line 1768) | 30 | `id`, `title`, `blurb`, `referenceImage`, `status`, `updatedAt` (`DemoMetadata`, lines 4-97) |
| PixiJS demos | `src/pixi/registry.ts:19-47` | 1 (`coffee-house`) | same, plus `referenceAlt` |
| Lens Studio | `src/eos-m6-lens-studio/exhibit.ts:5-23` | 1 | same, plus `imageAlt` |

32 routes in total. The gallery builds a fourth, wider union for its archive cards in
`src/pages/workbench.ts:173-339`, which also holds the seven standalone experiences (out of
scope) and a localhost-only private entry (`robin-nami-sunny`, guarded by `import.meta.env.DEV`;
it is never built into production and must never get a share page or an image).

Measured over the 32 entries **[probe]**:

| Field | Finding |
|---|---|
| `title` | 12-54 characters. Usable as `og:title` as is. |
| `blurb` | 138-2,014 characters; **29 of 32 exceed 200**. Not usable as `og:description` without shortening. |
| `status` | 22 `final`, 9 `placeholder`, 1 `working`. No entry contains `TODO`. |
| image alt | Only the Pixi and Lens Studio entries have one, and it describes the reference, not the render. |

No demo has a poster or thumbnail other than `referenceImage`. Those files are all under
`public/` and therefore already public on the site. They are not usable directly as OG images
**[observed, `sips`]**:

| Property | Finding |
|---|---|
| Aspect | From 620×1332 (portrait) to 2560×1440; only `glock-ghost-protocol` (1200×675) and `tropical-island` (995×630) are near 1.91:1. Squares: `monster`, `boxing-man`, `warrior`, `raz`, `electric-mouse-mascot`, `monster-tree`. |
| Smallest | `crown-chest.png` 256×256, `sora.png` 512×768. |
| Largest files | `doraemon-house.png` 3,109,447 B, `gerber-knife.png` 2,876,250 B, `warhauler.png` 2,719,266 B, `snowy-village/overview.png` 2,251,730 B. |
| Format | 8 of 32 are `.webp`. |
| Default card | `public/og-cover.png` 2400×1260, 862,812 B, generated by `scripts/make-og-cover.mjs`. |

Other consumers of the demo list: `scripts/demos-json.mjs` publishes `/demos.json` with
`url: ${SITE}/#/demo/${id}` (line 50) for the 30 Three.js entries only; it parses
`registry.ts` by syntax because the module reads `import.meta.env` (lines 11-14), and its
`literalText` (lines 21-30) accepts string literals only. `public/sitemap.xml` lists `/` and
`/donate.html`. `README.md:226-271` links demos in the hash form.

## 3. Alternatives

Every option has to solve the same two facts: the crawler needs a URL **without** a fragment that
returns `200` with the tags in the HTML, and people share whatever is in the address bar.

### A. Build-time static page per demo, and the SPA boots in place on that path (recommended)

`postbuild` writes `dist/demo/<id>/index.html` for each of the 32 entries. Each file is the built
SPA shell (`dist/index.html`, same hashed assets) with its head block and fallback body replaced
by that demo's. The router learns one path shape, `/demo/<id>/`, and resolves it to the existing
`demo` route. When someone opens an old `/#/demo/<id>` link, the app renders the demo as today and
then rewrites the address with `history.replaceState` to `/demo/<id>/`, without a reload. All
other routes stay hash routes.

### A′. Static share page that only redirects into the SPA, plus a copy-link button

`dist/demo/<id>/index.html` is a small document with the tags and
`location.replace('/#/demo/<id>')`. No router change.

### B. Path routing for the whole site with per-route prerender

Replace the hash router with the History API for every route (`/x/<id>`, `/faq`, …) and prerender
each one. GitHub Pages has no rewrite rule, so every route needs its own file; the `404.html`
fallback trick returns status `404`, which crawlers reject.

### C. Edge function on the host

A Cloudflare Worker on the existing zone (the proxy is already in front, 2.3) rewrites the HTML
per path with `HTMLRewriter`. It still cannot see the fragment, so it needs the same path URLs
as A.

### D. Set the tags from JavaScript on the hash route

Listed because it is the obvious first attempt. It cannot work: none of the listed crawlers run
JavaScript for link previews, and none receive the fragment.

### Comparison

| | A. Static page + in-place boot | A′. Redirect stub | B. Full path routing | C. Edge function | D. JS meta |
|---|---|---|---|---|---|
| Works on GitHub Pages as deployed | Yes, plain files | Yes | Yes, but every route needs a file | Needs Cloudflare Worker config and deploy credentials | Yes (and does nothing) |
| Stays fully static | Yes | Yes | Yes | **No** | Yes |
| Crawlers get per-demo tags at a `200` URL | Yes | Yes | Yes | Yes | No |
| Address bar shows the crawlable URL | **Yes** | **No**, the redirect lands on the hash URL | Yes | Only with A's router change | No |
| Old `/#/demo/<id>` links open the demo | Yes, unchanged code path | Yes | Needs a hash-to-path shim | Yes | Yes |
| Old links' previews | Default card (unfixable) | same | same | same | same |
| In-app `href="#/…"` links | Unchanged | Unchanged | All rewritten | Unchanged | Unchanged |
| Effort | ~2 days | ~1 day | 4-6 days | 1-2 days plus ongoing ops | hours |
| Main risk | Router and address handling regressions (R3-R5) | People keep sharing the hash URL, so the owner's complaint persists | Large blast radius over `workbench.ts` hash ownership, analytics, review harness | Owner-gated infrastructure, a second deploy pipeline, failure mode outside the repo | Does not meet the goal |

Crawler support for A (identical for A′, B, C because all serve tags in static HTML at a path URL):

| Client | User agent | Runs JS | Notes |
|---|---|---|---|
| Facebook / Messenger | `facebookexternalhit/1.1` | No | Follows `301`. Treats `og:url` as the canonical object URL, so it must equal the share URL. Caches a scrape; re-scrape with the Sharing Debugger **[unverified: cache duration]**. |
| X | `Twitterbot/1.0` | No | `twitter:card=summary_large_image`; falls back to `og:title`/`og:description`/`og:image`. Respects `robots.txt` (`public/robots.txt` allows all). |
| Slack | `Slackbot-LinkExpanding 1.0` | No | Reads OG and Twitter tags. Reported to read only the start of the document **[unverified]**; `og:title` starts within the first 3.6 KB of every prototype page **[probe]**. |
| Discord | `Discordbot/2.0` | No | OG and Twitter tags; uses `theme-color` (already `#0b0d0f`, `index.html:14`) for the embed accent **[unverified]**. |
| Zalo | not documented here **[unverified]** | No **[unverified]** | Reads `og:title`, `og:description`, `og:image`. Check with `https://developers.zalo.me/tools/debug-sharing`. |
| iMessage | Built on the sender's device; sends a `facebookexternalhit`/`Twitterbot`-style agent **[unverified]** | No **[unverified]** | Reads `og:title` and `og:image`. |

Requests from all three agents tested against a prototype page returned the per-demo tags
**[probe]**, see section 8.4.

### Recommendation

**Option A.** It is the only option that is fully static, needs no hosting change, and puts the
crawlable URL in the address bar, which is where shared links come from. A′ is cheaper but leaves
the address bar on the hash URL, so the reported behaviour would continue for everyone who does
not use a copy button. C is technically available because Cloudflare already fronts the site, but
it moves page content into infrastructure the repo does not control and still needs A's URLs.

### Design of A

**URL shape.** `https://img2threejs.io/demo/<id>/`, trailing slash, as the canonical and share
URL. GitHub Pages redirects the slashless form with a `301` (2.3). A directory with `index.html`
rather than `demo/<id>.html` because it behaves the same on GitHub Pages, `python -m http.server`
and any other static host.

**Address states.**

| State | Location | Route |
|---|---|---|
| S1 | `/` with any hash | `parseRoute(hash)`, as today |
| S2 | `/demo/<id>/`, no hash | `{ name: 'demo', id }` |
| S3 | `/demo/<id>/#/…` (an in-app `href="#/…"` clicked on a demo page) | `parseRoute(hash)`; a non-empty hash always wins |

**Normalisation**, applied in `handleRoute` before `render`:

- Demo route → `replaceState` to `${BASE}demo/<id>/${search}`.
- Any other route while the path is not `BASE` → `replaceState` to `${BASE}${search}${hash}`.
- **Never** when `isCaptureRun()` is true or the hash carries a `?query`
  (`src/capture-run.ts:12-17`, `src/pages/demo.ts:375`). The review harness loads
  `#/demo/<id>?capture=1` and reads flags from the hash; those URLs stay byte-identical.
- `location.search` is always preserved. `?quality=` (`src/pages/demo.ts:742-746`) and `?sdf=0`
  (`src/demos/girl-character-3/createGirlCharacter3Model.ts:507`) are read from the real query
  string and keep working at `/demo/<id>/?quality=…`.

No reload happens in any of these transitions: `/` and `/demo/<id>/` load the same bundle.
In-app links keep their `href="#/…"` form (`src/pages/workbench.ts:323,333,506,932`,
`src/pages/demo.ts:109`), so nothing that selects on them changes
(`tests/eos-m6-lens-studio/browser.cjs:4-9` locates `[href="#/demo/eos-m6-lens-studio"]`).

**Unknown id.** `/#/demo/nope` is rewritten to `/demo/nope/`, then `renderDemo` calls
`navigate('#/')` (`src/pages/demo.ts:56-60`), which is state S3 and normalises to `/#/`. A typed
`/demo/nope/` is a GitHub Pages 404, since no file exists (Q5).

**Other required edits.**

- `onRouteChange` also listens to `popstate`: Back/Forward between two S2 entries changes no
  fragment and fires no `hashchange`. Handlers are de-duplicated on the resolved route.
- `index.html:24-26`: the parser-time intro bootstrap decides "home" from the hash alone, so a
  first-time visitor on `/demo/<id>/` would get the home intro overlay until `main.ts` dismisses
  it. It must also treat a `/demo/` path as a non-home route.
- `reportableLocation()` (`src/analytics.ts:290-295`) builds the GA location from
  `pathname + hash route`. On S2 that would become `…/demo/<id>/` while history holds
  `…/demo/<id>`. It must be derived from the resolved route so the reported value is unchanged.
- `replaceHashSilently` (`src/router.ts:67-71`) uses `location.pathname`; switch to `BASE` so the
  workbench cannot write a hash onto a demo path.

**Generator** (`scripts/share-pages.mjs`, plain Node, no new dependency).

- Catalog: loads `src/share-catalog.ts` through Vite's own module loader
  (`createServer({ server: { middlewareMode: true }, appType: 'custom' })` then
  `ssrLoadModule`). This evaluates the real modules with `import.meta.env` defined, so the
  generator sees exactly the objects the gallery renders. Verified: all three catalogs load in
  256 ms and yield 32 entries **[probe]**. The syntax parser in `demos-json.mjs` was rejected for
  this: the Lens Studio and Pixi entries are not plain string literals.
- Shell: reads `dist/index.html` and replaces `<title>`, `meta[name=description]` and two regions
  delimited by comments added to `index.html` (`share:head` around lines 61-108, `share:fallback`
  around the `<main class="seo-fallback-main">` block, lines 193-208). The generator fails if any
  anchor does not occur exactly once, the same rule `scripts/new-showcase.mjs:85-97` applies to
  the registry.
- Per page it writes: `<title>{title} — img2threejs</title>`, description, self `canonical` and
  `hreflang`, `og:type`, `og:site_name`, `og:url`, `og:title` (the demo title alone; the brand is
  in `og:site_name`), `og:description`, the image block (section 4), `og:locale`,
  `twitter:card`, `twitter:site`, `twitter:creator`. All attribute values are HTML-escaped. The
  fallback body gets the demo's `h1`, description and a link home, for no-JS readers and search.
- Description: `shareDescription(blurb)` returns the blurb if it is ≤ 200 characters, otherwise
  cuts at the last sentence end at or before 200 when that leaves ≥ 80, otherwise at the last
  word boundary with `…`. Result over the current catalog: 85-199 characters **[probe]**. An
  optional `shareDescription?: string` on the entry overrides it.
- Also appends one `<url>` per demo (`lastmod` = `updatedAt`) to `dist/sitemap.xml`.
- Output measured on the prototype: 32 pages, 244,107 bytes without the JSON-LD block; about
  370 KB with the full shell **[probe/estimate]**.

## 4. Image plan

**Size and format.** Exactly 1200×630, JPEG, sRGB, one file per demo at `public/og/<id>.jpg`,
published as `https://img2threejs.io/og/<id>.jpg`. The path is derived from the id; there is no
registry field to keep in sync. JPEG rather than WebP or PNG because every listed client accepts
it and it is the smallest at this size.

**Where the pixels come from.** A committed file, produced offline by
`scripts/make-og-demo.mjs` from a headless capture of the live demo composed into a card
template, the same two-pass recipe `scripts/make-og-cover.mjs` uses for the default card
(lines 51-98). Not generated in the CI build, for three reasons that are already repo policy or
measured:

1. `scripts/make-og-cover.mjs:9-13` keeps the browser toolchain out of `devDependencies` on
   purpose, so the Pages deploy's `npm ci` does not download a browser on every push.
2. The Actions runner has no GPU; several demos stream tens of megabytes of geometry
   (`girl-character-3`: 24.5 MB mesh plus 4.1 MB texture, `registry.ts:1646`). Capture in CI
   would make deploys slow and non-deterministic.
3. A committed image is reviewable in the PR, which is where the privacy rule is enforced.

`make-og-demo.mjs <id>|--all [--url <local preview origin>] [--from-reference]`:

- Default: viewport 1200×630 at device scale 1, opens `/demo/<id>/`, waits for the demo's ready
  signal, hides UI chrome with `visibility: hidden` (not `display: none`, see
  `make-og-cover.mjs:34-37`), screenshots, composes `scripts/og-demo.template.html` (render
  full-bleed, title, wordmark) and writes JPEG, stepping quality down from 84 until the file is
  within the byte cap; fails below quality 60.
- `--from-reference`: letterboxes the entry's `referenceImage` into the same template, for the
  Pixi study and for machines without WebGL.
- It accepts only `localhost`/`127.0.0.1` origins and only reads `referenceImage` paths that
  resolve inside `public/`.

**Privacy rule.** The only permitted sources are (a) a render of the demo's own public route and
(b) a file that is already under `public/`. The script cannot read anything else. `public/og/` is
not added to the ownerless contribution surface in `.github/CODEOWNERS`, so every OG image is
reviewed by the owner before it is published. The localhost-only `robin-nami-sunny` entry is not
in any of the three catalogs and gets neither a page nor an image.

**Byte limits.** Platform limits are far above what we can afford (X 5 MB, Facebook 8 MB
**[unverified]**); the binding limit is our own Pages budget (2.2):

| Item | Budget |
|---|---|
| Headroom at base | 6,314,756 B |
| 32 pages | ≈ 370,000 B |
| 32 images at the cap | 32 × 120,000 = 3,840,000 B |
| Remaining | ≈ 2,100,000 B |

Per-image cap: **120,000 bytes**, enforced by the check. The size check moves to the end of
`postbuild` so it counts the share output.

**Tags when the image exists.**

```html
<meta property="og:image" content="https://img2threejs.io/og/<id>.jpg" />
<meta property="og:image:secure_url" content="https://img2threejs.io/og/<id>.jpg" />
<meta property="og:image:type" content="image/jpeg" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:image:alt" content="Live render of <title> in the img2threejs showcase." />
<meta name="twitter:card" content="summary_large_image" />
```

URLs are absolute and built from `SITE_URL`, never from `BASE` or the build host
(`index.html:66-68` explains why relative paths yield no preview). `twitter:title`,
`twitter:description` and `twitter:image` are omitted on demo pages so X falls back to the `og:`
values and there is one copy of each string.

**Fallback.** When `public/og/<id>.jpg` does not exist, the page keeps the demo's title and
description and uses the default image block unchanged (`og-cover.png`, 2400×1260, its existing
alt). The build prints the list of demos on the fallback; it does not fail (Q1). An image that
exists but is the wrong size, type or over the cap fails the build.

## 5. Share links in the UI, canonical URL

- **Canonical per demo**: `https://img2threejs.io/demo/<id>/`, used for `link[rel=canonical]`,
  `og:url`, the sitemap and `demos.json`'s new `shareUrl`. One helper, `demoPath(id)` in
  `src/share.ts`, produces the path for the router, the generator and the UI.
- **Address bar** (primary). On every demo page, however it was reached, the address is the
  canonical URL after normalisation (section 3). This needs no UI and covers all three demo
  shells (`pages/demo.ts`, `pages/pixi-demo.ts`, Lens Studio).
- **Copy link** (secondary). A "Copy link" control in the viewer header (`src/pages/demo.ts`)
  and next to "Explore the Live Model" in the workbench caption (`src/pages/workbench.ts:506`),
  where the address bar shows `#/x/<id>`. It copies
  `new URL(demoPath(id), location.origin).href`. The clipboard code with its `execCommand`
  fallback already exists, starting at `src/pages/workbench.ts:1358`; it is extracted into one helper
  rather than copied.
- **Outbound lists**: `README.md:226-271` and `demos.json` (`shareUrl`) move to the path form.
  `demos.json`'s `url` keeps the hash form; `scripts/demos-json.test.mjs:23` pins it and
  consumers may depend on it (Q2).
- **Known gap**: "Copy link address" on an archive card still yields the hash URL, because the
  cards keep `href="#/demo/<id>"`. It opens the demo and the address then normalises, but pasted
  directly into a chat it shows the default card (R6).

## 6. Contribution impact

**Single source of truth.** The registry entry a contributor already writes. `title` and `blurb`
drive the page; the id drives the URL and the image path. `src/share-catalog.ts` is a union of
the three catalog exports, not a list of demos. Nothing is added to `npm run new-demo`'s output
and no second list exists.

**What a new demo must add**: nothing beyond today's steps. Optional: `public/og/<id>.jpg` via
`npm run og:demo -- <id>` (owner-reviewed), and `shareDescription` when the shortened blurb reads
badly. Without an image the demo ships on the default image.

**Check that fails the build** (`scripts/check-share-pages.mjs`, in `postbuild`, so it runs in
`deploy.yml` and in `pr-safety-check`):

| Rule | Fails when |
|---|---|
| M1 | An id is not kebab-case or is duplicated across the three catalogs. |
| M2 | `title` is empty, or the description is shorter than 50 or longer than 200 characters. |
| M3 | `title` or `blurb` contains `TODO` while `status` is not `placeholder`. A scaffolded `placeholder` entry still builds (`CONTRIBUTING.md:78-79` promises that) and uses the site description. |
| M4 | A catalog entry has no `dist/demo/<id>/index.html`, or a page exists with no entry. |
| M5 | A page lacks any of: `title`, `description`, `canonical`, `og:url`, `og:title`, `og:description`, `og:image`, `og:image:width`, `og:image:height`, `og:image:alt`, `twitter:card`; or has one twice. |
| M6 | `canonical`, `og:url` and `https://img2threejs.io/demo/<id>/` are not all equal, or any URL in `og:image`, `og:url` or `canonical` is not absolute `https://img2threejs.io/…`. |
| M7 | `og:image` does not resolve to a file in `dist/`, or its declared width/height differ from the pixels read from the file header. |
| M8 | `public/og/<id>.jpg` is not 1200×630 JPEG, exceeds 120,000 bytes, or matches no catalog id. |
| M9 | `twitter:card` ≠ `summary_large_image`, or `og:title` is later than byte 16,384 of the page. |
| M10 | `dist/index.html` no longer carries the default card (`og:url` = `https://img2threejs.io/`, `og:image` = `…/og-cover.png`). |

The PR-side scanner `scripts/check-showcase-safety.mjs` (changed-file routing at lines 163-166)
gets one new branch: a changed file under `public/og/` must be `.jpg` and within the cap.
`CONTRIBUTING.md` gains a short "Share card" paragraph and the `/demo/<id>/` URL.

## 7. Risks

| # | Risk | Mitigation |
|---|---|---|
| R1 | **Pages size.** The site is at 99.37% of the 1 GB check before this work. The share output fits (≈ 4.2 MB of 6.3 MB), but the next heavy demo fails the build with or without this feature. | 120 KB cap; size check runs last. Owner decision on freeing space (Q6). The limit in `check-pages-size.mjs` is not changed. |
| R2 | Old hash links keep the default preview forever. | Stated as a non-goal; address bar and outbound lists move to the path form. |
| R3 | Router regression: Back/Forward, workbench hash ownership (`workbench.ts:2204-2216`), route transitions. | Hash wins over path; `popstate` listener; unit tests for every state; e2e for Back/Forward. |
| R4 | Review and QA harnesses that load `#/demo/<id>?capture=1` (`scripts/qa-export-matrix.mjs:427`, `tests/eos-m6-lens-studio/*.cjs`). | No normalisation on capture runs or when the hash has a query; e2e asserts the URL is untouched. |
| R5 | A document-relative URL somewhere in a demo resolves against `/demo/<id>/` instead of `/`. The shell's asset references are root-absolute and no `fetch` in `src/` takes a document-relative string literal **[observed]**; URLs held in variables and the 32 demo folders were not traced. | e2e loads every demo at its path URL and fails on any `4xx` response. |
| R6 | "Copy link address" on a card yields the hash URL. | Copy-link control; later, real `href="/demo/<id>/"` with click interception (changes a selector the Lens Studio test pins). |
| R7 | GA rows split between `/demo/<id>` and `/demo/<id>/`. | `reportableLocation()` derives from the route; unit test pins the old value. |
| R8 | Cloudflare bot protection challenges a less common crawler (Zalo). Not observed for the three agents tested. | Manual check after deploy (8.4). If it happens, the fix is a Cloudflare setting: owner-gated. |
| R9 | `vite preview` differs from Pages: `/demo/<id>` without the slash and unknown ids return the home shell with `200` instead of `301`/`404` **[observed]**. | Tests use the trailing slash; the redirect is checked on a plain static server and on production. |
| R10 | A future fourth demo renderer is added to `main.ts` but not to `share-catalog.ts`. | e2e compares the archive's `a[href^="#/demo/"]` ids with the generated pages. |
| R11 | Clients cache previews; a corrected card does not appear at once. | Re-scrape with each platform's debugger after deploy. |

**Deploy and hosting config: no change.** `deploy.yml`, `CNAME`, DNS and Cloudflare are not
touched; the generator runs inside the existing `npm run build`. Owner-gated items that the
implementation does touch, all through normal `CODEOWNERS` review: `package.json` (`postbuild`
order and new scripts), `index.html`, `src/main.ts`, `src/router.ts`. Option C, if chosen instead,
would change hosting config.

## 8. Acceptance criteria and test plan

### 8.1 Baseline on the clean base (run 2026-12-14, exit codes as observed)

| Command | Exit | Note |
|---|---|---|
| `npm ci` | 0 | 70 packages |
| `npm run build` | 0 | includes `prebuild` checks, four workspace builds, `tsc`, `vite build` (24.95 s), `test:source` 9/9, size 993,685,244 B, `demos.json: 30 demos` |
| `npm run check:donate && npm run check:iphone-duo && npm run check:tropical-island` | 0 / 0 / 0 | |
| `npm run test:demos-json` | 0 | 4/4 |
| `npm run test:skybound` | 0 | 53/53 |

### 8.2 Tests that exist today for this area

None. No test reads `<meta>` tags or `dist/*.html`. `scripts/demos-json.test.mjs` covers
`demos.json` only. The tests below are new.

### 8.3 Criteria

| # | Criterion | Test | Level | Command |
|---|---|---|---|---|
| AC1 | Every catalog demo has `dist/demo/<id>/index.html` with its own title, description, canonical and OG/Twitter tags (M4-M6, M9). | `check-share-pages.mjs` over the real build | integration | `npm run build` (runs it in `postbuild`); alone: `node scripts/check-share-pages.mjs dist` |
| AC2 | `og:image` is absolute, the file exists in `dist/`, pixels match the declared size; per-demo images are 1200×630 JPEG ≤ 120,000 B (M7, M8). | same script, reads JPEG/PNG headers | integration | `node scripts/check-share-pages.mjs dist` |
| AC3 | A demo without an image gets the default image with its own title and description. | fixture: entry with no `og/<id>.jpg` | unit | `npm run test:share` |
| AC4 | The home page keeps the default card (M10). | same script | integration | `node scripts/check-share-pages.mjs dist` |
| AC5 | Missing or bad metadata fails the build (M1-M3, M8), one failing fixture per rule; a scaffolded `placeholder` + `TODO` entry passes. | `scripts/share-pages.test.mjs` | unit | `npm run test:share` |
| AC6 | Description shortening: ≤ 200, sentence or word boundary, override honoured, attribute escaping of `"`, `&`, `<`. | `scripts/share-pages.test.mjs` | unit | `npm run test:share` |
| AC7 | Route resolution for S1/S2/S3 and normalisation targets, including capture flags and preserved `search`. | `tests/share/route.test.ts` on the pure functions | unit | `npm run test:share` |
| AC8 | GA location for a demo is unchanged (`https://img2threejs.io/demo/<id>`). | `tests/share/route.test.ts` | unit | `npm run test:share` |
| AC9 | Opening `/#/demo/<id>` renders the demo and the address becomes `/demo/<id>/`; opening `/demo/<id>/` directly renders it; no intro overlay on either. | `tests/share/e2e.mjs` | e2e | see 8.5 |
| AC10 | From `/demo/<id>/`, "Back to Showcase" lands on `/` with the workbench mounted; browser Back returns to the demo. | `tests/share/e2e.mjs` | e2e | see 8.5 |
| AC11 | `/#/demo/<id>?capture=1` keeps its URL byte-identical. | `tests/share/e2e.mjs` | e2e | see 8.5 |
| AC12 | Every demo boots from its path URL with no `4xx` response and no page error (R5); archive card ids equal generated pages (R10). | `tests/share/e2e.mjs --all` | e2e | see 8.5 |
| AC13 | Copy link writes `<origin>/demo/<id>/` from the viewer and from the workbench. | `tests/share/e2e.mjs` with clipboard permission | e2e | see 8.5 |
| AC14 | A crawler agent receives per-demo tags without JavaScript; the slashless URL redirects. | curl | manual | see 8.4 |
| AC15 | Cards look right: subject framed, title readable, no UI chrome, no private material. | contact sheet of `public/og/*.jpg` written by `make-og-demo.mjs --sheet`, reviewed by the owner; e2e screenshots of three demo pages | visual | `npm run og:demo -- --all --sheet` then open `.render-review/og-sheet.html` |
| AC16 | Existing behaviour holds. | existing suites | regression | `npm run build`; `npm run check:donate && npm run check:iphone-duo && npm run check:tropical-island`; `npm run test:demos-json`; `npm run test:skybound`; `node tests/eos-m6-lens-studio/browser.cjs http://127.0.0.1:<port>/` (needs `playwright-core`, which this repo does not install) |
| AC17 | Sitemap lists every demo URL once; `demos.json` has `shareUrl` and an unchanged `url`. | `check-share-pages.mjs`; added case in `scripts/demos-json.test.mjs` (existing assertions untouched) | integration / unit | `node scripts/check-share-pages.mjs dist`; `npm run test:demos-json` |

New scripts in `package.json`:

```json
"build:share-pages": "node scripts/share-pages.mjs dist",
"check:share-pages": "node scripts/check-share-pages.mjs dist",
"test:share": "node --import tsx --test scripts/share-pages.test.mjs tests/share/route.test.ts",
"og:demo": "node scripts/make-og-demo.mjs",
"postbuild": "npm run check:tropical-island -- --dist && npm run test:source && npm run build:demos-json && npm run build:share-pages && npm run check:share-pages && npm run test:share && node scripts/check-pages-size.mjs"
```

### 8.4 Manual crawler check

Against a preview build (port chosen by the OS; `vite preview --port 0` prints it
**[observed]**):

```bash
npm run build
node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 0 > /tmp/og-preview.log 2>&1 & echo $! > /tmp/og-preview.pid
PORT=$(grep -o '127.0.0.1:[0-9]*' /tmp/og-preview.log | head -1 | cut -d: -f2)
for UA in "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)" "Twitterbot/1.0" \
          "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)" "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)"; do
  curl -s -A "$UA" "http://127.0.0.1:$PORT/demo/eos-m6-lens-studio/" \
    | grep -oE '<meta (property|name)="(og:(title|url|image|image:width|image:height)|twitter:card)" content="[^"]*"'
done
curl -s -o /dev/null -w '%{http_code}\n' "http://127.0.0.1:$PORT/og/eos-m6-lens-studio.jpg"
kill "$(cat /tmp/og-preview.pid)"
```

Expected: the demo's title, `og:url` = `https://img2threejs.io/demo/eos-m6-lens-studio/`, the
1200×630 image, `summary_large_image`, and `200` for the image.

Evidence that the mechanism works, from a prototype of the generator run outside the repo
against the baseline `dist/` and served by `python3 -m http.server 0` **[probe]**:

```text
== UA: facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)
<title>Canon EOS M6 · Lens Studio — img2threejs
<meta property="og:url" content="https://img2threejs.io/demo/eos-m6-lens-studio/"
<meta property="og:title" content="Canon EOS M6 · Lens Studio — img2threejs"
<meta property="og:image" content="https://img2threejs.io/og/eos-m6-lens-studio.jpg"
<meta property="og:image:width" content="1200"
<meta property="og:image:height" content="630"
<meta name="twitter:card" content="summary_large_image"
== no trailing slash
301 -> http://127.0.0.1:62294/demo/eos-m6-lens-studio/
== home (hash URL as a crawler sends it)
<meta property="og:url" content="https://img2threejs.io/"
<meta property="og:title" content="img2threejs — Live Three.js Model Showcases"
```

`Twitterbot/1.0` and `Slackbot-LinkExpanding 1.0` returned the same seven lines. The prototype
put the brand in `og:title`; the design above does not.

After deploy, once, by the owner: the slashless redirect on production
(`curl -sI https://img2threejs.io/demo/eos-m6-lens-studio`), Facebook Sharing Debugger, a post
preview in the X composer, a paste into Slack and Discord, the Zalo share debugger, and an
iMessage to oneself. These confirm the **[unverified]** rows in section 3.

### 8.5 CloakBrowser e2e

`tests/share/e2e.mjs` uses `import { launch } from 'cloakbrowser'` and takes the preview origin
as its argument, refusing anything but `localhost`/`127.0.0.1`
(the same guard as `tests/eos-m6-lens-studio/driver.cjs:3-6`).

```bash
node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 0 > /tmp/og-preview.log 2>&1 & echo $! > /tmp/og-preview.pid
PORT=$(grep -o '127.0.0.1:[0-9]*' /tmp/og-preview.log | head -1 | cut -d: -f2)
node tests/share/e2e.mjs "http://127.0.0.1:$PORT/"          # AC9-AC11, AC13 on three demos
node tests/share/e2e.mjs "http://127.0.0.1:$PORT/" --all    # AC12, all 32
kill "$(cat /tmp/og-preview.pid)"
```

`cloakbrowser` is not a dependency of this repo. The repo's own scripts resolve it from
`~/cloakbrowser-e2e/node_modules/cloakbrowser` (`scripts/test-groot-streaming.mjs:4`), which does
not exist on this machine; only the browser cache `~/.cloakbrowser/chromium-145.0.7632.109.2`
does **[observed]**. The implementer installs it outside the repo, as the existing scripts
assume, and does not add it to `package.json`.

## 9. Implementation order

1. `src/share.ts`, `src/share-catalog.ts`, router, `main.ts`, `index.html`, `analytics.ts`, with
   `tests/share/route.test.ts`. Demo routes work by path; no pages yet.
2. `share-pages.mjs`, `check-share-pages.mjs`, unit tests, `package.json`. Every demo has a page
   on the default image. The feature is shippable here.
3. `make-og-demo.mjs`, template, `public/og/*.jpg`, safety-scanner rule.
4. Copy-link control, `demos.json` `shareUrl`, README/CONTRIBUTING/ANALYTICS/llms.txt, e2e.

## 10. Open questions for the owner

- **Q1.** Fallback when a demo has no image: default **image** with the demo's own title and
  description (designed above), or the whole default card?
- **Q2.** `demos.json`: keep `url` in the hash form and add `shareUrl` (designed above), or
  switch `url` to the path form under `schema: 2`? The second changes an assertion in
  `scripts/demos-json.test.mjs`.
- **Q3.** Should `#/x/<id>` workbench links also normalise to a crawlable URL, or stay on the
  default card as the home surface?
- **Q4.** Add OG tags to the seven standalone experiences in a follow-up?
- **Q5.** Add `public/404.html` so a mistyped `/demo/<id>/` lands in the app instead of the
  GitHub 404 page?
- **Q6.** The Pages budget has 6.3 MB left. Is 120 KB per card acceptable, and is there a plan to
  free space before the next large demo?
- **Q7.** Card style: full-bleed render with title and wordmark (designed above), or the bare
  render with no text?
