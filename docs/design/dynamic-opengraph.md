# Dynamic OpenGraph per showcase demo

Status: design, not implemented. Base `8f79d4fe6bfe1af02e44bff94e25b62f629b6111` (`origin/main`, 2026-12-14).
Revision 1 (2026-12-14) answers the independent review of revision 0 (`922b259`); the outcome per
finding is in section 11.

Evidence labels used below: **[observed]** = read from the repo or measured in this session,
**[probe]** = result of a throwaway run outside the repo (`/tmp`), **[unverified]** = not
established here; the test plan or the owner must confirm it.

## 1. Goal, non-goals, files in scope

### Goal

A link to one demo, pasted into Slack, Facebook, X, Discord, Zalo or iMessage, shows that demo's
title, description and image. The home page keeps the current default card.

"That demo's image" means a card made from the demo's own render, when the owner has cleared it
for redistribution. A demo without a cleared card shows its own title and description over the
default image; each such demo is listed at launch and approved by the owner (section 4).

### Non-goals

- Changing what a link that is **already shared** in the hash form shows. `https://img2threejs.io/#/demo/<id>`
  reaches the server as `GET /`; no change on our side can give it a per-demo card (see 2.1).
  Such links keep opening the right demo for people.
- Per-exhibit cards for the workbench route `#/x/<id>` and the drawer routes. They are the home
  surface and keep the default card (Q3).
- OG tags for the seven standalone experiences (`iphone-duo.html`, `greenvale.html`,
  `skybound-adventure.html`, `/phoenix/`, `/living-room/`, `/modern-bedroom/`,
  `/warm-modern-house/`). Acceptance covers the **32 catalog viewer routes**, not all 39 archive
  experiences (Q4).
- Moving off GitHub Pages, adding a server, an edge function, a paid API or a third-party
  prerender service.
- Rendering images during the CI build.
- Publishing any reference photo. Cards are made from the render only (section 4).
- Any change to repository policy, Cloudflare settings or cache purging.

### Files in scope for the implementation

| File | Change |
|---|---|
| `src/share.ts` (new) | Pure helpers, no `import.meta.env`: `demoPath(id, base)`, `planNavigation`, `reportablePath`, `shareDescription`. |
| `src/share-catalog.ts` (new) | The one union of the three catalogs as `ShareEntry[]`, plus `hasDemo(id)`. |
| `src/router.ts`, `src/main.ts` | Demo route addressable by path; `planNavigation` applied before the first render and on `hashchange`; fallback links rooted at `BASE`. |
| `src/scene.ts`, `src/pages/demo.ts`, `src/pages/workbench.ts` | `ViewerOptions.surface: 'viewer' \| 'workbench'`, set by the page that constructs the `Viewer`. |
| `src/demos/monster-tree/createMonsterTreeModel.ts` | Game decision reads `viewer.surface`, not `location.hash` (B1). |
| `src/pages/workbench.ts`, `src/eos-m6-lens-studio/exhibit.ts`, `src/content.ts` | Demo anchors emit the canonical path; in-site click rule; one copy-link control. |
| `src/pages/demo.ts`, `src/pages/pixi-demo.ts`, `src/pages/robotStudio.ts`, `src/eos-m6-lens-studio/markup.ts` | Back links point at `BASE`, not `#/`. |
| `src/analytics.ts` | `reportableLocation()` keeps reporting `/demo/<id>` (no new GA rows). |
| `src/demos/registry.ts`, `src/pixi/registry.ts` | `shareDescription?: string` on the existing entry types. |
| `index.html` | Markers around the per-page head block (canonical through JSON-LD) and the fallback body; intro bootstrap reads the path. |
| `scripts/share-pages.mjs` (new) | Generator: `dist/demo/<id>/index.html`, `dist/sitemap.xml`. |
| `scripts/check-share-pages.mjs`, `scripts/share-html.mjs` (new) | Build-failing check over `dist/`; strict head tokenizer used only by the check. |
| `scripts/share-cards.json` (new) | Owner-held list: ids cleared for a render card, ids approved for the default image. |
| `scripts/make-og-demo.mjs`, `scripts/og-demo.template.html` (new) | Offline 1200×630 card generator. |
| `public/og/<id>.<hash>.jpg` (new) | Committed cards. |
| `tests/share/pages-server.mjs`, `tests/share/route.test.ts`, `tests/share/http.test.mjs`, `tests/share/e2e.mjs`, `scripts/share-pages.test.mjs` (new) | Strict static server and tests. |
| `tests/eos-m6-lens-studio/browser.cjs` | Card selector by `data-archive-id` instead of the old `href`. |
| `scripts/demos-json.mjs`, `scripts/demos-json.test.mjs` | Adds `shareUrl`; `url` unchanged. |
| `scripts/check-showcase-safety.mjs` | Adds a PR-side rule for `public/og/`. |
| `package.json` | New scripts, `postbuild` order. No new dependency. |
| `README.md`, `CONTRIBUTING.md`, `docs/ANALYTICS.md`, `public/llms.txt` | Links and contributor docs. |

Not touched: `.github/workflows/deploy.yml`, `.github/CODEOWNERS`, `public/CNAME`, DNS,
Cloudflare settings, `vite.config.ts`, `devDependencies`.

## 2. Current state

### 2.1 Why every demo link shows the default card

- All OG/Twitter tags **of the SPA shell** live in one static document, `index.html`:
  `<title>` line 6, `meta[name=description]` lines 7-10, `link[rel=canonical]` line 61,
  `og:*` lines 74-92 (`og:image` = `https://img2threejs.io/og-cover.png`, declared 2400×1260 on
  lines 86-87), `twitter:*` lines 99-108, JSON-LD lines 110-148. The donation page is separate
  and already has its own tags (`public/donate.html:16-29`).
- The comment at `index.html:65-73` already states the cause: the router is hash-based, a crawler
  never receives the fragment, and "per-exhibit previews would need prerendered per-route HTML,
  which the Actions build does not produce today".
- The router reads only `location.hash`: `parseRoute` (`src/router.ts:28-45`), `currentRoute`
  (`:47-49`), `onRouteChange` listens to `hashchange` only (`:51-55`). `src/main.ts:237-243` wires
  `render(route)` (`:178`) to it. Nothing in `src/` calls `pushState` or listens to `popstate`
  **[observed, `grep`]**.
- Confirmed against production **[observed]**:

  ```text
  $ curl -s -A "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)" \
      "https://img2threejs.io/#/demo/eos-m6-lens-studio" | grep -o '<meta property="og:\(title\|url\|image\)" content="[^"]*"'
  <meta property="og:url" content="https://img2threejs.io/"
  <meta property="og:title" content="img2threejs — Live Three.js Model Showcases"
  <meta property="og:image" content="https://img2threejs.io/og-cover.png"
  ```

### 2.2 Build

- Vite 5.4.21, TypeScript 5.9.3, tsx 4.23.15, Node v20.18.1, npm 10.8.2 **[observed]**.
- `vite.config.ts:9` sets `base: '/'`. Four HTML entries (`:27-32`): `index.html`,
  `iphone-duo.html`, `greenvale.html`, `skybound-adventure.html`.
- `package.json` scripts: `prebuild` (line 8) runs the three integrity checks and four workspace
  builds; `build` (line 10) is `tsc --noEmit` + `vite build`; `postbuild` (line 11) is
  `check:tropical-island -- --dist`, `test:source`, `scripts/check-pages-size.mjs`,
  `build:demos-json`, in that order.
- The built `dist/index.html` is 11,214 bytes; every asset reference in it is root-absolute
  (`/assets/index-*.js`, `/assets/index-*.css`, `/favicon.svg`) **[observed]**. The entry script
  is 21,145 bytes and the chunk that holds the Three.js catalog is 90,883 bytes
  (`dist/assets/index-*.js`, `loader-*.js`) **[observed]**. That is what makes the same shell
  bootable from `/demo/<id>/`, and a page load between home and a viewer cheap.
- `scripts/check-pages-size.mjs:6` fails the build above 1,000,000,000 bytes. Because the size
  check runs before `build:demos-json`, the build log prints 993,685,244 bytes / 801 files, but
  the artifact that is deployed is larger **[observed]**:

  ```text
  $ node scripts/check-pages-size.mjs          # on the finished dist/, after demos.json (16,873 B)
  Pages output: 993,702,117 bytes in 802 files (limit 1,000,000,000 bytes).
  ```

  Headroom: **6,297,883 bytes**. This is the tightest constraint on the image plan (section 4,
  R1).

### 2.3 Hosting, deploy, merge gate

- `.github/workflows/deploy.yml`: on push to `main` (line 5) or manual dispatch; `npm ci` (28),
  `npm run build` (29), `npm run publish:source` (31), `actions/upload-pages-artifact@v3` with
  `path: dist` (34-36), `actions/deploy-pages@v4` (46). GitHub Pages, static files only.
- `public/CNAME` contains `img2threejs.io`; `src/site-data.ts:26` has
  `SITE_URL = 'https://img2threejs.io/'`.
- Production is **GitHub Pages behind a Cloudflare proxy** **[observed]**: response headers carry
  `server: cloudflare` together with `x-github-request-id`, `x-fastly-request-id` and
  `via: 1.1 varnish`; NS records are `jo.ns.cloudflare.com` / `coen.ns.cloudflare.com`.
- Host behaviour the design depends on **[observed, 2026-12-14]**:

  ```text
  GET https://img2threejs.io/living-room?quality=high   -> 301  Location: https://img2threejs.io/living-room/?quality=high
  GET https://img2threejs.io/living-room/index.html     -> 200  text/html; charset=utf-8
  GET https://img2threejs.io/demo/eos-m6-lens-studio/   -> 404
  HEAD https://img2threejs.io/og-cover.png              -> cache-control: max-age=14400, cf-cache-status: HIT
  HTML documents                                        -> cache-control: max-age=600, cf-cache-status: DYNAMIC
  ```

  So: a directory index redirects the slashless form and keeps the query; an explicit
  `index.html` is also served; images are cached by the proxy and by browsers for hours, HTML is
  not cached by the proxy.
- No server-side redirects, rewrites, headers or functions are configured in the repo (no
  `_redirects`, `_headers`, `404.html`, `wrangler.*`) **[observed]**.
- PR gate: `.github/workflows/pr-safety-check.yml` calls a reusable `node-quality.yml` with
  `post-build-check: showcase-safety`. `.github/CODEOWNERS:9-11` leaves `/src/demos/`,
  `/public/references/` and `/src/demos/registry.ts` ownerless; everything else falls under
  `* @hoainho`.
- `CODEOWNERS` only *requests* a review. Whether a review is *required* is a repository setting,
  and nothing visible enforces it on `main` **[observed]**:

  ```text
  $ gh api repos/img2threejs/img2threejs-showcase/rules/branches/main --jq '[.[].type]'
  ["deletion","non_fast_forward"]
  $ gh api repos/img2threejs/img2threejs-showcase/branches/main --jq '.protection.enabled'
  false
  ```

  The design therefore does not rely on `CODEOWNERS` as the privacy gate (section 4, sign-off S1)
  and changes no setting.

### 2.4 Demo registry and existing metadata

`#/demo/<id>` is served by three catalogs, chosen in `src/main.ts:24-28`:

| Catalog | File | Entries | Share-relevant fields |
|---|---|---|---|
| Three.js demos | `src/demos/registry.ts` (`DemoMetadata` lines 4-97, `CatalogEntry` 116-119, `authored` 124) | 30 | `id`, `title`, `blurb`, `referenceImage`, `status`, `updatedAt` |
| PixiJS demos | `src/pixi/registry.ts:4-13` (a `Pick` of `DemoMetadata`), entries `:19-47` | 1 (`coffee-house`) | same, plus `referenceAlt`, `renderer: 'pixi'` |
| Lens Studio | `src/eos-m6-lens-studio/exhibit.ts:5-23` (`as const` literal) | 1 | same, plus `imageAlt` |

32 routes in total. The gallery builds a fourth, wider union for its archive cards in
`src/pages/workbench.ts:173-339`, which also holds the seven standalone experiences and a
localhost-only private entry (`robin-nami-sunny`, guarded by `import.meta.env.DEV`); it is not in
any of the three catalogs and must never get a share page or an image.

Measured by loading the three modules through Vite in production mode, the contract
`tests/source-download.test.ts:35-41` already uses **[probe]**:

| Field | Finding |
|---|---|
| Count | 30 + 1 + 1 = 32 unique ids. |
| `title` | 12-54 characters. Usable as `og:title` as is. |
| `blurb` | 138-2,014 characters; **29 of 32 exceed 200**. Not usable as `og:description` without shortening. |
| `status` | 22 `final`, 9 `placeholder`, 1 `working`. No entry contains `TODO`. |
| image alt | Only the Pixi and Lens Studio entries have one, and it describes the reference, not the render. |

No demo has a poster or thumbnail other than `referenceImage` **[observed, `sips`]**:

| Property | Finding |
|---|---|
| Aspect (width ÷ height) | 0.47 (`girl-character`, 620×1332) to 1.83 (`leesin`, 1408×768). None is 1.91:1. Seven are 16:9 (1.78: `awp-medusa-v2`, `m9-doppler`, `talon-doppler-ruby` at 2560×1440; `bmx-endurance`, `issaca-shotgun` at 1920×1080; `warhauler` 2000×1125; `glock-ghost-protocol` 1200×675). `tropical-island` (995×630) is 1.58. Seven are square. Six are portrait. |
| Smallest | `crown-chest.png` 256×256, `sora.png` 512×768. |
| Format | 8 of 32 are `.webp`. |
| Default card | `public/og-cover.png` 2400×1260, 862,812 B, generated by `scripts/make-og-cover.mjs`; its template loads Google Fonts (`scripts/og-cover.template.html:5-7`). |

The reference images are not a source for cards in this design, whatever their shape (section 4).

### 2.5 Other consumers of the demo list and of the hash URL

- `scripts/demos-json.mjs` publishes `/demos.json` with `url: ${SITE}/#/demo/${id}` (line 50) for
  the 30 Three.js entries only. It parses the `authored` array in `registry.ts` by syntax because
  the module reads `import.meta.env` (lines 11-14). Its `literalText` (lines 21-30) accepts string
  literals, parenthesised literals and literals joined with `+`
  (`scripts/demos-json.test.mjs:29-33`); it does not see the Pixi or Lens Studio catalogs, and the
  Lens Studio entry builds values from an identifier (`exhibit.ts:3,12,16`).
- `public/sitemap.xml` lists `/` and `/donate.html`. `README.md` has 17 hash-form demo links.
- Native anchors that publish the hash form: archive cards and "latest" tiles
  (`src/pages/workbench.ts:323,333` → `:348,:472`), the "Explore the Live Model" CTA
  (`:506`, updated at `:932`), `src/eos-m6-lens-studio/exhibit.ts:16`, `src/content.ts:286`.
- **QA scripts load the plain hash URL**, without `?capture=1` **[observed, `grep '#/demo/' scripts tests`]**:
  `scripts/qa-export-matrix.mjs:427`, `qa-export-bundle.mjs:69`, `qa-sony-export-selection.mjs:48`,
  `test-groot-streaming.mjs:9`, `benchmark-groot-streaming-t19.mjs:17`,
  `score-monster-tree-animation.mjs:37`, `validate-leesin-*.mjs`,
  `tests/eos-m6-lens-studio/browser.cjs:4,120,238`, `workshop.cjs:6`.
  `scripts/test-groot-streaming-ownership.mjs:54` goes further: it sets
  `location.hash='#/demo/monster-tree'` inside a live workbench document and inspects objects
  across that route change, so a hash route change on `/` must stay in the same document.
  (Revision 0 said these scripts load `?capture=1`; that was wrong.)
- Code that reads `location.hash` for something other than routing: the Groot game guard
  `src/demos/monster-tree/createMonsterTreeModel.ts:151` (B1), capture flags
  (`src/capture-run.ts:14`, `src/pages/demo.ts:375`,
  `src/demos/snowy-village/createSnowyVillageModel.ts:1148`), analytics flags
  (`src/analytics.ts:82`).
- Existing metadata checks: `scripts/check-donate-integrity.mjs:152-160` asserts the donation
  page's canonical and `og:url`. Nothing checks per-demo cards.

## 3. Alternatives

Every option has to solve the same two facts: the crawler needs a URL **without** a fragment that
returns `200` with the tags in the HTML, and people share whatever link they copy, from the
address bar or from an anchor.

### A. Build-time static page per demo; the SPA boots on that path (recommended)

`postbuild` writes `dist/demo/<id>/index.html` for each of the 32 entries. Each file is the built
SPA shell (`dist/index.html`, same hashed assets) with its head block and fallback body replaced
by that demo's. The router learns one path shape, `/demo/<id>/`. Every demo link the site emits
is that path. A cold load of an old `/#/demo/<id>` link is redirected to it. All other routes stay
hash routes on `/`.

### A′. Static share page that only redirects into the SPA, plus a copy-link button

`dist/demo/<id>/index.html` is a small document with the tags and
`location.replace('/#/demo/<id>')`. No router change.

### B. Path routing for the whole site with per-route prerender

Replace the hash router with the History API for every route (`/x/<id>`, `/faq`, …) and prerender
each one. GitHub Pages has no rewrite rule, so every route needs its own file.

### C. Edge function on the host

A Cloudflare Worker on the existing zone rewrites the HTML per path with `HTMLRewriter`. It still
cannot see the fragment, so it needs the same path URLs as A.

### D. Set the tags from JavaScript on the hash route

Listed because it is the obvious first attempt. It cannot work: link-preview crawlers do not run
JavaScript and never receive the fragment.

### Comparison

| | A. Static page + boot on path | A′. Redirect stub | B. Full path routing | C. Edge function | D. JS meta |
|---|---|---|---|---|---|
| Works on GitHub Pages as deployed | Yes, plain files | Yes | Yes, every route needs a file | Needs Worker config and deploy credentials | Yes (and does nothing) |
| Stays fully static | Yes | Yes | Yes | **No** | Yes |
| Crawlers get per-demo tags at a `200` URL | Yes | Yes | Yes | Yes | No |
| Address bar and anchors show the crawlable URL | **Yes** | **No** | Yes | Only with A's router change | No |
| Old `/#/demo/<id>` links open the demo | Yes | Yes | Needs a hash-to-path shim for every route | Yes | Yes |
| Old links' previews | Default card (unfixable) | same | same | same | same |
| Routes that change | `demo` only | none | all | `demo` only | none |
| Effort | ~3 days | ~1 day | 4-6 days | 1-2 days plus ongoing ops | hours |
| Main risk | Navigation and harness regressions (R3-R5) | People keep sharing the hash URL | Blast radius over the workbench's hash ownership, analytics, QA scripts | Owner-gated infrastructure, a second deploy pipeline | Does not meet the goal |

### What each client can be promised

Static absolute HTTPS URLs, truthful MIME and pixel dimensions, JPEG, and
`twitter:card=summary_large_image` are right for all six. Beyond that, only this is defensible:

| Client | Promise and limit |
|---|---|
| Facebook / Messenger | [Meta image guidance](https://developers.facebook.com/documentation/sharing/webmasters/images): ≤ 8 MB, ≥ 200×200, 1200×630 recommended; declared dimensions help the first scrape; a changed image needs a **new image URL**. `og:url` must be the page's own URL. |
| X | `summary_large_image` with fallback to `og:*`. The historical large-card spec (< 5 MB, 2:1 crop) is no longer at its original address, so current crop and limits are **[unverified]**; check the composer with a fresh URL. |
| Slack | [Slack robots](https://api.slack.com/robots): reads OG and Twitter tags, fetches the image separately, may use HTTP Range, caches for about 30 minutes. No documented byte cut-off. Keeping the whole essential block inside the first 16 KiB is our own regression target, not a Slack rule. |
| iMessage | [Apple TN3156](https://developer.apple.com/documentation/technotes/tn3156-create-rich-previews-for-messages): static metadata, follows server redirects, no JavaScript; image ≥ 900 px wide recommended; shows **title and image**, a description is not guaranteed; advises against text baked into the image. No particular user agent may be assumed. |
| Discord, Zalo | No authoritative byte cap or guaranteed layout found for either **[unverified]**. Evidence is an actual paste on a fresh public URL; Zalo also has a [sharing debugger](https://developers.zalo.me/tools/debug-sharing) (sign-in required). |

A `curl` with a client's user agent tests what our origin returns, not what the client displays.
The server-side contract is automated (8.4); what each client shows is post-deploy evidence
(sign-off S2). A client that hides the description, has embeds disabled or shows a cached older
post is not a server defect.

### Recommendation

**Option A.** A and B are the two options that stay fully static, need no hosting change and put
the crawlable URL in the address bar; A changes one route, B changes all of them and every script
that drives them (2.5). A′ is cheaper but leaves the address bar and every anchor on the hash
URL, so the reported behaviour continues. C moves page content into infrastructure the repo does
not control and still needs A's URLs.

### Design of A

#### One rule for page identity

> The document served at a URL carries that URL's `<head>`, and the app never changes the path of
> a live document, except to drop a redundant `index.html`.

Consequences, all deliberate:

- Going between home and a viewer is an ordinary page load. The shell entry is 21 KB and cached
  (2.2). The 200 ms cross-fade (`src/main.ts:176-228`) no longer plays on that boundary (Q8).
- `<title>`, canonical, OG, Twitter and JSON-LD are right after every navigation without any
  client-side head rewriting, because each document's head is static and never edited.
- No `pushState`, no `popstate` listener, no click interception, no route de-duplication. Back and
  Forward are plain document history.
- Hash routes on `/` (`#/x/<id>`, drawers) work exactly as today, in one document.

**URL shape.** `https://img2threejs.io/demo/<id>/`, trailing slash, is the canonical and share
URL. A directory with `index.html` because it behaves the same on GitHub Pages (2.3) and on any
static host.

#### Address matrix

`planNavigation(location, { cold, capture }, hasDemo)` in `src/share.ts` is a pure function that
returns one of: **render** (mount the route, address untouched), **tidy** (`history.replaceState`
inside the same document, then render), **leave** (`location.replace`; nothing is mounted and no
page view is reported). `main.ts` calls it before the first render and on every `hashchange`.
"Cold" means the URL the document was loaded with.

| # | Location | Result | vs today |
|---|---|---|---|
| 1 | `/` or `/index.html`; hash empty, `#`, `#/`, or not a route (`#pipeline`) | render home | same |
| 2 | `/` + `#/x/<id>` or a drawer route | render, as today | same |
| 3 | `/` + `#/demo/<id>`, **cold**, no hash query, not a capture run, id known | leave → `/demo/<id>/` + `search` | new |
| 4 | as 3, id unknown | tidy → `/` + `search`, render home | today ends on `/#/` with an extra history entry (`src/pages/demo.ts:56-60`) |
| 5 | `/` + `#/demo/<id>?…` (hash query), or any capture run (`src/capture-run.ts:12-17`) | render in place, address byte-identical | same |
| 6 | `/` + `#/demo/<id>` reached by `hashchange` in a live document | render in place, address untouched | same |
| 7 | `/demo/<id>/`, `/demo/<id>/index.html` or `/demo/<id>`; id known; hash empty, `#`, or not a route | render the demo; tidy to `/demo/<id>/` + `search` + `hash` when the path is not already that | new |
| 8 | a demo path with a route hash (`#/`, `#/x/…`, a drawer, `#/demo/<other>`, any hash query) | resolve the hash as rows 1-6 would on `/`: leave → `/` + `search` + `hash`; `#/` → `/` + `search`; a plain known `#/demo/<other>` → `/demo/<other>/`; the same id → tidy (drop the hash) | new |
| 9 | a demo path with an unknown id | leave → `/` + `search` | reachable only on servers with an SPA fallback; Pages returns `404` first |
| 10 | `hashchange` while on a demo path | rows 7-8 again | new |

Notes on the matrix:

- `location.search` is preserved in every row. `?quality=` (`src/pages/demo.ts:742-746`),
  `?sdf=0` (`src/demos/girl-character-3/createGirlCharacter3Model.ts:507`), `?capture=1`
  (`src/pages/demo.ts:375-376`) and `?analytics=off` are read from the real query string and work
  at `/demo/<id>/?…`.
- `hasDemo` comes from `src/share-catalog.ts`, imported dynamically in rows 3-4 and 9 only, so the
  shell entry does not grow. That chunk is the one the viewer needs anyway (2.2). A legacy id is
  never turned into a path that has no file.
- Rows 5 and 6 are the explicit exceptions to "a viewer's address is canonical". They exist
  because QA scripts depend on them (2.5). In those two states the document is `/`, so its head is
  the home head, as today. A person reaches row 6 only by editing the hash of an open tab; every
  link the site emits is a path (below).
- Row 3 costs old links one extra cached shell load. Playwright waits survive it **[probe]**:
  `page.goto(a, {waitUntil:'domcontentloaded'})` followed by `waitForFunction` resolved after a
  `location.replace` to another document, with the init script run in both.
- On Pages the slashless `/demo/<id>` never reaches the app: the host answers `301` first (2.3).
  Row 7 lists it for local servers that serve the shell there.
- Under `vite dev` there are no generated pages; `/demo/<id>/` falls back to the root shell, the
  app still resolves the route from the path, and the head is the home head. Head assertions
  therefore run only against built output on a strict static server (8.5).

#### Dedicated-view decision (B1)

`createMonsterTreeModel.ts:148-154` builds `GrootGame` only when
`window.location.hash.split('?')[0] === '#/demo/monster-tree'`. On `/demo/monster-tree/` the hash
is empty, so the model would render and tick with no game, HUD or input, and no error.

The decision moves to where the fact is known. `ViewerOptions` (`src/scene.ts:6`) gains a
required `surface: 'viewer' | 'workbench'`; `src/pages/demo.ts:469` passes `'viewer'`,
`src/pages/workbench.ts:1024` passes `'workbench'`; `Viewer` exposes it read-only. The guard
becomes `if (disposed || viewer.surface !== 'viewer') return disposeModel;`. The field is
required so a third call site cannot compile without choosing.

Result by entry point: cold `/demo/monster-tree/` → game; legacy link (row 3) → game; in-place
hash route (rows 5-6) → game, as today; workbench `#/x/monster-tree` → no game, as today. No other
model reads the route from the hash (2.5).

#### Links the site emits (M1)

- One builder, `demoPath(id, base)` → `${base}demo/${id}/`, is used by the router, the generator,
  the sitemap, `demos.json`'s `shareUrl`, the copy control and every anchor below.
- Archive cards, "latest" tiles, the "Explore the Live Model" CTA, the Lens Studio entry and the
  drawer link in `src/content.ts:286` get `href="/demo/<id>/"`. They are ordinary anchors with no
  click handler, so right-click copy, long-press share, modifier-click and middle-click all give
  or open the canonical URL.
- The workbench's click logger (`src/pages/workbench.ts:2002-2019`) treats every non-`#` href as
  an outbound link. Its in-site rule extends to same-origin demo paths, so these clicks are not
  reported as outbound. `trackOpenFullViewer` (`:2118`) stays on the CTA; it fires before a page
  load, the same pattern `trackQualitySwitch` already uses (`src/pages/demo.ts:736-746`).
- Links *out of* a viewer are rooted at `BASE`, not relative fragments, so they never produce
  `/demo/<id>/#/…`: the back links in `src/pages/demo.ts:109`, `src/pages/pixi-demo.ts:16`,
  `src/pages/robotStudio.ts:41`, `src/eos-m6-lens-studio/markup.ts:20`, and the loading fallback
  in `src/main.ts:54,75,83-86` (`/` and `/#/x/<id>`).
- `tests/eos-m6-lens-studio/browser.cjs:9` locates the card by `[href="#/demo/…"]`. It changes to
  `.archive-card[data-archive-id="eos-m6-lens-studio"]` (the attribute exists at
  `src/pages/workbench.ts:348`); nothing else in that test changes.
- Legacy hash URLs keep working (rows 3-6).

#### Head of a demo document (M2)

- The `share:head` marker region in `index.html` covers lines 61-148: canonical, `hreflang`
  alternates, `og:*`, `twitter:*` **and the JSON-LD block**. `<title>` and
  `meta[name=description]` are replaced by tag.
- JSON-LD on a demo page keeps the site-level `WebSite` and `SoftwareSourceCode` nodes unchanged
  and replaces the home-only `CollectionPage` (`index.html:122-130`) with a `WebPage` whose `url`
  is the demo's canonical URL, `name` its title, `description` its share description and
  `isPartOf` the `WebSite`.
- The Lens Studio and Pixi viewers set `document.title` while mounted and restore the previous
  value on teardown (`src/eos-m6-lens-studio/index.ts:9-33`, `src/pixi/showcase.ts:60-61,119-120`).
  That stays: on a demo document the restored value is that demo's static title.

#### Other required edits

- `index.html:24-26`: the parser-time intro bootstrap decides "home" from the hash alone, so a
  first-time visitor on `/demo/<id>/` would get the home intro until `main.ts` dismisses it. It
  must also treat a `/demo/` path as a non-home route.
- `reportableLocation()` (`src/analytics.ts:290-295`) builds the GA location from
  `pathname + hash route + search`. On a demo path that would become `…/demo/<id>/` while history
  holds `…/demo/<id>`. For a demo path it returns `${origin}${BASE}demo/<id>${search}`; for `/`
  it is unchanged, `search` included. A **leave** result reports nothing, so a redirected legacy
  link counts one page view, on the document it lands on.
- One accepted analytics change: a viewer page view that follows a click from the workbench now
  has `page_referrer` = `document.referrer` (the URL without its fragment) instead of the
  in-memory previous location (`src/analytics.ts:297-307`). `docs/ANALYTICS.md` records it.

#### Generator (`scripts/share-pages.mjs`, plain Node, no new dependency)

- Catalog: loads `src/share-catalog.ts` with the production-mode contract already used by
  `tests/source-download.test.ts:35-48`: `createServer({ configFile: false, root, logLevel:
  'silent', server: { middlewareMode: true, hmr: false }, define: { 'import.meta.env.DEV':
  'false' } })`, `ssrLoadModule`, and `server.close()` in `finally`. It reads metadata fields only
  and never calls `loadRuntime`, `loadRenderer` or `loadArtwork`. This evaluates repo modules at
  build time, which `postbuild` already does through `test:source`; no new privilege.
- Validation runs **before any output path is created** (rules C1-C4, section 6).
- It removes `dist/demo/` and rewrites it, so a page from an earlier run cannot survive. It never
  writes `dist/index.html`.
- Shell: reads `dist/index.html` and replaces `<title>`, `meta[name=description]`, the
  `share:head` region and the `share:fallback` region (the `<main class="seo-fallback-main">`
  block, `index.html:193-208`). It fails if any anchor does not occur exactly once, the same rule
  `scripts/new-showcase.mjs:85-97` applies to the registry.
- Per page: `<title>{title} — img2threejs</title>`, description, self canonical and `hreflang`,
  `og:type`, `og:site_name`, `og:url`, `og:title` (the demo title alone), `og:description`, the
  image block (section 4), `og:locale`, `twitter:card`, `twitter:site`, `twitter:creator`, the
  JSON-LD above. All values are HTML-escaped. The fallback body gets the demo's `h1`, description
  and a link to `/`.
- Description: `shareDescription(entry)` returns the entry's `shareDescription` override when
  present; otherwise the blurb if it is ≤ 200 characters; otherwise the blurb cut at the last
  sentence end at or before 200 when that leaves ≥ 80, else at the last word boundary with `…`.
  Over the current catalog: 85-199 characters **[probe]**.
- Sitemap: reads the **source** `public/sitemap.xml`, adds one `<url>` per demo (`lastmod` =
  `updatedAt`) and writes `dist/sitemap.xml`. Running the generator twice gives byte-identical
  output.
- Output size: about 370,000 bytes for 32 pages **[estimate from a 244,107-byte prototype without
  JSON-LD]**.

## 4. Image plan

### Source: the render, and nothing else

A card is a picture of **the demo's ready render surface**, taken from a production build. No
other source is designed. Revision 0's `--from-reference` mode is removed: a file being reachable
under `public/` is not permission to redistribute it on a new channel, `.gitignore:15-17`
reserves ignored local material under `public/`, and submitted references are ownerless
(`.github/CODEOWNERS:10`). If the owner later approves one specific source that is not a render,
that is a design change with its own review, not a flag.

| Case | Image |
|---|---|
| Id is in `cards` in `scripts/share-cards.json` and a card file exists | that card |
| Render shows pixels taken from the source artwork (the Pixi study `coffee-house`, `README.md:228`; any id the owner flags) | default image, unless the owner clears that artwork by name (S1) |
| Unknown, unclear, or not yet decided | default image |
| Not in the production catalog (`robin-nami-sunny`, any dev-only entry) | no page, no image; capture refuses the id |

`scripts/share-cards.json` is the owner's record, outside the ownerless contribution surface:

```json
{
  "cards": { "<id>": { "source": "render", "approved": "YYYY-MM-DD" } },
  "defaultImage": { "<id>": "<reason, e.g. source artwork not cleared>" }
}
```

`"render"` is the only accepted `source`.

### How a card is made (`scripts/make-og-demo.mjs <id>|--all`)

Offline, on the owner's or a maintainer's machine, never in CI. Three reasons, as before:
`scripts/make-og-cover.mjs:9-13` keeps the browser toolchain out of `devDependencies` so the
Pages deploy does not download a browser; the Actions runner has no GPU and several demos stream
tens of megabytes; a committed image is reviewable.

1. **Admission.** Refuse unless the id is in the production-mode catalog *and* in `cards`.
2. **Clean production build.** Refuse when `git status --porcelain` is not empty or any path from
   `.gitignore:15-17` exists (`public/models/*.glb`, `public/baseline/`, `public/mesh/`); then run
   `npm run build`. There is no `--url` option: the script serves its own `dist/` with the strict
   static server (8.5) on a loopback ephemeral port. `--reuse-dist` skips the build for iteration
   and writes drafts to `.render-review/og-draft/` only, never to `public/og/`.
3. **No network.** The browser context aborts and records every request that is not to that
   loopback origin; any such request fails the run.
4. **Ready surface only.** Open `/demo/<id>/`, wait for the renderer's readiness signal (8.3,
   AC12), hide every element that is not the render surface or one of its ancestors
   (`visibility: hidden`, see `make-og-cover.mjs:34-37`), and screenshot **that element**:
   the canvas in `#demo-canvas-mount` (Three.js viewer), the robot studio's renderer canvas
   (`src/pages/robotStudio.ts:420`), the Lens Studio canvas, the Pixi canvas. The viewport is
   never captured, so the Pixi viewer's "Source reference" panel (`src/pages/pixi-demo.ts:47-53`)
   and any HUD cannot be in the picture.
5. **Compose.** A local `file://` page (`scripts/og-demo.template.html`) places the capture
   centred, cover-fit, in 1200×630. The template has **no text and no external request**; the
   compose context aborts anything that is not `file:`. If the owner chooses a wordmark (Q7), its
   font is a file committed next to the template, never a Google Fonts request.
6. **Encode.** JPEG, quality stepped down from 84 until the file is ≤ 120,000 bytes; fail below
   quality 60. Fail if the file carries an EXIF, XMP or IPTC segment (APP1, APP13).
7. **Write.** `public/og/<id>.<first 10 hex of the file's SHA-256>.jpg`; delete the id's previous
   card in the same change.
8. **Review.** `--sheet` writes `.render-review/og-sheet.html` from the **committed bytes** in
   `public/og/` without regenerating anything. It lists all catalog ids: the card, or "default
   image: approved (reason)", or "default image: not approved". The owner reviews this sheet and
   the exact files in the PR.

Driver: `playwright-core` resolved from outside the repo, as in 8.5.

### Tags

Custom card:

```html
<meta property="og:image" content="https://img2threejs.io/og/<id>.<hash>.jpg" />
<meta property="og:image:secure_url" content="https://img2threejs.io/og/<id>.<hash>.jpg" />
<meta property="og:image:type" content="image/jpeg" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:image:alt" content="Rendered view of <title> from the img2threejs showcase." />
<meta name="twitter:card" content="summary_large_image" />
```

The alt text is true by construction, because a card can only be a render. URLs are absolute and
built from `SITE_URL` (`index.html:66-68` explains why). `twitter:title`,
`twitter:description`, `twitter:image` and `twitter:image:alt` are **not** emitted on demo pages:
the home values at `index.html:102-108` would otherwise override the demo's `og:*` on X.

Default image: the page keeps its own title, description and canonical and uses the home image
block unchanged (`og-cover.png`, `image/png`, 2400×1260, the existing alt).

### Updates and caches

- The **page URL never changes**. The **image URL changes whenever the pixels change**, because
  the content hash is in the file name. That is what Meta asks for, and it does not depend on any
  cache setting: the proxy and browsers hold an image for hours (2.3), platforms for longer, and
  re-scraping an unchanged URL is not a general fix.
- Retention: exactly one card per id in the repo. The superseded file is deleted with the change,
  so the budget is bounded at 32 × 120,000 bytes. A document cached before the deploy can point at
  the removed file for at most its 10-minute lifetime (2.3); posts already rendered keep the copy
  the platform stored.
- No automatic cache purge and no Cloudflare setting change. Whether the zone has cache overrides
  cannot be read from the repo **[unverified]**.

### Byte budget

| Item | Bytes |
|---|---|
| Headroom on the finished base artifact (2.2) | 6,297,883 |
| 32 pages (estimate) | ≈ 370,000 |
| 32 images at the cap | 32 × 120,000 = 3,840,000 |
| Projected margin | ≈ 2,087,883 |

Per-image cap: **120,000 bytes**, enforced by the check. `scripts/check-pages-size.mjs` runs last
in `postbuild`, after `demos.json` and the share output, and its limit is not changed.

### Release gate

`check-share-pages.mjs` always prints three lists that partition the catalog:

```text
custom card:               <n>  <ids>
default image, approved:   <n>  <ids>
default image, unapproved: <n>  <ids>
```

- Every build: fails on a card with no catalog id, an id in both lists, two cards for one id, a
  card for an id that is not in `cards`, or a bad file. An unapproved default **does not** fail,
  so a contributed demo can ship honestly on the default image (Q1).
- `--release`: also fails unless *unapproved* is empty, that is,
  `custom + approved default = all catalog ids`. The feature is complete only when this passes
  (AC19). A build where every demo is on the default image is not complete unless the owner has
  approved each id in `defaultImage`.
- At launch, a card is made for every id the owner has cleared (S1).

## 5. Share links in the UI, canonical URL

- **Canonical per demo**: `https://img2threejs.io/demo/<id>/`, used for `link[rel=canonical]`,
  `og:url`, the sitemap, `demos.json`'s `shareUrl` and every demo anchor.
- **Address bar.** On a viewer reached by any link the site emits, by a typed path or by a cold
  legacy link, the address is the canonical URL. Exceptions: rows 5 and 6 of the matrix.
- **Anchors.** Every demo anchor carries the canonical path (section 3), so "Copy link address"
  and the share sheet give the right URL without running any script.
- **Copy link.** One control, next to "Explore the Live Model" in the workbench caption
  (`src/pages/workbench.ts:506`), where the address bar shows `#/x/<id>`. It copies
  `new URL(demoPath(id, BASE), location.origin).href`, the same string as the CTA's `href`. It
  reuses the clipboard code with its `execCommand` fallback at `src/pages/workbench.ts:1361-1371`.
  The four viewer shells get no copy control: their address bar already is the canonical URL.
- **Outbound lists**: `README.md` and `demos.json` (`shareUrl`) move to the path form.
  `demos.json`'s `url` keeps the hash form; `scripts/demos-json.test.mjs:23` pins it (Q2).

## 6. Contribution impact

**Single source of truth.** The registry entry a contributor already writes. `title` and `blurb`
drive the page; the id drives the URL. `src/share-catalog.ts` is a union of the three catalog
exports, not a list of demos. `scripts/share-cards.json` is not a second catalog: it holds only
the owner's image decisions.

**What a new demo must add**: nothing beyond today's steps. It ships on the default image and is
listed as "unapproved" until the owner adds a card or an approval.

**`shareDescription?: string`** is added to the types contributors already use: `DemoMetadata`
(`src/demos/registry.ts:4`), the `Pick` list of `PixiDemoMetadata` (`src/pixi/registry.ts:4-6`),
and, when needed, the Lens Studio literal (`exhibit.ts`), which `share-catalog.ts` reads through
one typed `ShareSource` interface. There is no separate map of overrides.

**Check that fails the build** (`scripts/check-share-pages.mjs`, in `postbuild`, so it runs in
`deploy.yml` and in `pr-safety-check`). It recomputes the expected values from the catalog and
compares them with what it **parses out of the built files**. Parsing uses a strict head tokenizer
(`scripts/share-html.mjs`: attribute order, both quote styles, multi-line tags, entity decoding)
that the generator does not use, so one bug cannot hide in both.

Catalog rules, applied before any path is written:

| Rule | Fails when |
|---|---|
| C1 | An id does not match `^[a-z0-9]+(?:-[a-z0-9]+)*$`, or is duplicated across the three catalogs. |
| C2 | `title` is missing, whitespace-only, longer than 70 characters, or contains `TODO`. `TODO` is never emitted as a social title. |
| C3 | The effective description is missing, whitespace-only, shorter than 50 or longer than 200 characters, or contains `TODO`. One documented exception: a scaffolded entry (`status: 'placeholder'`, blurb still the `TODO:` text from `scripts/new-showcase.mjs:127`) uses the site description, so `npm run new-demo` keeps building (`CONTRIBUTING.md:76-81`). A `shareDescription` that breaks the rule fails; it does not fall back. |
| C4 | `updatedAt` is not a valid `YYYY-MM-DD`. |

Built-output rules:

| Rule | Fails when |
|---|---|
| V1 | The directories under `dist/demo/` are not exactly the catalog ids (missing or extra), or a directory holds anything but `index.html`. |
| V2 | Any of these is absent, present twice, or not equal to the value expected **for that id**: `<title>`, `meta[name=description]`, `link[rel=canonical]`, both `hreflang` alternates, `og:type`, `og:site_name`, `og:url`, `og:title`, `og:description`, `og:locale`, `og:image`, `og:image:secure_url`, `og:image:type`, `og:image:width`, `og:image:height`, `og:image:alt`, `twitter:card`, `twitter:site`, `twitter:creator`. The image fields are compared with the id's own card, or with the six default values when the id is on the default image. |
| V3 | A demo page carries `twitter:title`, `twitter:description`, `twitter:image` or `twitter:image:alt`, or any `og:`/`twitter:` property outside the V2 list. |
| V4 | The JSON-LD does not parse, contains a `CollectionPage`, or its `WebPage` `url`/`name` differ from the canonical URL and title. |
| V5 | The block from `<title>` to `twitter:card` does not end within the first 16,384 bytes. |
| V6 | The fallback body's `h1` is not the title, or it has no link to `/`. |
| V7 | A referenced image is not in `dist/`; its decoded format (JPEG SOI/SOF, PNG IHDR) differs from the declared MIME type; its decoded size differs from the declared size; or a card is not exactly 1200×630 JPEG, exceeds 120,000 bytes, carries APP1/APP13 metadata, or has a file name whose hash is not the SHA-256 prefix of its bytes. |
| V8 | The card rules of the release gate (section 4). |
| V9 | The head tags of `dist/index.html` differ from those parsed from the source `index.html`, or the home `og:url` is not `https://img2threejs.io/`, or the home image is not `og-cover.png` with its real size. |
| V10 | The `<loc>` set of `dist/sitemap.xml` is not exactly the source sitemap's entries plus the 32 canonical URLs, each once. |
| V11 | The emitted `dist/demos.json` is not `schema: 1` with the 30 Three.js entries, each `url` in the hash form and each `shareUrl` the canonical URL. |

The PR-side scanner `scripts/check-showcase-safety.mjs` (changed-file routing at lines 161-167)
gets one new branch: a changed file under `public/og/` must be named `<id>.<hash>.jpg` and be
within the cap. `CONTRIBUTING.md` gains a short "Share card" paragraph and the `/demo/<id>/` URL.

## 7. Risks

| # | Risk | Mitigation |
|---|---|---|
| R1 | **Pages size.** The artifact is at 99.37% of the 1 GB check before this work. The share output fits (≈ 4.2 MB of 6.3 MB), but the next heavy demo fails the build with or without this feature. | 120,000-byte cap; one card per id; size check runs last and prints the margin. Owner decision on a budget plan (Q6). The limit is not changed. |
| R2 | Old hash links keep the default preview forever. | Non-goal; every link the site emits moves to the path form; a cold old link lands on the path. |
| R3 | Navigation regression: the matrix, Back/Forward, a page restored from the back/forward cache with a WebGL view. | Pure `planNavigation` with a unit test per row; e2e walks the matrix and checks the rendered surface and the head after every step (AC10, AC18). |
| R4 | QA scripts that load the plain hash URL (2.5). | Rows 5-6 keep in-document and flagged hash routes untouched; a cold plain hash is redirected and scripted waits survive it **[probe]**. `tests/eos-m6-lens-studio/browser.cjs` runs as a regression (AC16). The other scripts need CloakBrowser, which is not installed here, so they are **not run** in this plan; `benchmark-groot-streaming-t19.mjs` would include the redirect in its startup time and should be pointed at the path. |
| R5 | A document-relative URL somewhere in a demo resolves against `/demo/<id>/` instead of `/`. The shell's asset references are root-absolute; variables and the 32 demo folders were not traced. | e2e boots all 32 at their path and fails on a failed request, status ≥ 400, HTML served for a script/image/data request, or the route-load error screen (AC12). |
| R6 | A privately held or uncleared picture is published. | Render-only source; admission list; clean-build and no-network guards; default image for anything unclear; owner reviews the committed bytes (S1). No visible setting forces that review (2.3), so the gate is the owner merging, not `CODEOWNERS`. |
| R7 | GA rows split between `/demo/<id>` and `/demo/<id>/`; a redirected link counted twice. | `reportableLocation()` pinned by a unit test; a **leave** result reports nothing (AC8). |
| R8 | Cloudflare bot protection challenges a less common crawler (Zalo). | Post-deploy evidence (S2). If it happens the fix is a Cloudflare setting: owner-gated, not part of this work. |
| R9 | Local servers differ from Pages. `vite preview` answers `200 text/html` with the home shell for a missing `.jpg`, a slashless demo URL and an unknown id **[observed, 8.2]**. | HTTP and browser tests run on a strict static server that returns `301`/`404` like Pages (8.5); status alone is never the assertion. |
| R10 | A future fourth demo renderer is added to `main.ts` but not to `share-catalog.ts`. | e2e compares the archive's demo anchors with the generated pages (AC12). |
| R11 | The home↔viewer transition is a page load: no cross-fade, one more shell boot, `page_referrer` change. | Shell entry is 21 KB; stated to the owner (Q8). |
| R12 | A person edits the hash of an open tab to an old demo link (row 6) and then shares the address bar. | Accepted gap; the viewer still opens. Closing it would break the in-document contract the QA scripts use. |

**Deploy and hosting config: no change.** `deploy.yml`, `CNAME`, DNS and Cloudflare are not
touched; the generator runs inside the existing `npm run build`. Owner-gated files the
implementation does touch: `package.json`, `index.html`, `src/main.ts`, `src/router.ts`,
`src/scene.ts`.

## 8. Acceptance criteria and test plan

### 8.1 Baseline on the clean base

| Command | Exit | Note |
|---|---|---|
| `npm ci` | 0 | 70 packages |
| `npm run build` | 0 | `test:source` 9/9; `demos.json: 30 demos` |
| `node scripts/check-pages-size.mjs` | 0 | 993,702,117 B / 802 files on the finished artifact |
| `npm run check:donate && npm run check:iphone-duo && npm run check:tropical-island` | 0 / 0 / 0 | |
| `npm run test:demos-json` | 0 | 4/4 |
| `npm run test:skybound` | 0 | 53/53 |

Tests that exist today for this area: `scripts/check-donate-integrity.mjs:152-160` (donation page
canonical and `og:url`) and `scripts/demos-json.test.mjs` (`demos.json`). There are **no
per-demo card tests** and no test of the SPA shell's tags.

### 8.2 What was run for this revision (2026-12-14, base build, this machine)

```text
# vite preview is not a valid oracle: every one of these is a false green
GET /og/eos-m6-lens-studio.jpg      -> 200 text/html 11214B, body starts "<!doctype html>"
GET /demo/eos-m6-lens-studio/       -> og:url content="https://img2threejs.io/"
GET /demo/eos-m6-lens-studio        -> 200 (no redirect)
GET /demo/nope/                     -> 200 text/html

# a strict static server (python3 -m http.server over dist/) matches the Pages observations in 2.3
GET /living-room?quality=high       -> 301 Location: …/living-room/?quality=high
GET /living-room/index.html         -> 200 text/html
GET /demo/nope/                     -> 404
GET /og/eos-m6-lens-studio.jpg      -> 404

# browser driver that runs here: playwright-core outside the repo, system Chrome
$ npm install --prefix "$TOOLS" --no-save --ignore-scripts playwright-core@1.66.0   -> added 1 package
$ NODE_PATH="$TOOLS/node_modules" node launch.mjs      # createRequire(import.meta.url)('playwright-core')
launched 159.0.8154.58
$ node -e "require.resolve('playwright-core')"  (from the repo)   -> not resolvable; cloakbrowser: not resolvable

# Groot positive control on the base build, same driver
/#/demo/monster-tree   diagnostics.game present and loader gone at 117.4s
                       .groot-local-readiness[data-ready=true] at 159.5s
                       KeyW held 2.5s: actor (0,0,0) -> (-0.088,0,-0.096)
/demo/monster-tree/    no viewer, no game (base has no path route)
```

So the readiness signals of `scripts/test-groot-streaming.mjs:10-11` are reachable with this
driver, slowly; timeouts below are 180 s per wait.

### 8.3 Criteria

"On base" says what the test must do when pointed at a build of `8f79d4f` (protocol in 8.6):
**fail** for new behaviour, **pass** for an invariant that must not regress.

| # | Criterion | Test | Level | On base |
|---|---|---|---|---|
| AC1 | Every catalog demo has a page whose title, description, canonical, alternates, OG and Twitter values equal that demo's (V1-V6). | `check-share-pages.mjs` on the real build | integration | fail |
| AC2 | Each referenced image exists, decodes as its declared type and size; cards are 1200×630 JPEG ≤ 120,000 B with a matching content hash (V7). | same | integration | fail |
| AC3 | A demo without a card has its own text over the six default image values. | unit fixture with one such entry; and V2 on the real build | unit / integration | fail |
| AC4 | The home document is unchanged (V9). | `check-share-pages.mjs --only V9`; e2e reads the home head | integration | pass |
| AC5 | The check rejects, one fixture each: page A with B's valid title; page A with B's valid card; a stale `twitter:title`; a missing required tag; a duplicated tag; an unknown `og:` tag; whitespace-only title; `TODO` title; invalid `shareDescription`; missing page; extra page; HTML bytes named `.jpg`; wrong size; 120,001 bytes; hash mismatch; card for an id not in `cards`; id in both lists. It accepts a scaffolded `placeholder` entry. | `scripts/share-pages.test.mjs` | unit | fail |
| AC6 | Description shortening: ≤ 200, sentence or word boundary, override honoured, escaping of `"`, `&`, `<`; a second generator run is byte-identical, sitemap included; the catalog is the same with `import.meta.env.DEV` true and false. | `scripts/share-pages.test.mjs` | unit | fail |
| AC7 | `planNavigation` returns the matrix result for every row, `search` preserved, row 8 ends within one hop. | `tests/share/route.test.ts` | unit | fail |
| AC8 | GA location for a demo path is `…/demo/<id>` + `search`; for `/` routes it is byte-identical to today; a **leave** result carries no page view. | `tests/share/route.test.ts` | unit | fail |
| AC9 | Cold `/demo/<id>/` renders the viewer for one demo of each shell (generic Three.js, `man-robot-studio`, `coffee-house`, `eos-m6-lens-studio`). Cold `/#/demo/<id>` lands on `/demo/<id>/` with the viewer ready. In a fresh profile, with the entry script blocked so `main.ts` cannot dismiss anything, `/demo/<id>/` has no pending intro (`documentElement.dataset.intro` unset, `#intro-overlay` not shown). | `tests/share/e2e.mjs` | e2e | fail |
| AC10 | Navigation: `/demo/a/` → back link → `/` (workbench mounted) → card click → `/demo/b/` → Back → `/` → Back → `/demo/a/` → Forward → `/` → Forward → `/demo/b/`; also `/demo/a/index.html`, `/demo/a/?quality=low`, `/demo/a/#/faq`, `/demo/a/#/demo/b`, `/#/demo/nope`, `/#/x/<id>`, `/#/faq`, `/#pipeline`, reload on each. Each step asserts the URL and the rendered surface (viewer ready, or workbench mounted, or drawer open). | `tests/share/e2e.mjs` | e2e | fail |
| AC11 | `/#/demo/<id>?capture=1` and `/?capture=1#/demo/<id>` keep their URL byte-identical and render; a `location.hash = '#/demo/<id>'` set inside a live workbench document renders the viewer in the same document (a marker on `window` survives) with the URL untouched. | `tests/share/e2e.mjs --invariants` | e2e | pass |
| AC12 | All 32 demos boot from their path and reach readiness: Three.js viewer `window.__IMG2THREEJS_VIEWER__` set and no `.ldr`; robot studio header `data-state="ready"` (`robotStudio.ts:399-401,1113`); Pixi root `data-state="ready"` (`showcase.ts:174`); Lens Studio `#eos-m6-lens-studio[data-ready="yes"]`. The run fails on any failed same-origin request, status ≥ 400, an HTML body for a non-document request, a page error, or the route-load error screen (`src/main.ts:91-98`); an empty error log alone is not success. The archive's demo anchors equal the generated pages. | `tests/share/e2e.mjs --all` | e2e | fail |
| AC13 | **Groot.** Cold `/demo/monster-tree/` and cold `/#/demo/monster-tree` (ending on the path) both reach `sculptRuntime.diagnostics.game`, `.groot-local-readiness[data-ready=true]`, a visible HUD, and the actor moves while `KeyW` is held. So does `location.hash = '#/demo/monster-tree'` set inside a live workbench document. The workbench at `/#/x/monster-tree` has the model and no `diagnostics.game`. | `tests/share/e2e.mjs --groot` | e2e | the two cold cases: fail; the in-document hash and workbench cases: pass |
| AC14 | Native anchors: every archive card, latest tile and the CTA has `href` = `<origin>/demo/<id>/` for its own id; a modifier-click opens that URL in a new page; the copy control writes the same string as the CTA's `href`; clicking a card is not logged as an outbound link. | `tests/share/e2e.mjs` with clipboard permission | e2e | fail |
| AC15 | A client that runs no JavaScript gets the right document: for each of the 32 ids and four user agents, `GET /demo/<id>` without following → `301` with `Location` exactly `/demo/<id>/` (query kept); `GET /demo/<id>/` → `200 text/html`; the parsed head equals the expected values, description included; `GET /demo/nope/` → `404`; the referenced image, fetched at its local path, has the declared content type and decodes to the declared format and size (PNG default vs JPEG card). | `tests/share/http.test.mjs` | integration | fail |
| AC16 | Existing behaviour holds. | `npm run build`; the three `check:*`; `npm run test:demos-json`; `npm run test:skybound`; `tests/eos-m6-lens-studio/browser.cjs` (selector edit only) | regression | pass |
| AC17 | Emitted `dist/sitemap.xml` and `dist/demos.json` (V10, V11). | `check-share-pages.mjs`; added case in `scripts/demos-json.test.mjs` | integration / unit | fail |
| AC18 | Head identity: after every step of AC10, `document.title`, `link[rel=canonical]`, `og:url`, `og:title`, `og:image` and the JSON-LD page `url` in the live DOM belong to the URL in the address bar. | `tests/share/e2e.mjs` | e2e | fail |
| AC19 | Card release gate: `custom + approved default = all 32`. | `node scripts/check-share-pages.mjs dist --release` | integration | fail |
| AC20 | The card script refuses an id outside the catalog, an id not in `cards`, a dirty tree, and aborts on a request that is not loopback (capture) or `file:` (compose). | `scripts/share-pages.test.mjs` for admission; `tests/share/e2e.mjs --cards` with a fixture page that requests an external URL | unit / e2e | fail |
| AC21 | Cards look right: subject framed, no UI chrome, no reference or private material; every id accounted for. | owner reviews `.render-review/og-sheet.html` built from the committed files | visual | n/a |
| AC22 | Launch evidence on the real clients (S2). | post-deploy, by the owner | manual | n/a |

New scripts in `package.json`:

```json
"build:share-pages": "node --import tsx scripts/share-pages.mjs dist",
"check:share-pages": "node --import tsx scripts/check-share-pages.mjs dist",
"test:share": "node --import tsx --test scripts/share-pages.test.mjs tests/share/route.test.ts",
"test:share:http": "node --import tsx --test tests/share/http.test.mjs",
"og:demo": "node --import tsx scripts/make-og-demo.mjs",
"postbuild": "npm run check:tropical-island -- --dist && npm run test:source && npm run build:demos-json && npm run build:share-pages && npm run check:share-pages && npm run test:share && npm run test:share:http && node scripts/check-pages-size.mjs"
```

`check-pages-size` stays last. No publishing command (`publish:source`) is part of local QA.

### 8.4 HTTP check without a browser (AC15)

`tests/share/http.test.mjs` starts the strict server in-process on `127.0.0.1` port `0`, reads
the bound port from `server.address()`, and closes the server in `after()`. No port parsing, no
PID file, no shared `/tmp` path. User agents: `facebookexternalhit/1.1`, `Twitterbot/1.0`,
`Slackbot-LinkExpanding 1.0`, `Discordbot/2.0`. It asserts parsed values, never a status code
alone, because a fallback server answers `200` for everything (8.2). It says nothing about what a
client displays.

### 8.5 Strict static server and browser driver

`tests/share/pages-server.mjs` (Node `http`, no dependency) serves a directory the way Pages
does: a directory serves its `index.html`; a directory requested without the slash answers `301`
to the slash form with the query kept; anything else missing answers `404`; no SPA fallback;
content type by extension. Its own test pins the three production observations in 2.3. It
exports `startPagesServer(dir)` → `{ origin, close }` and, run as a CLI, writes the origin to
`--origin-file` only after `listening`.

`tests/share/e2e.mjs` loads the driver with `createRequire(import.meta.url)('playwright-core')`
and launches Chrome with the options of `tests/eos-m6-lens-studio/driver.cjs:8-23`. It starts its
own strict server in-process, closes it and the browser in `finally`, and accepts
`--dist <dir>` to test another build.

```bash
TOOLS="${TOOLS:-$HOME/.cache/img2threejs-e2e}"     # outside the repo; nothing is added to package.json
npm install --prefix "$TOOLS" --no-save --ignore-scripts --no-audit --no-fund playwright-core@1.66.0
npm run build                                       # includes check:share-pages, test:share, test:share:http
node --import tsx scripts/check-share-pages.mjs dist --release                 # AC19
NODE_PATH="$TOOLS/node_modules" node tests/share/e2e.mjs                       # AC9-AC11, AC14, AC18
NODE_PATH="$TOOLS/node_modules" node tests/share/e2e.mjs --groot               # AC13 (allow 6 minutes)
NODE_PATH="$TOOLS/node_modules" node tests/share/e2e.mjs --all                 # AC12, all 32
NODE_PATH="$TOOLS/node_modules" node tests/share/e2e.mjs --cards               # AC20

# existing Lens Studio suite against the same build (AC16); the server is owned by this shell
RUN=$(mktemp -d)
node tests/share/pages-server.mjs dist --origin-file "$RUN/origin" & SERVER=$!
trap 'kill "$SERVER"' EXIT
until [ -s "$RUN/origin" ]; do kill -0 "$SERVER" || exit 1; sleep 0.1; done
NODE_PATH="$TOOLS/node_modules" node tests/eos-m6-lens-studio/browser.cjs "$(cat "$RUN/origin")/"
```

CloakBrowser is not installed on this machine (`~/cloakbrowser-e2e/node_modules/cloakbrowser` is
absent) and is not used by this plan. The repo scripts that require it (2.5) are out of this
plan's evidence (R4).

### 8.6 Red/green protocol

Keep a base build before the first code change. The worktree's current `dist/` is one: it was
built at `922b259`, which differs from `8f79d4f` by this document only.

```bash
RUN=$(mktemp -d); cp -cR dist "$RUN/base-dist"      # APFS clone; plain cp -R elsewhere
```

After implementing, run the browser and HTTP tests against it with `--dist "$RUN/base-dist"`
(`SHARE_DIST` for the `node --test` file). Every row marked **fail** in 8.3 must fail there, and
every row marked **pass** must pass. A test that passes on both builds while marked **fail**
proves nothing and must be fixed. The invariant tests (`--invariants`, AC4, AC16) depend only on
built output and the DOM, so they run unchanged against the base build.

### 8.7 After deploy

Once, by the owner: the slashless redirect on production
(`curl -sI https://img2threejs.io/demo/eos-m6-lens-studio`) and the client evidence chosen in S2.
These are results on public URLs; nothing on localhost stands in for them.

## 9. Implementation order

1. `src/share.ts`, `src/share-catalog.ts`, router, `main.ts`, `index.html`, `analytics.ts`,
   `Viewer.surface` and the Groot guard, back links, with `tests/share/route.test.ts`.
2. `share-pages.mjs`, `share-html.mjs`, `check-share-pages.mjs`, `pages-server.mjs`, unit and
   HTTP tests, `package.json`. Every demo has a correct page on the default image. This stage is
   **not** complete for the feature: `--release` fails until stage 4.
3. Anchors, copy control, click rule, `demos.json` `shareUrl`, Lens Studio selector, docs, e2e.
4. `make-og-demo.mjs`, template, `scripts/share-cards.json` filled from the owner's answers (S1),
   cards for every cleared id, safety-scanner rule, contact sheet, `--release` green.

## 10. Open questions for the owner

Each has a recommended default; the design above is written to the defaults. Answer with the
letter, or "defaults".

| # | Question | Choices (default first) |
|---|---|---|
| Q1 | A demo has no cleared card. What does its link show? | **(a)** its own title and description over the default image, and it is listed at launch; (b) the whole default card. |
| Q2 | `demos.json` | **(a)** keep `url` (hash form) and `schema: 1`, add `shareUrl`, stay at the 30 Three.js entries; (b) switch `url` to the path under `schema: 2`. |
| Q3 | Workbench links `#/x/<id>` | **(a)** stay on the default card; the CTA and the copy control give the exhibit's canonical viewer link; (b) give `#/x/<id>` its own crawlable pages (new design). |
| Q4 | The seven standalone experiences | **(a)** separate follow-up on their existing paths; this work is the 32 catalog viewers; (b) include them now. |
| Q5 | A mistyped `/demo/<id>/` | **(a)** a real HTTP 404 (a branded static 404 page can follow later); (b) `public/404.html` that boots the app. Old unknown *hash* ids keep landing on home either way. |
| Q6 | Card size against the Pages budget (6,297,883 B left) | **(a)** hard cap of 120,000 B per card, margin printed on every build, and a separate budget plan before the next heavy demo; (b) another cap. |
| Q7 | Card style | **(a)** clean, centred render with no text baked in (clients show the title themselves); (b) render plus a small wordmark (font file committed, no web font). |
| Q8 | Going between home and a viewer becomes an ordinary page load (no cross-fade; viewer `page_referrer` becomes the document referrer). | **(a)** accept; (b) keep it in one document, which needs click interception and client-side head rewriting (about one more day, more risk). |

Two sign-offs the implementation cannot proceed without:

| # | Sign-off | Recommended default |
|---|---|---|
| S1 | **Who approves each image source for redistribution, and which ids are cleared?** | The repository owner, alone, per id, recorded in `scripts/share-cards.json`. Cleared = a render of a procedural Three.js demo the owner is content to publish. Anything unlisted, unclear, or showing source artwork (`coffee-house`) → default image. The owner personally merges any change to `public/og/` or that file; no repository setting is changed. |
| S2 | **Which client-observable results count as launch evidence?** | For three public URLs (one demo with a card, `eos-m6-lens-studio`, one demo on the default image) plus home: Facebook Sharing Debugger, X composer, a Slack paste, a Discord paste, Zalo debugger and paste, an iMessage. Pass = the right demo is recognisable from the fields that client shows (iMessage: title and image). Choices: **(a)** all six; (b) a named subset. |

## 11. Review response

Review: `item-321-design-review/review.md` (OpenAI GPT-6.2 Astra) on `922b259`, verdict SEND
BACK. Each finding was checked against the repo before the design changed. **All findings were
confirmed; none is rebutted.** Three points are adopted in a different form than suggested and
are marked "differs".

| Finding | Verified by | Outcome |
|---|---|---|
| **B1** Groot game disabled by canonicalisation | `createMonsterTreeModel.ts:151` reads `location.hash`; `scene.ts:201-204` mounts once per object. Base control run: game at the hash URL, none at the path (8.2). | **Fixed.** `Viewer.surface` decides (section 3); AC13 covers cold path, redirected legacy link, in-document hash, and the workbench negative. |
| **B2** Image provenance | `.gitignore:15-17`; `CODEOWNERS:9-11`; `pixi-demo.ts:47-53`; `og-cover.template.html:5-7` loads Google Fonts. Added: no visible rule enforces code-owner review on `main` (2.3). | **Fixed.** Render surface only, clean build, admission list, no network, no text or web font, `--from-reference` removed, default image for anything unclear (section 4); S1. |
| **M1** Anchors publish hash links | `workbench.ts:323,333,348,472,506,932`; `exhibit.ts:16`; `content.ts:286`; click rule `workbench.ts:2008`. | **Fixed.** Plain path anchors, in-site click rule, Lens selector (section 3, AC14). **Differs:** no copy control on the four viewer shells, because their address bar is the canonical URL; one control in the workbench. Rows 5-6 are stated as the exceptions. |
| **M2** Navigation identity and head | Live `…/living-room/index.html` → 200; `demo.ts:56-60`; `router.ts:67-71`; title writers `index.ts:9-33`, `showcase.ts:60-61,119-120`; JSON-LD `index.html:122-130`. | **Fixed** by taking the review's first option: real document navigation at the home/viewer boundary, so heads are static and always right (section 3, AC10, AC18). `index.html`, `search`, unknown ids, home = `/`, non-route fragments and both history directions are in the matrix. **Differs:** there is no route de-duplication to fix, because there is no `popstate` listener. |
| **M3** Checker validates values | `registry.ts:4,116-119`; `pixi/registry.ts:4-6`; `new-showcase.mjs:127`; `CONTRIBUTING.md:76-81`. | **Fixed.** C1-C4 before paths; V1-V11 on parsed built files against the catalog; fixtures for swapped title, swapped image, stale Twitter tag, missing and duplicate tags; `shareDescription?` on the existing types; idempotent sitemap (section 6, AC5-AC6). |
| **M4** Image release gate | `og-cover.png` → `max-age=14400`, `cf-cache-status: HIT`; HTML `DYNAMIC` (2.3). | **Fixed.** Three-way partition, `--release` (AC19), content-hashed image URL, one file per id, sheet from committed bytes, no purge, no setting change (section 4). |
| **M5** Runnable, falsifiable tests | Reproduced the false greens; installed and launched the out-of-repo driver; ran the Groot control to readiness and input (8.2). | **Fixed.** Strict in-process server, parsed-value assertions, decoded images, "on base" column and red/green protocol, `playwright-core` via `NODE_PATH` with nothing added to `package.json` (8.3-8.6). |
| Minor: byte headroom | `node scripts/check-pages-size.mjs` → 993,702,117 B / 802 files. | **Fixed** (2.2, section 4): 6,297,883 B. |
| Minor: 120,000-byte cap | n/a | **Fixed**: stated in bytes throughout. |
| Minor: donate page has OG | `donate.html:16-29`; `check-donate-integrity.mjs:152-160`. | **Fixed** (2.1, 2.5, 8.1). |
| Minor: aspect ratios | `sips` over the 32 references (2.4). | **Fixed**: 2560×1440 and 1200×675 are both 16:9; 995×630 is 1.58. |
| Minor: "A is the only option" | Comparison table. | **Fixed**: A and B both qualify; A has the smaller blast radius. |
| Minor: `literalText` | `demos-json.mjs:21-30`; `demos-json.test.mjs:29-33`. | **Fixed** (2.5). |
| Minor: production-mode SSR | `tests/source-download.test.ts:35-48`; the same options loaded all three catalogs here (2.4). | **Fixed** (generator, AC6). |
| Client table, Q1-Q7 answers | Links in section 3. | **Adopted** as the client contract and as recommended defaults (section 10). |

Found while verifying, not in the review:

- Revision 0 claimed the QA scripts load `#/demo/<id>?capture=1` and cited
  `scripts/qa-export-matrix.mjs:427`. That line loads the plain hash, as do a dozen other scripts,
  and one script needs the hash route change to stay in the same document (2.5). This is why only
  a **cold** legacy link is redirected and rows 5-6 exist.
- Nothing visible enforces code-owner review on `main` (2.3), so the owner's review of cards is a
  practice, not a control. S1 states it; no setting is changed.

Not established in this revision: what the six clients display; whether the Cloudflare zone has
cache overrides; the QA scripts that need CloakBrowser.

NanoBrain (`http://localhost:3101/mcp`, workspace `img2threejs-showcase`) refused the connection
again on 2026-12-14; no recalled history was used.
