# Dynamic OpenGraph per showcase demo

Status: design, not implemented. Base `8f79d4fe6bfe1af02e44bff94e25b62f629b6111` (`origin/main`, 2026-12-14).
Revision 2 (2026-12-14) answers the second independent review, of revision 1 (`5958719`).
Revision 1 answered the review of revision 0 (`922b259`). The outcome per finding is in
section 11.

Evidence labels used below: **[observed]** = read from the repo or measured in this session,
**[probe]** = result of a throwaway run outside the repo (`/tmp`), **[unverified]** = not
established here; the test plan or the owner must confirm it.

## 1. Goal, non-goals, files in scope

### Goal

The page behind a demo link serves that demo's own title, description and image, so the link
pasted into Slack, Facebook, X, Discord, Zalo or iMessage can show them. Which of those fields a
client displays is the client's choice (section 3, "What each client can be promised"). The home
page keeps the current default card.

"That demo's image" means a card made from the demo's own render, when the owner has recorded
that this exact picture may be redistributed. Every other demo serves its own title and
description over the default image; each such demo is listed with a reason and approved by the
owner (section 4, sign-off S1).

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
- Publishing any reference photo, supplied or private. Cards are made from the render only, and
  only from a render the owner has cleared (section 4).
- Any change to repository policy, Cloudflare settings or cache purging.

### Files in scope for the implementation

| File | Change |
|---|---|
| `src/share.ts` (new) | Pure helpers, no `import.meta.env`: `demoPath(id, base)`, `planNavigation`, `reportablePath`, `shareDescription`. |
| `src/share-catalog.ts` (new) | The one union of the three catalogs as `ShareEntry[]`, plus `hasDemo(id)`. |
| `src/router.ts`, `src/main.ts` | Demo route addressable by path; `planNavigation` applied before the first render and on `hashchange`; fallback links rooted at `BASE`. |
| `src/scene.ts`, `src/pages/demo.ts`, `src/pages/workbench.ts` | `ViewerOptions.surface?: 'viewer' \| 'workbench'`, default `'workbench'`; both pages pass it explicitly. |
| `src/demos/monster-tree/createMonsterTreeModel.ts` | Game decision reads `viewer.surface`, not `location.hash` (B1). |
| `scripts/source-package/index.template` | `mountShowcase` supplies `surface: 'viewer'`. Its signature does not change; `example.template` and `scripts/source-archives.mjs` are not edited and are covered by the new ZIP test (R2-1). |
| `scripts/test-groot-streaming-ownership.mjs` | Line 71 passes `{surface:'workbench'}` explicitly. |
| `tests/share/source-zip.test.mjs` (new) | Generates generic source ZIPs in memory, extracts them to a temp directory and typechecks them. Publishes nothing. |
| `src/pages/workbench.ts`, `src/eos-m6-lens-studio/exhibit.ts`, `src/content.ts` | Demo anchors emit the canonical path; in-site click rule; one copy-link control. |
| `src/pages/demo.ts`, `src/pages/pixi-demo.ts`, `src/pages/robotStudio.ts`, `src/eos-m6-lens-studio/markup.ts` | Back links point at `BASE`, not `#/`. The three non-generic shells put `data-demo-id` on their route root; `demo.ts` adds a `prewarm` state to the QA part manifest (R2-7). |
| `src/eos-m6-lens-studio/index.ts`, `src/pixi/showcase.ts` | The document-title string each one writes becomes an exported value shared with the generator (R2-3). |
| `src/analytics.ts`, `src/main.ts` | `reportableLocation()` keeps reporting `/demo/<id>` (no new GA rows); one page view when a document is restored from the back/forward cache (R2-3). |
| `src/demos/registry.ts`, `src/pixi/registry.ts` | `shareDescription?: string` on the existing entry types. |
| `index.html` | Markers around the per-page head block (canonical through JSON-LD) and the fallback body; intro bootstrap reads the path. |
| `scripts/share-pages.mjs` (new) | Generator: `dist/demo/<id>/index.html`, `dist/sitemap.xml`. |
| `scripts/check-share-pages.mjs`, `scripts/share-html.mjs` (new) | Build-failing check over `dist/`; strict head tokenizer used only by the check. |
| `scripts/share-cards.json` (new) | Owner-held record: approval of the default image, each cleared card with its rights and SHA-256, each default-image id with its reason. |
| `scripts/share-home-baseline.json` (new) | Pinned social/SEO values of the home document and the default image's SHA-256 and size (R2-5). |
| `scripts/check-pages-size.mjs` | Also prints the remaining margin in bytes (R2-8). |
| `scripts/make-og-demo.mjs`, `scripts/og-demo.template.html` (new) | Offline 1200×630 card generator. |
| `public/og/<id>.<hash>.jpg` (new) | Committed cards. |
| `tests/share/pages-server.mjs`, `tests/share/route.test.ts`, `tests/share/http.test.mjs`, `tests/share/e2e.mjs`, `scripts/share-pages.test.mjs` (new) | Strict static server and tests. |
| `tests/eos-m6-lens-studio/browser.cjs` | `archive()` split into a cross-document navigation test and an in-document teardown test (R2-2). |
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
- **`Viewer` is also a shipped API.** `scripts/source-archives.mjs:70-76,238-239` writes
  `scripts/source-package/index.template` as `src/index.ts` into every non-robot source ZIP,
  together with `src/scene.ts`. The template re-exports `Viewer` and `ViewerOptions` (lines 5-6)
  and constructs a `Viewer` in `mountShowcase(host, options: ViewerOptions = {})` (lines 42-56);
  `example.template:4` calls `mountShowcase(host)` with no options. `tsconfig.json` includes only
  `src`, so the gallery's `tsc` never compiles the template. The robot package has its own entry
  (`robot-index.template`) that does not use `Viewer`.
  `scripts/test-groot-streaming-ownership.mjs:71` calls `new Viewer(host)` from JavaScript.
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
  client-side head rewriting, because each document's head is static. The one script that writes
  to it, the Lens Studio and Pixi title write, writes the value that is already there ("Head of a
  demo document").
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
| 8 | a demo path, id known, with a route hash | the first matching case in the table below | new |
| 9 | a demo path with an unknown id | leave → `/` + `search`, hash dropped | reachable only on servers with an SPA fallback; Pages returns `404` first |
| 10 | `hashchange` while on a demo path | rows 7-8 again | new |

Row 8, for a document at the path of a known id `a`. Cases are tried in this order and the first
match decides. Every case keeps `search`, none drops a hash query, and each ends after at most
one hop.

| Case | Hash | Result | Example → destination |
|---|---|---|---|
| 8.1 | `#/demo/a`, no hash query | tidy: drop the hash | `/demo/a/?quality=low#/demo/a` → `/demo/a/?quality=low` |
| 8.2 | `#/demo/a?…` (same id, hash query) | render `a` in place, address byte-identical | `/demo/a/#/demo/a?capture=1` stays as it is; the flag stays where `src/capture-run.ts:14` and `src/pages/demo.ts:375` read it |
| 8.3 | `#/` | leave → `/` + `search` | `/demo/a/?analytics=off#/` → `/?analytics=off` |
| 8.4 | `#/demo/b`, `b` ≠ `a`, no hash query, not a capture run, `b` known | leave → `/demo/b/` + `search` | `/demo/a/?quality=low#/demo/b` → `/demo/b/?quality=low` |
| 8.5 | as 8.4, `b` unknown | leave → `/` + `search` | `/demo/a/#/demo/nope` → `/` |
| 8.6 | anything else: `#/x/…`, a drawer, `#/demo/b?…`, or `#/demo/b` on a capture run | leave → `/` + `search` + `hash`, hash byte-identical; `/` then renders it in place by row 2 or row 5 | `/demo/a/#/demo/b?capture=1` → `/#/demo/b?capture=1`; `/demo/a/?capture=1#/demo/b` → `/?capture=1#/demo/b`; `/demo/a/#/faq` → `/#/faq` |

"Capture run" is `isCaptureRun()` (`src/capture-run.ts:12-17`): a capture flag in the hash query
or in `search`. A capture flag in `search` with no route hash is row 7: `/demo/a/?capture=1`
renders `a` as a capture run.

Notes on the matrix:

- `location.search` is preserved in every row. `?quality=` (`src/pages/demo.ts:742-746`),
  `?sdf=0` (`src/demos/girl-character-3/createGirlCharacter3Model.ts:507`), `?capture=1`
  (`src/pages/demo.ts:375-376`) and `?analytics=off` are read from the real query string and work
  at `/demo/<id>/?…`.
- `hasDemo` comes from `src/share-catalog.ts`. Membership is checked wherever the result depends
  on it: rows 3-4, and every row on a demo path (7-10, both the path id and a `#/demo/<other>`
  id). The module is imported dynamically in exactly those states, a cold plain `#/demo/<id>` on
  `/` and any demo path; rows 1, 2, 5 and 6 never load it, so the home shell entry does not grow.
  That chunk is the one the viewer needs anyway (2.2). An id is never turned into a path that has
  no file.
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

The decision moves to where the fact is known. `ViewerOptions` (`src/scene.ts:6`) gains
`surface?: 'viewer' | 'workbench'`, and `Viewer` exposes `surface` read-only. `'viewer'` is a
full-stage dedicated view that may take keyboard input and add a HUD; `'workbench'` is an
embedded preview that must not. The guard becomes
`if (disposed || viewer.surface !== 'viewer') return disposeModel;`.

The field is **optional and defaults to `'workbench'`**. Revision 1 made it required. That
breaks the shipped source package (2.5), which the gallery's `tsc` does not compile **[probe]**:

```text
$ node zip.mjs <repo> <tmp> bmx-endurance          # createSourceArchive → unzip → tsc -p <tmp>
bmx-endurance: zip 280867 B, 14 files, entry src/index.ts
tsc -p <extracted>: 0 diagnostics, exit 0                       # base
src/index.ts(42,56): error TS2741: Property 'surface' is missing in type '{}' but required in type 'ViewerOptions'.
tsc exit 2                                                      # required field, template unchanged
tsc exit 0                                                      # optional field, facade passes 'viewer'
```

A required field also makes `new Viewer(host)` in the ownership harness throw at run time. The
default is the side that cannot capture a host page's keyboard.

| Call site | Surface |
|---|---|
| `src/pages/demo.ts:469` | `'viewer'`, explicit |
| `src/pages/workbench.ts:1024` | `'workbench'`, explicit |
| `scripts/source-package/index.template:44`, inside `mountShowcase` | `surface: 'viewer'`, written before `...options` so a consumer can pass `{ surface: 'workbench' }` to embed. The signature stays `mountShowcase(host, options: ViewerOptions = {})`; `mountShowcase(host)` in `example.template:4` compiles and runs unchanged. |
| `scripts/test-groot-streaming-ownership.mjs:71` (empty preview) | `new Viewer(host,{surface:'workbench'})`, explicit |
| A package consumer's own `new Viewer(host)` | default `'workbench'`: no keyboard capture in someone else's page |
| Robot package (`robot-index.template`) | does not use `Viewer`; unchanged |

One visible consequence, in the Groot package only. Today its example page never starts the
game, because the guard compares the URL hash with the gallery's route. With `mountShowcase`
supplying `'viewer'`, the package's full-page example starts the game, which is what the facade
documents ("Complete browser stage with the original camera, lighting, tickers and interaction
hooks", `index.template:41`). The HUD carries its own styles
(`src/demos/monster-tree/grootGame.ts:83-170`) and needs no gallery CSS. The Groot package
typechecks on base (0 diagnostics, 25,325,142 B, 80 files) **[probe]**; its example was not run in
a browser here **[unverified]**.

Because the field is optional, a call site that forgets it compiles. It fails on the safe side
(no game, no input), and AC13 checks both gallery call sites by behaviour.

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
- `tests/eos-m6-lens-studio/browser.cjs` needs more than a selector edit. Its `archive()` test
  (lines 43-80) takes a WebGL handle inside the Lens view (line 63), goes Back, and evaluates that
  handle in the workbench (line 69). With a page load between the two, the driver rejects it:
  `JSHandles can be evaluated only in the context they were created!` **[reviewer probe, same
  driver]**. The test is split in two; the leak assertion is kept:
  - **`archiveNavigation`** (cross-document). The card is located by
    `.archive-card[data-archive-id="eos-m6-lens-studio"]` (the attribute exists at
    `src/pages/workbench.ts:348`). Click → Lens ready at `/demo/eos-m6-lens-studio/`, one
    assembly request, Lens title, no iframe. Back → the home document: card attached,
    `#eos-m6-lens-studio` absent, home title. Forward → Lens ready again. `.brand` → home; the
    palette → Lens ready. Every locator is created in the document it is used in; no handle
    crosses a navigation.
  - **`teardown`** (one document). Open `/`, put a marker on `window`, set
    `location.hash = '#/demo/eos-m6-lens-studio'` (row 6), wait for ready, take the `webgl2`
    handle, set `location.hash = '#/'`. In the same realm, `context.isContextLost()` on that
    handle must become true, the host must be gone, and the marker must still be there
    (`src/eos-m6-lens-studio/stage.ts:89-95` forces the loss on dispose). An exception is never
    accepted as proof of disposal.
  - The interrupted-load and retry tests keep their assertions. Their cold plain-hash loads
    (lines 120, 238) now land on the path by row 3.
- Legacy hash URLs keep working (rows 3-6).

#### Head of a demo document (M2)

- The `share:head` marker region in `index.html` covers lines 61-148: canonical, `hreflang`
  alternates, `og:*`, `twitter:*` **and the JSON-LD block**. `<title>` and
  `meta[name=description]` are replaced by tag.
- JSON-LD on a demo page keeps the site-level `WebSite` and `SoftwareSourceCode` nodes unchanged
  and replaces the home-only `CollectionPage` (`index.html:122-130`) with a `WebPage` whose `url`
  is the demo's canonical URL, `name` its title, `description` its share description and
  `isPartOf` the `WebSite`.
- **Static title = live title.** Two renderers write `document.title` while mounted and restore
  the previous value on teardown: Lens Studio writes `lensStudio.title + ' · img2threejs'`
  (`src/eos-m6-lens-studio/index.ts:10,33`) and Pixi writes `` `${metadata.title} — PixiJS
  Showcase` `` (`src/pixi/showcase.ts:61`). Neither equals the generic
  `{title} — img2threejs`. Each of those two strings becomes one exported value that both the
  renderer and `share-catalog.ts` use (`documentTitle` on `ShareEntry`); the generator writes
  `entry.documentTitle ?? title + ' — img2threejs'`. Expected `<title>` today:

  | Document | `<title>`, static and live |
  |---|---|
  | `/demo/eos-m6-lens-studio/` | `Canon EOS M6 · Lens Studio · img2threejs` |
  | `/demo/coffee-house/` | `Moonlight Cafe — PixiJS Showcase` |
  | any other `/demo/<id>/` | `{title} — img2threejs` |
  | `/` showing a demo in place (rows 5-6) | Lens and Pixi: the two strings above; other shells: the home title. As today. |

  On a demo document the renderer's write is therefore a no-op and the restored value is the
  same string. The generic Three.js viewer and the robot studio do not write the title
  **[observed, `rg "document\.title" src`]**. `og:title` stays the demo title alone.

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
- **Restored documents.** Page views are sent by hand on mount and on `hashchange`
  (`src/main.ts:127-129,237-243`); GA's automatic page view is off (`src/analytics.ts:218`). A
  document restored from the back/forward cache does neither. Both document kinds are eligible in
  Chrome on the base build **[probe, 8.2]**: after Back, the same document returns with
  `pageshow.persisted = true` and no new `page_view`. Once home ↔ viewer is a page load, that is
  the ordinary Back path. `main.ts` adds one `pageshow` listener: when `event.persisted` is true
  it calls `reportRouteView(currentRoute())` once. Nothing is remounted. That page view carries
  no `page_referrer`, because a history restore has none and the in-memory previous location
  would name the document itself. A fresh load is unchanged: one page view on mount.
  `docs/ANALYTICS.md` records both.
- The viewer's panel preference is module state (`src/pages/demo.ts:39-43`). It survives a
  restored document and resets on a fresh one. Accepted, stated in Q8.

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
- Per page: `<title>` (the document title above), description, self canonical and `hreflang`,
  `og:type`, `og:site_name`, `og:url`, `og:title` (the demo title alone), `og:description`, the
  image block (section 4), `og:locale`, `twitter:card`, `twitter:site`, `twitter:creator`, the
  JSON-LD above. The fallback body gets the demo's `h1`, description and a link to `/`.
- Two encodings, never mixed. Text and attribute values are HTML-escaped (`&`, `<`, `>`, `"`).
  JSON-LD is not HTML text: it is `JSON.stringify` of the graph, with `<`, `>`, `&`, U+2028 and
  U+2029 then written as `\uXXXX`, so the script cannot be closed early and holds no entity. A
  title `A & B` is `A &amp; B` in `<title>` and `A \u0026 B` in JSON-LD; both read back as
  `A & B`.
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

### Source: the render, and only a cleared render

A card is a picture of **the demo's ready render surface**, taken from a production build. No
other source is designed. Revision 0's `--from-reference` mode is removed: a file being reachable
under `public/` is not permission to redistribute it on a new channel, `.gitignore:15-17`
reserves ignored local material under `public/`, and submitted references are ownerless
(`.github/CODEOWNERS:10`). If the owner later approves one specific source that is not a render,
that is a design change with its own review, not a flag.

"Render" says where the picture comes from. It does not say the picture may be redistributed.
Two facts in the repo show the difference **[observed]**:

- Lens Studio opens on the 180 mm macro (`src/eos-m6-lens-studio/motion.ts:69-70`,
  `markup.ts:48`). `src/eos-m6-lens-studio/CREDITS.md:27-31` puts "the adapted macro artwork and
  its renderings" under CC BY-SA 3.0 and says "Preserve this attribution with copies, including
  the gallery preview"; the gallery says the same at `src/content.ts:289-293`. No client is known
  to show attribution next to an `og:image`.
- "Procedural" is not a provenance class. `src/demos/leesin/buildSourceMeshes.ts:66-92` decodes
  source texture bytes into the materials it draws, with no network request. Twelve more demos
  draw file or embedded images (S1 table, section 10).

| Case | Image |
|---|---|
| Id is in `cards` with a recorded SHA-256, and the committed file has that hash | that card |
| The render is under a licence or attribution condition (the Lens macro) | default image. A card would need the owner to record the licence and how the shared image carries the attribution (`rights: "licensed"`, `terms`). Not proposed for launch. |
| The render draws image bytes whose origin and rights the repo does not record: textures, projections, atlases, embedded images, and the Pixi study `coffee-house` (`README.md:228,382`) | default image until the owner records rights for that id |
| Unknown, unclear, or not yet decided | default image |
| A reference photo, supplied or private | never. This is not an exception the owner is offered. |
| Not in the production catalog (`robin-nami-sunny`, any dev-only entry) | no page, no image; capture refuses the id |

`scripts/share-cards.json` is the owner's record, outside the ownerless contribution surface:

```json
{
  "fallback": { "file": "og-cover.png", "sha256": "<64 hex>", "approved": "YYYY-MM-DD" },
  "cards": {
    "<id>": { "rights": "own-render", "approved": "YYYY-MM-DD",
              "file": "<id>.<hash>.jpg", "sha256": "<64 hex>" }
  },
  "defaultImage": { "<id>": "<reason>" }
}
```

- `rights` is `"own-render"` (the owner states that this picture carries no third-party licence
  condition) or `"licensed"`, which also needs `terms`: the licence or permission, and how the
  attribution travels with the image.
- The approval is for bytes. A `cards` entry without `file` and `sha256` only allows the card to
  be generated; the id stays on the default image, listed as unapproved. After the owner has
  looked at the final JPEG, its name and SHA-256 are recorded. A re-render has new bytes and needs
  a new record.
- `fallback`: the default image is itself a render. `public/og-cover.png` shows the AWP | Medusa
  model with baked text ("SHOWN: AWP | MEDUSA") and has been the home card since `ca46b13`
  (2026-08-24) **[observed, viewed]**. `awp-medusa-v2` draws projection images
  (`awpMedusaV2Core.ts:1795,1851`). Serving that picture on every default-image demo page is a
  wider use than the home card, so the owner approves it once, by hash (S1). Without that record
  `--release` fails.

### How a card is made (`scripts/make-og-demo.mjs <id>|--all`)

Offline, on the owner's or a maintainer's machine, never in CI. Three reasons, as before:
`scripts/make-og-cover.mjs:9-13` keeps the browser toolchain out of `devDependencies` so the
Pages deploy does not download a browser; the Actions runner has no GPU and several demos stream
tens of megabytes; a committed image is reviewable.

1. **Admission.** Refuse unless the id is in the production-mode catalog *and* in `cards`. This
   guard, the clean-tree guard and the two request guards are exported functions of
   `make-og-demo.mjs`; the tests call those functions, not a copy (AC20).
2. **Clean production build.** Refuse when `git status --porcelain` is not empty or any path from
   `.gitignore:15-17` exists (`public/models/*.glb`, `public/baseline/`, `public/mesh/`); then run
   `npm run build`. There is no `--url` option: the script serves its own `dist/` with the strict
   static server (8.5) on a loopback ephemeral port. `--reuse-dist` skips the build for iteration
   and writes drafts to `.render-review/og-draft/` only, never to `public/og/`.
3. **No network.** The browser context aborts and records every request that is not to that
   loopback origin; any such request fails the run.
4. **Ready surface only.** Open `/demo/<id>/` and wait for the identity gate of AC12 (8.3): the
   page reports the requested id, its prewarm did not fail, the subject has geometry and a frame
   has been drawn. A viewer that merely exists does not pass: `src/pages/demo.ts:496-506` swallows
   a rejected prewarm and `:1465-1495` then removes the loader over an empty scene. No gate, no
   screenshot; a screenshot of one flat colour is rejected. Then hide every element that is not
   the render surface or one of its ancestors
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
   image: approved (reason)", or "default image: not approved", and prints each card's SHA-256.
   The owner reviews this sheet and the exact files in the PR, then records `file` and `sha256`.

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
  so the budget is bounded at 32 × 120,000 bytes. **The old image URL then returns 404.** The
  10-minute lifetime in 2.3 bounds how long our own HTML is served from a cache. It does not
  bound unfurl metadata a platform stored earlier, and it is no promise that a platform keeps the
  image bytes. A consumer that asks for the old URL again gets no image until the page is scraped
  again. Keeping older versions would avoid that at up to 120,000 bytes per kept file and needs
  its own byte allowance (Q6).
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
in `postbuild`, after `demos.json` and the share output, and its limit is not changed. Today it
prints size and limit only (`scripts/check-pages-size.mjs:22`); it gains the difference:
`… (limit 1,000,000,000 bytes, margin N bytes).`

### Release gate

`check-share-pages.mjs` always prints three lists that partition the catalog:

```text
custom card:               <n>  <ids>
default image, approved:   <n>  <ids>
default image, unapproved: <n>  <ids>
```

- Every build: fails on a card with no catalog id, an id in both lists, two cards for one id, a
  card for an id that is not in `cards`, a card whose SHA-256 is not the recorded one, or a bad
  file. An unapproved default **does not** fail, so a contributed demo can ship honestly on the
  default image (Q1).
- `--release`: also fails, naming each id, unless *unapproved* is empty, that is,
  `custom + approved default = all catalog ids`, and `fallback` is recorded with the hash of the
  shipped `og-cover.png`. The feature is complete only when this passes (AC19). A build where
  every demo is on the default image is complete once the owner has approved each id in
  `defaultImage`.
- At launch, a card is made for every id the owner has cleared in S1, and for no other.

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
that the generator does not use, so one bug cannot hide in both. Every failure prints one line,
`<rule> <id>: <what differs>`, and the process exits non-zero. `--only <rule>` runs one rule.
Tests assert on the rule and the id, never on the exit code alone.

Catalog rules, applied before any path is written:

| Rule | Fails when |
|---|---|
| C1 | An id does not match `^[a-z0-9]+(?:-[a-z0-9]+)*$`, or is duplicated across the three catalogs. |
| C2 | `title` is missing, whitespace-only, longer than 70 characters, or contains `TODO`. `TODO` is never emitted as a social title. |
| C3 | The effective description is missing, whitespace-only, shorter than 50 or longer than 200 characters, or contains `TODO`. One documented exception: a scaffolded entry (`status: 'placeholder'`, blurb still the `TODO:` text from `scripts/new-showcase.mjs:127`) uses the site description, so `npm run new-demo` keeps building (`CONTRIBUTING.md:76-81`). A `shareDescription` that breaks the rule fails; it does not fall back. |
| C4 | `updatedAt` is not `YYYY-MM-DD` or is not a real calendar date (`2026-02-30` fails). |

Built-output rules:

| Rule | Fails when |
|---|---|
| V1 | The directories under `dist/demo/` are not exactly the catalog ids (missing or extra), or a directory holds anything but `index.html`. |
| V2 | Any of these is absent, present twice, or not equal to the value expected **for that id**: `<title>`, `meta[name=description]`, `link[rel=canonical]`, both `hreflang` alternates, `og:type`, `og:site_name`, `og:url`, `og:title`, `og:description`, `og:locale`, `og:image`, `og:image:secure_url`, `og:image:type`, `og:image:width`, `og:image:height`, `og:image:alt`, `twitter:card`, `twitter:site`, `twitter:creator`. The image fields are compared with the id's own card, or with the six default values when the id is on the default image. |
| V3 | A demo page carries `twitter:title`, `twitter:description`, `twitter:image` or `twitter:image:alt`, or any `og:`/`twitter:` property outside the V2 list. |
| V4 | The JSON-LD script text, read raw with no entity decoding, is not valid JSON; it contains a `CollectionPage`; the `WebPage` node's `url`, `name` or `description`, as parsed strings, differ from the canonical URL, the title or the effective description in the catalog; or its `isPartOf` does not point at the `WebSite` node. |
| V5 | The last required head element ends after byte 16,384. "Last" is by position in the file, whichever of `<title>`, `meta[name=description]`, the canonical link and the V2 `og:`/`twitter:` tags comes last, so a reordered head cannot pass. |
| V6 | The fallback body's `h1` is not the title, its paragraph is not the effective description, or it has no link to `/`. For a scaffolded entry (C3) the expected description, here and in V2, is the site description. |
| V7a | **Structure, not a pixel decode.** A referenced image is not in `dist/`. A JPEG does not run from SOI through a frame header and at least one scan with entropy-coded bytes to EOI. A PNG has a bad chunk CRC, no IDAT, IDAT data that does not inflate to exactly `height × (1 + row bytes)`, or no IEND. The format differs from the declared MIME type or the size from the declared size. A card is not exactly 1200×630 JPEG, exceeds 120,000 bytes, carries APP1/APP13 metadata, or has a file name whose hash is not the SHA-256 prefix of its bytes. |
| V7b | **Identity.** A card's SHA-256 is not the one in `cards`; the default image's SHA-256 is not the one in `scripts/share-home-baseline.json`. The deployed bytes are then exactly the bytes that were pixel-decoded and reviewed (AC2). |
| V8 | The card rules of the release gate (section 4). |
| V9 | A social/SEO value parsed from `dist/index.html` differs from `scripts/share-home-baseline.json`: title, description, canonical, alternates, every `og:` and `twitter:` tag, the parsed JSON-LD; or the tag set differs. Bundler-owned elements (scripts, stylesheet and preload links, icons) are not compared, because Vite rewrites them (`index.html:150-151`). The baseline is written once from base and is never derived from the candidate. |
| V10 | The `<loc>` set of `dist/sitemap.xml` is not exactly the source sitemap's entries plus one canonical URL per catalog id, each once. |
| V11 | The emitted `dist/demos.json` is not `schema: 1`; its id set is not the Three.js catalog's id set; a `url` is not the hash form; or a `shareUrl` is not the canonical URL. Sets are compared, not the counts 30 and 32. |

V7a is what runs in CI, where there is no image decoder and no browser. It rejects the two
header-only files of the review **[probe]**:

```text
$ node img.mjs og-cover.png card.jpg header-only.png header-only.jpg
og-cover.png            862812 B  ok 2400x1260, 9073260 scanline bytes
card.jpg                 94384 B  ok 1200x630, 1 scan(s), 93617 entropy bytes, EOI
header-only.png             33 B  2400x1260 header, no IEND
header-only.jpg            765 B  1200x630 header, no EOI (scans 1, entropy 0)
```

It is still not proof that the pixels decode. The real decode runs in Chrome, on the machine
where cards are made, for every referenced image (AC2); V7b ties the deployed bytes to that run.

The PR-side scanner `scripts/check-showcase-safety.mjs` (changed-file routing at lines 161-167)
gets one new branch: a changed file under `public/og/` must be named `<id>.<hash>.jpg` and be
within the cap. `CONTRIBUTING.md` gains a short "Share card" paragraph and the `/demo/<id>/` URL.

## 7. Risks

| # | Risk | Mitigation |
|---|---|---|
| R1 | **Pages size.** The artifact is at 99.37% of the 1 GB check before this work. The share output fits (≈ 4.2 MB of 6.3 MB), but the next heavy demo fails the build with or without this feature. | 120,000-byte cap; one card per id; size check runs last and prints the margin (a one-line change in `check-pages-size.mjs`, in scope). Owner decision on a budget plan (Q6). The limit is not changed. |
| R2 | Old hash links keep the default preview forever. | Non-goal; every link the site emits moves to the path form; a cold old link lands on the path. |
| R3 | Navigation regression: the matrix, Back/Forward, a page restored from the back/forward cache with a WebGL view. Playwright disables that cache by default, so a default run never exercises a restore. | Pure `planNavigation` with a unit test per row and per row-8 case; e2e walks the matrix twice, with the cache off and on, records which path ran, and checks surface, head and page-view count after every step (AC8, AC10, AC18). |
| R4 | QA scripts that load the plain hash URL (2.5). | Rows 5-6 keep in-document and flagged hash routes untouched; a cold plain hash is redirected and scripted waits survive it **[probe]**. `tests/eos-m6-lens-studio/browser.cjs` runs as a regression (AC16). The other scripts need CloakBrowser, which is not installed here, so they are **not run** in this plan; `benchmark-groot-streaming-t19.mjs` would include the redirect in its startup time and should be pointed at the path. |
| R5 | A document-relative URL somewhere in a demo resolves against `/demo/<id>/` instead of `/`. The shell's asset references are root-absolute; variables and the 32 demo folders were not traced. | e2e boots all 32 at their path and fails on a failed request, status ≥ 400, HTML served for a script/image/data request, or the route-load error screen (AC12). |
| R6 | A privately held, licence-encumbered or uncleared picture is published. | Render-only source; per-id rights record bound to the file's SHA-256; default image for a licensed or image-sampling render and for anything unclear; admission list; clean-build and no-network guards; owner reviews the committed bytes (S1). No visible setting forces that review (2.3), so the gate is the owner merging, not `CODEOWNERS`. |
| R7 | GA rows split between `/demo/<id>` and `/demo/<id>/`; a redirected link counted twice. | `reportableLocation()` pinned by a unit test; a **leave** result reports nothing (AC8). |
| R8 | Cloudflare bot protection challenges a less common crawler (Zalo). | Post-deploy evidence (S2). If it happens the fix is a Cloudflare setting: owner-gated, not part of this work. |
| R9 | Local servers differ from Pages. `vite preview` answers `200 text/html` with the home shell for a missing `.jpg`, a slashless demo URL and an unknown id **[observed, 8.2]**. | HTTP and browser tests run on a strict static server that returns `301`/`404` like Pages (8.5); status alone is never the assertion. |
| R10 | A future fourth demo renderer is added to `main.ts` but not to `share-catalog.ts`. | e2e compares the archive's demo anchors with the generated pages (AC12). |
| R11 | The home↔viewer transition is a page load: no cross-fade, one more shell boot, `page_referrer` change. | Shell entry is 21 KB; stated to the owner (Q8). |
| R12 | A person edits the hash of an open tab to an old demo link (row 6) and then shares the address bar. | Accepted gap; the viewer still opens. Closing it would break the in-document contract the QA scripts use. |
| R13 | A change to `ViewerOptions` breaks the downloadable source package, which the gallery's `tsc` does not compile. | Optional field with a safe default; the facade keeps its signature; AC16 typechecks extracted generated ZIPs. |
| R14 | After a card changes, the old image URL returns 404 for a consumer that still holds it. | Disclosed (section 4). One card per id is kept for the byte budget; longer retention is an owner choice (Q6). |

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

### 8.2 What was run for revisions 1 and 2 (2026-12-14, base build, this machine)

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

Controls run for revision 2 (2026-12-14, base build, files outside the repo, same driver, system
Chrome 159.0.8154.58). The ZIP and image controls are quoted in sections 3 and 6.

```text
# Real showcase documents come back from the back/forward cache, and a restore reports no page view.
# Strict server on port 0. Chrome without --disable-back-forward-cache, the production host name
# mapped to loopback, navigator.webdriver off, gtag.js answered by a local stub.
$ NODE_PATH="$TOOLS/node_modules" node history.cjs dist      # open, go to /donate.html, Back
home   {"webdriver":false,"gtag":"function","eventsBefore":["page_view /","exhibit_view"],
        "eventsAfterBack":["page_view /","exhibit_view"],"sameDocument":true,"shows":[false,true]}
viewer {"webdriver":false,"gtag":"function","eventsBefore":["page_view /demo/bmx-endurance","exhibit_view"],
        "eventsAfterBack":["page_view /demo/bmx-endurance","exhibit_view","exhibit_ready"],
        "sameDocument":true,"shows":[false,true]}
off-origin requests: 4 to www.googletagmanager.com (answered by the stub), 2 to storage.ko-fi.com (aborted)

# The production redirect can be asserted, not just printed (an existing directory, today):
$ node --input-type=module -e '…fetch("https://img2threejs.io/living-room?x=1",{redirect:"manual"})…'
ok 301 https://img2threejs.io/living-room/?x=1
```

Two things follow. A restored document needs its own page view (section 3). And page views can
be counted in a test without GA traffic: with those launch options analytics is on, events land
in `window.dataLayer`, and no request leaves the machine. With Playwright's defaults
`navigator.webdriver` is true and `gtag` is undefined (`src/analytics.ts:140,242`), so every
"no event was sent" assertion would pass for the wrong reason.

### 8.3 Criteria

Commands, used by every row. None of these scripts exists at this revision; they are the
implementation's commands, not reported runs.

```bash
C()  { node --import tsx scripts/check-share-pages.mjs "$@"; }                    # C <dir> [--only V9] [--release]
U()  { npm run test:share -- "$@"; }                                              # U --test-name-pattern "<case>"
H()  { SHARE_DIST="$1" npm run test:share:http; }                                 # H <dir>
E()  { NODE_PATH="$TOOLS/node_modules" node tests/share/e2e.mjs --dist "$@"; }    # E <dir> <mode>
Z()  { npm run test:share:zip; }
```

**Oracle** names which of the four kinds of proof in 8.6 a row uses: **dist** (the built output
as a black box: red on `$BASE_DIST`, green on `dist`), **invariant** (green on both),
**fixture** (source helper or checker: a clean positive plus one otherwise-valid mutation per
assertion, and the named diagnostic is what is asserted), **human**.

**Identity gate**, `waitForDemoReady(page, id)`. Used by AC9, AC10, AC12, AC13 and by the card
capture. A viewer that exists is not enough (R2-7).

| Shell | The page is the requested id | Subject and first frame |
|---|---|---|
| Generic Three.js viewer | `window.__IMG2THREEJS_PARTS__.model === id` (`src/pages/demo.ts:1184-1189`) | `prewarm` in that manifest is not `'failed'`; the sum of `parts[].triangles` is > 0; no `.ldr`; two animation frames later the canvas is not one flat colour |
| Robot studio | route root has `data-demo-id="man-robot-studio"` | header `data-state="ready"` (`robotStudio.ts:399-401`); canvas not flat |
| Pixi | route root has `data-demo-id="coffee-house"` | root `data-state="ready"`, never `error` (`showcase.ts:174,179`); canvas not flat |
| Lens Studio | `#eos-m6-lens-studio` has `data-demo-id` | `data-ready="yes"` (`dom.ts:34`); canvas not flat |
| Groot, in addition | | `.groot-local-readiness[data-ready=true]` |

Two small observables are added for it: `prewarm: 'none' | 'ok' | 'failed'` in the QA manifest,
set in the existing catch at `demo.ts:497-502`, and `data-demo-id` on the three other route
roots. "Not flat" is an element screenshot with more than one colour.

| # | Criterion | Oracle | Command and named assertion |
|---|---|---|---|
| AC1 | Every catalog demo has a page with its own title, description, canonical, alternates, OG and Twitter values (V1-V6). | dist, fixture | `C "$BASE_DIST"` prints `V1 <id>: missing page` per id; `C dist` exits 0. Fixture: on a valid generated tree, page A gets B's valid title → `V2 a: <title>`; then B's canonical → `V2 a: canonical`. |
| AC2 | Each referenced image is whole (V7a), is the reviewed file (V7b), and **decodes to pixels**. | dist, fixture | `C dist`. `E dist --images`: Chrome fetches every referenced image from the strict server, decodes it with `createImageBitmap`, compares the bitmap size with the declared size and prints each SHA-256. Fixtures with correct name and recorded hash: header-only JPEG and header-only PNG → `V7a` in the check and `rejected` in Chrome; the originals pass both. |
| AC3 | A default-image demo has its own text over the six default image values. | fixture | `U` case with one default-image entry and one card entry, exact text and image values for each. Mutation: the demo's text replaced by the home text → `V2 <id>: og:title`. |
| AC4 | The home document's social/SEO values are unchanged (V9). | invariant, fixture | `C "$BASE_DIST" --only V9` and `C dist --only V9` both exit 0. Mutation: change the home `twitter:title` in the source `index.html` **and** in the built copy → `V9 home: twitter:title`. |
| AC5 | The check rejects each of these with its own rule and id, one otherwise-valid fixture each: A with B's title; A with B's card; a stale `twitter:title`; a missing tag; a duplicated tag; an unknown `og:` tag; whitespace-only title; `TODO` title; invalid `shareDescription`; missing page; extra page; unsafe id and duplicate id, **before anything is written**; `2026-02-30`; HTML bytes named `.jpg`; wrong size; 120,001 bytes; hash mismatch; card not in `cards`; id in both lists; required tag after byte 16,384; JSON-LD `description` differing; `isPartOf` missing. It accepts a scaffolded `placeholder` entry and gives it the site description. | fixture | `U` |
| AC6 | Generator. Shortening ≤ 200 at a sentence or word boundary; override honoured; an invalid override fails; `A & B "q" <i>` round-trips through `<title>`, an attribute and JSON-LD back to the original string; a second run is byte-identical, sitemap included. **Exclusion:** `robin-nami-sunny` and a fixture id that exists only when `DEV` is true appear in no page, sitemap entry, image name or capture admission, in both modes. Equality of the two catalogs is not the assertion. | fixture | `U` |
| AC7 | `planNavigation` returns, for every row and every case 8.1-8.6, the exact plan, destination URL and flags; no result needs a second hop; `search` and a hash query are never dropped. | fixture | `U`, table-driven with the examples of section 3. Control: a variant that drops the hash for every same-id case (revision 1's rule) fails case 8.2. |
| AC8 | Page views. Format: a demo path reports `…/demo/<id>` + `search`; `/` routes are byte-identical to today. Counts, with the local sink of 8.5: a fresh load sends 1; a legacy link sends 0 on the leaving document and 1 on the landing one; a restored document sends 1 more, with `pageshow.persisted = true` and the same document marker; a reloaded history entry sends 1 per load. No request leaves the machine. | fixture, dist | `U` for the format. `E dist --views`. On `$BASE_DIST` the restore step is red: 0 new page views (8.2). The run fails as "sink not live" unless home counted exactly one `page_view`. |
| AC9 | Cold `/demo/<id>/` passes the identity gate for one demo per shell (`bmx-endurance`, `man-robot-studio`, `coffee-house`, `eos-m6-lens-studio`). Cold `/#/demo/<id>` lands on `/demo/<id>/` and passes it. Intro: with the entry script blocked, fresh storage and **no** reduced motion, read before the 2.5 s watchdog, `/` has `dataset.intro = "pending"` (control) and `/demo/<id>/` has it unset. | dist | `E dist --boot`; on `$BASE_DIST` the paths are 404. The intro control serves one chosen `index.html` at `/demo/<id>/` (`--shell <file>`): the base shell is red (`pending`), the new shell green, so the bootstrap is tested and not a 404 page. |
| AC10 | Navigation, `a` = `bmx-endurance`, `b` = `warhauler`: `/demo/a/` → back link → `/` → card → `/demo/b/` → Back → Back → Forward → Forward; and `/demo/a/index.html`, `/demo/a/?quality=low`, `/demo/a/#/faq`, `/demo/a/#/demo/b`, `/demo/a/#/demo/nope`, `/demo/a/#/demo/a?capture=1`, `/demo/a/?capture=1#/demo/b`, `/#/demo/nope`, `/#/x/<id>`, `/#/faq`, `/#pipeline`, reload on each. Each step asserts the exact URL, the surface, and the selected model id through the gate. Run twice: cache off (each history step is a new document marker) and cache on (`pageshow.persisted = true`, same marker). A step that took the other path fails. | dist | `E dist --nav` and `E dist --nav --bfcache` |
| AC11 | `/#/demo/<id>?capture=1` and `/?capture=1#/demo/<id>` keep hash and search byte-identical and render; `location.hash = '#/demo/<id>'` set in a live workbench document renders the viewer in the same document (a `window` marker survives), URL untouched. | invariant | `E "$BASE_DIST" --invariants` and `E dist --invariants`, both green |
| AC12 | Every catalog demo boots from its path and passes the identity gate. The run fails on a failed same-origin request, status ≥ 400, an HTML body for a non-document request, a page error, or the route-load error screen (`src/main.ts:91-98`). The archive's viewer ids, the directories under `dist/demo/` and the catalog ids are equal as sets. Controls on the gate itself: pointed at another demo's page it rejects with `model mismatch`; with a prewarm resource answered `200` and an empty body it rejects with `prewarm failed` or `no subject geometry`. | dist, fixture | `E dist --all`; `E dist --gate-controls`. Which demo's prewarm awaits a separate request is picked at implementation (`sora/surfaceAppearance.ts:37` and `monster-tree/grootSourceLod.ts:9` are candidates) **[unverified]**. |
| AC13 | **Groot**, four cases in three separate runs, 180 s per wait each. (1) cold `/demo/monster-tree/`, (2) cold `/#/demo/monster-tree` ending on the path: gate, `sculptRuntime.diagnostics.game`, visible `.groot-hud`, actor moves while `KeyW` is held. (3) and (4) in one live document starting at `/#/x/monster-tree`: **positive workbench mount first** (Groot selected, `#wb-part-list` populated, `#wb-canvas canvas` not flat), then no `.groot-hud` and no `body.groot-playing`; `location.hash = '#/demo/monster-tree'` → HUD, game and movement present; `location.hash = '#/x/monster-tree'` → workbench mounted again, HUD and class gone. The HUD selector is therefore proven live in the same document that shows it absent. | dist (1, 2), invariant (3, 4) | `E dist --groot cold-path`, `--groot legacy`, `--groot live`; `E "$BASE_DIST" --groot live` is green, the two cold runs are red there. If the workbench shows no part list for Groot, the positive is the canvas check plus the caption title **[unverified]**. |
| AC14 | Native anchors. For each archive card and latest tile: if its `data-archive-id` is a catalog id, `href` resolves to `<origin>/demo/<id>/`; otherwise it is one of the seven standalone destinations, unchanged and answering `200`: `/phoenix/`, `/skybound-adventure.html`, `/iphone-duo.html#explore`, `/warm-modern-house/`, `/living-room/`, `/modern-bedroom/`, `/greenvale.html` (`src/pages/workbench.ts:203-311`). Today that is 39 cards, 32 + 7; sets are compared, not counts. After switching the exhibit, the CTA `href` and the copy control give the new id's URL. A modifier-click opens that URL in a new page. The drawer link (`src/content.ts:286`) is a path. With the sink live, a click on `GitHub ↗` (`workbench.ts:453`) records `outbound_click` (positive control), and a card click records none. | dist, invariant | `E dist --links` with clipboard permission. The seven standalone destinations are also checked with `E "$BASE_DIST" --links --standalone`. The outbound control was not exercised in the probe **[unverified]**. |
| AC15 | A client without JavaScript gets the right document. For each catalog id and four user agents: `GET /demo/<id>?x=1` with `redirect: 'manual'` → `301`, and `new URL(location, requestUrl)` equals `<origin>/demo/<id>/?x=1`; `GET /demo/<id>/` → `200 text/html` whose parsed head has the expected values, description included; `GET /demo/nope/` → `404`; the image has the declared content type, passes V7a, and its SHA-256 equals the file checked in AC2. Controls on served fixtures: A's file holding B's head fails naming `a`; HTML bytes served as `.jpg` fail V7a. This tests origin bytes for four user agents, not six clients' screens. | dist, fixture | `H "$BASE_DIST"` red, `H dist` green |
| AC16 | Existing behaviour holds, each suite on the source it belongs to. | invariant | On the candidate checkout: `npm run build`; `npm run check:donate && npm run check:iphone-duo && npm run check:tropical-island`; `npm run test:skybound` (53/53 as in 8.1); `npm run test:demos-json` (the 4 existing cases unchanged; the new `shareUrl` case is reported separately). `Z`: `bmx-endurance` and `monster-tree` ZIPs generated in memory, extracted, `tsc -p` → 0 diagnostics each, no publish; control inside the test: `surface` made required in the extracted `scene.ts` → `TS2741` at `src/index.ts`. Lens: the split `browser.cjs` on `dist` prints `PASS archiveNavigation` and `PASS teardown` plus its other tests; the base checkout's own `browser.cjs` passes on `$BASE_DIST`. |
| AC17 | `dist/sitemap.xml` and `dist/demos.json` (V10, V11). | dist, fixture | `C dist`; `C "$BASE_DIST" --only V11` → `V11 <id>: shareUrl missing`. Fixture catalog with a 33rd entry (a 31st Three.js demo): its page, sitemap entry, default image values and `shareUrl` exist; removing its page → `V1`; adding a stray `<loc>` → `V10`. |
| AC18 | Head identity. After every step of AC10 the live DOM has exactly: `document.title` from the title table in section 3; `link[rel=canonical]` and `og:url` = the document's canonical URL; `og:title` = the demo title; `og:image` = that id's image; JSON-LD `WebPage.url` = the canonical URL. On `/` in rows 5-6 the head is the home head and the title is the one that table gives. Lens and Pixi are both walked. | dist | `E dist --nav` (same run as AC10) |
| AC19 | Card release gate: `custom + approved default = all catalog ids`, and the default image is approved. | fixture, dist | From an otherwise-valid tree, remove **one** `defaultImage` approval: `C <tree>` exits 0 and lists the id as unapproved; `C <tree> --release` → `V8 <id>: default image not approved`; restoring it passes. Removing `fallback` → `V8 fallback: not approved`. Finally `C dist --release` exits 0. |
| AC20 | The card script's **own** guards refuse. The exported admission and clean-tree functions reject an id outside the catalog, an id not in `cards`, a dirty tree and a present ignored input, each with its message. The exported capture function, run against a served fixture: an approved id produces a 1200×630 JPEG that decodes; a page that requests `https://example.invalid/x.png` fails with `off-origin request` and leaves no JPEG; a compose page with a non-`file:` request fails; the two gate controls of AC12 leave no JPEG. The denied request is aborted before transmission. | fixture | `U`; `E dist --cards` |
| AC21 | Cards look right: subject framed, no UI chrome, no reference or private material; every id accounted for. | human | `NODE_PATH="$TOOLS/node_modules" npm run og:demo -- --sheet`, then the owner looks at every committed card and every default-image reason in `.render-review/og-sheet.html` and records each card's SHA-256. Exit 0 only means the sheet was written. |
| AC22 | Launch evidence on the real clients (S2). | human | After deploy, by the owner, on the checklist in section 10. |

New scripts in `package.json`:

```json
"build:share-pages": "node --import tsx scripts/share-pages.mjs dist",
"check:share-pages": "node --import tsx scripts/check-share-pages.mjs dist",
"test:share": "node --import tsx --test scripts/share-pages.test.mjs tests/share/route.test.ts",
"test:share:http": "node --import tsx --test tests/share/http.test.mjs",
"test:share:zip": "node --import tsx --test tests/share/source-zip.test.mjs",
"og:demo": "node --import tsx scripts/make-og-demo.mjs",
"postbuild": "npm run check:tropical-island -- --dist && npm run test:source && npm run build:demos-json && npm run build:share-pages && npm run check:share-pages && npm run test:share && npm run test:share:http && npm run test:share:zip && node scripts/check-pages-size.mjs"
```

`check-pages-size` stays last. No publishing command (`publish:source`) is part of local QA. The
ZIP test took 4 s for `bmx-endurance` and 12 s for `monster-tree` here **[probe]**.

### 8.4 HTTP check without a browser (AC15)

`tests/share/http.test.mjs` starts the strict server in-process on `127.0.0.1` port `0`, reads
the bound port from `server.address()`, and closes the server in `after()`. No port parsing, no
PID file, no shared `/tmp` path. User agents: `facebookexternalhit/1.1`, `Twitterbot/1.0`,
`Slackbot-LinkExpanding 1.0`, `Discordbot/2.0`. It asserts parsed values, never a status code
alone, because a fallback server answers `200` for everything (8.2). The redirect is compared
after resolving `Location` against the request URL, because the host may send it absolute (2.3)
or relative. It says nothing about what a client displays.

### 8.5 Strict static server, browser driver, local event sink

`tests/share/pages-server.mjs` (Node `http`, no dependency) serves a directory the way Pages
does: a directory serves its `index.html`; a directory requested without the slash answers `301`
to the slash form with the query kept; anything else missing answers `404`; no SPA fallback;
content type by extension. Its own test pins the three production observations in 2.3. It
exports `startPagesServer(dir)` → `{ origin, close }` and, run as a CLI, writes the origin to
`--origin-file` only after `listening`.

`tests/share/e2e.mjs` loads the driver with `createRequire(import.meta.url)('playwright-core')`
and launches Chrome with the options of `tests/eos-m6-lens-studio/driver.cjs:8-23`. It starts its
own strict server in-process on port `0`, closes it and the browser in `finally`, and takes
`--dist <dir>` first. Every mode prints one `PASS <name>` or `FAIL <name>: <assertion>` line per
case and exits non-zero on any `FAIL`. A setup failure (driver missing, server not listening)
exits with code 2 and the word `SETUP`, so it is never read as an expected red.

Modes that count events (`--views`, `--links`) use the local sink shown in 8.2:

- Chrome is launched with `--host-resolver-rules="MAP img2threejs.io 127.0.0.1"` and
  `--disable-blink-features=AutomationControlled`, and the site is opened at
  `http://img2threejs.io:<port>/`. The host is then a production host (`ANALYTICS_HOSTS`) and
  `navigator.webdriver` is false, so analytics is on without a debug flag that links would drop.
- `context.route` lets same-origin requests through, answers `www.googletagmanager.com` with an
  empty script, aborts everything else and counts both. Nothing reaches Google.
- An init script forwards each `dataLayer` push to the test through an exposed binding at push
  time, so an event sent just before a page load is not lost.
- `--bfcache` launches with `ignoreDefaultArgs: ['--disable-back-forward-cache']`.

```bash
set -e
TOOLS="${TOOLS:-$HOME/.cache/img2threejs-e2e}"     # outside the repo; nothing is added to package.json
npm install --prefix "$TOOLS" --no-save --ignore-scripts --no-audit --no-fund playwright-core@1.66.0
RUN=$(mktemp -d)
BASE_DIST="$RUN/base-dist"; cp -cR dist "$BASE_DIST"   # BEFORE the first code change (8.6)

npm run build                                       # includes check:share-pages and the three test:share scripts
C dist --release                                    # AC19
E dist --boot; E dist --nav; E dist --nav --bfcache # AC9, AC10, AC18
E dist --invariants; E "$BASE_DIST" --invariants    # AC11
E dist --views; E dist --links                      # AC8, AC14
E dist --images; E dist --cards                     # AC2, AC20
E dist --all; E dist --gate-controls                # AC12
for m in cold-path legacy live; do E dist --groot "$m"; done   # AC13, about 4 minutes each

# existing Lens Studio suite against the same build (AC16); the server is owned by this shell.
# Its origin file lives in its own directory, not in $BASE_DIST.
LENS=$(mktemp -d)
node tests/share/pages-server.mjs dist --origin-file "$LENS/origin" & SERVER=$!
trap 'kill "$SERVER"' EXIT
until [ -s "$LENS/origin" ]; do kill -0 "$SERVER" || exit 2; sleep 0.1; done
NODE_PATH="$TOOLS/node_modules" node tests/eos-m6-lens-studio/browser.cjs "$(cat "$LENS/origin")/"
```

CloakBrowser is not installed on this machine (`~/cloakbrowser-e2e/node_modules/cloakbrowser` is
absent) and is not used by this plan. The repo scripts that require it (2.5), including the
edited `scripts/test-groot-streaming-ownership.mjs`, are out of this plan's evidence (R4); that
script's one-line edit is checked by reading and by `node --check`.

### 8.6 Four oracles

A saved `dist/` can stand in for "the old site" only where the test looks at built output. It
cannot change the result of a test that imports current source. Each criterion therefore names
its oracle (8.3), and the four are kept apart:

| Oracle | What it proves | How it goes red | How it goes green |
|---|---|---|---|
| **dist** | The built site, as a black box, has the new behaviour. | Same command on `$BASE_DIST`, a copy of the base build taken before the first code change. The worktree's current `dist/` is one: built at `922b259`, which differs from `8f79d4f` by this document only. | On the new `dist`. |
| **invariant** | Behaviour that must not change did not. | It must not. A red here is a regression. | On `$BASE_DIST` and on `dist`; existing suites run in the checkout they belong to (the base checkout's test against the base build, the new one against the new build). |
| **fixture** | A source helper or the checker catches one specific fault. | One otherwise-valid fixture or one targeted mutation per assertion; the test asserts the named diagnostic (`V2 a: canonical`), not a non-zero exit. | The clean fixture passes, in the same test. |
| **human** | A person saw it. | n/a | The owner's recorded sign-off against the actual inventory (AC21) or the checklist (AC22). |

Rules that keep the oracles honest:

- A missing script, import or config is a setup failure, never a red.
- `C "$BASE_DIST"` exits non-zero at V1 because no page exists. That proves V1 only. V2-V11 are
  proven by fixtures.
- Behaviour that already works is not required to fail on base (AC4, AC11, AC16, AC13 cases 3-4).
- A new assertion on an existing suite (the `shareUrl` case) is reported apart from that suite's
  baseline count.
- Multi-command gates run under `set -e`.

### 8.7 After deploy

Once, by the owner. An asserting request for the redirect, which exits non-zero on a mismatch:

```bash
node --input-type=module -e 'const u="https://img2threejs.io/demo/eos-m6-lens-studio?x=1",want="https://img2threejs.io/demo/eos-m6-lens-studio/?x=1";const r=await fetch(u,{redirect:"manual"});const to=new URL(r.headers.get("location")??"",r.url).href;if(r.status!==301||to!==want){console.error("FAIL",r.status,to);process.exit(1)}console.log("ok",r.status,to)'
```

That is a server check. It is not client evidence; the client checklist is S2. These are results
on public URLs; nothing on localhost stands in for them.

## 9. Implementation order

1. `src/share.ts`, `src/share-catalog.ts`, router, `main.ts`, `index.html`, `analytics.ts` and
   the `pageshow` page view, `Viewer.surface` with the Groot guard, the source-package template
   and the ownership harness line, the two shared title strings, back links, with
   `tests/share/route.test.ts` and `tests/share/source-zip.test.mjs`.
2. `share-pages.mjs`, `share-html.mjs`, `check-share-pages.mjs`, `pages-server.mjs`, unit and
   HTTP tests, `package.json`. Every demo has a correct page on the default image. This stage is
   **not** complete for the feature: `--release` fails until stage 4.
3. Anchors, copy control, click rule, `demos.json` `shareUrl`, the Lens Studio test split, the
   identity-gate observables, docs, e2e.
4. `make-og-demo.mjs`, template, `scripts/share-cards.json` filled from the owner's S1 answer,
   cards for the cleared ids only, each hash recorded after the owner has seen the JPEG,
   safety-scanner rule, contact sheet, `--release` green.

## 10. Open questions for the owner

Each has a recommended default; the design above is written to the defaults. Answer with the
letter, or "defaults". The second review judged every Q default safe; its note is the last
column.

| # | Question | Choices (default first) | Review verdict |
|---|---|---|---|
| Q1 | A demo has no cleared card. What does its link show? | **(a)** its own title and description over the default image, and it is listed at launch; (b) the whole default card. | Safe. Each such demo still needs its row in S1. |
| Q2 | `demos.json` | **(a)** keep `url` (hash form) and `schema: 1`, add `shareUrl`, Three.js entries only; (b) switch `url` to the path under `schema: 2`. | Safe. "30" is today's count, not a cap. |
| Q3 | Workbench links `#/x/<id>` | **(a)** stay on the default card; the CTA and the copy control give the exhibit's canonical viewer link; (b) give exhibits their own crawlable pages, which needs new workbench URLs without a fragment, because a crawler never receives `#/x/…` (new design). | Safe. |
| Q4 | The seven standalone experiences | **(a)** separate follow-up on their existing paths; their gallery links stay as they are; (b) include them now. | Safe. |
| Q5 | A mistyped `/demo/<id>/` | **(a)** a real HTTP 404 (a branded static 404 page can follow later); (b) `public/404.html` that boots the app. Old unknown *hash* ids keep landing on home either way. | Safe. |
| Q6 | Card size against the Pages budget (6,297,883 B left) | **(a)** hard cap of 120,000 B per card, one card per id (an old image URL can return 404 after a card changes), margin printed on every build, a separate budget plan before the next heavy demo; (b) another cap, or keep older cards at up to 120,000 B each. | Safe. The margin print is now in scope. |
| Q7 | Card style | **(a)** clean, centred render with no text baked in; (b) render plus a small wordmark (font file committed, no web font). Either way, a picture that needs a credit the card cannot carry uses the default image. | Safe. |
| Q8 | Going between home and a viewer becomes an ordinary page load. | **(a)** accept: no cross-fade; the viewer's `page_referrer` becomes the document referrer; the viewer's panel preference resets on a fresh load; a page restored by Back reports one page view; (b) keep it in one document, which needs click interception and client-side head rewriting (about one more day, more risk). | Safe choice; the tradeoff is now stated in full. |

Two sign-offs the implementation cannot proceed without.

### S1. Which pictures may be shared

One decision per id, by the repository owner. Nothing is inferred from "defaults" or from the
renderer type. Answer **"S1-A"** to approve the table as proposed, **"S1-B"** for "no card is
cleared; every id uses the default image", or list the rows to change. No answer means S1-B.

`card` = proposed for a card made from its own render. The owner still looks at the final JPEG
and its SHA-256 is recorded before it ships. `default` = default image, with the reason
recorded.

| Id | Proposed | Reason |
|---|---|---|
| `eos-m6-lens-studio` | default | Opens on the macro lens, whose renders are CC BY-SA 3.0 with attribution (`CREDITS.md:27-31`). |
| `coffee-house` | default | Source-derived artwork; `README.md:382` says rights still need approval. |
| `awp-medusa-v2` | default | Draws projection and decal images (`awpMedusaV2Core.ts:885,1795,1851`). |
| `classic-fade` | default | Draws albedo images (`createClassicFadeModel.ts:332`). |
| `glock-ghost-protocol` | default | Draws albedo images (`createGlockGhostProtocolModel.ts:477`). |
| `m9-doppler` | default | Draws fill images (`m9-bayonet.js:151`). |
| `talon-doppler-ruby` | default | Draws projection images (`createTalonDopplerRubyModel.ts:66`). |
| `girl-character` | default | Draws texture maps (`createGirlCharacterModel.ts:170,198`). |
| `girl-character-3` | default | Draws embedded JPEG/PNG textures (`textureData.ts:16-20`). |
| `leesin` | default | Draws source texture bytes (`buildSourceMeshes.ts:66-92`). |
| `sora` | default | Draws skin albedo images (`surfaceAppearance.ts:37`). |
| `regret-warrior-reconstruction` | default | Draws embedded base-colour images (`createRegretWarriorModel.ts:113-126`). |
| `snowy-village` | default | Draws embedded images (`native/constructors.ts:105-122`). |
| `man-robot-studio` | default | Draws `robot3d-texture-v152.jpg` (`robotModel.ts:28`). |
| `monster-tree` | default | Draws a soil image, `forest-floor-v1.png` (`grootTerrain.ts:41`). |
| `tropical-island`, `prs-ocean`, `raz`, `mars-cat`, `monster`, `boxing-man`, `warrior`, `starship-super-heavy`, `low-poly-humanoid`, `electric-mouse-mascot`, `bmx-endurance`, `sony-wf1000xm3`, `issaca-shotgun`, `gerber-knife`, `doraemon-house`, `warhauler`, `crown-chest` | card | No image decode found in the demo's folder; shape and colour come from code or encoded mesh data. |
| Default image `og-cover.png` | approve | It is a render of AWP \| Medusa with text, the home card since `ca46b13`. Approve it once for use on every default-image page. |

That is 15 default + 17 card = 32. Notes for the decision:

- The 15 "default" reasons are facts about what the render draws. The repo does not record where
  those image bytes came from or under what terms. If the owner holds the rights, the row can
  move to `card` with `rights` recorded; nothing else in the design changes.
- The 17 "card" rows come from a search of each demo's own folder for image decoders. Shared
  imports were not traced, so the owner's look at each JPEG is part of the decision.
- Several subjects are other parties' products or characters. `src/content.ts:296-302` already
  says the site grants no rights in them. A card shows the same render the demo page already
  publishes; the owner may move any row to `default`. No legal conclusion is drawn here.
- A private or supplied reference photo is never a card, whatever the answer.
- The owner personally merges any change to `public/og/` or `scripts/share-cards.json`. No
  repository setting is changed.

### S2. What counts as launch evidence

After deploy, by the owner. Choices: **(a)** all six clients; (b) a named subset.

Sample URLs, taken from the approved inventory:

| # | URL | Title when shown | Image when shown |
|---|---|---|---|
| 1 | `https://img2threejs.io/` | `img2threejs — Live Three.js Model Showcases` | the default cover |
| 2 | `https://img2threejs.io/demo/bmx-endurance/` (a demo with a card) | `BMX Endurance Bike` | that demo's own card |
| 3 | `https://img2threejs.io/demo/eos-m6-lens-studio/` (a default-image demo) | `Canon EOS M6 · Lens Studio` | the default cover |

Checklist, one line per client, each on the three URLs:

- [ ] Facebook Sharing Debugger
- [ ] X composer (a draft is enough)
- [ ] Slack paste
- [ ] Discord paste
- [ ] Zalo sharing debugger and a paste
- [ ] iMessage

A cell passes when **every field the client shows is the expected one**: the title in the table,
and the image in the table. A right title over a wrong image is a fail. A description, when
shown, is that page's description. A client that shows no preview at all is recorded with the
reason, not counted as a pass.

Record per cell: URL, date, client, the fields shown, a screenshot. If S1 leaves no demo with a
card (S1-B), row 2 is marked N/A with the owner's approval; if no demo is on the default image,
row 3 is. A card is never made just to fill a row.

## 11. Review response

### Round 2

Review: `item-321-design-review-r2/review.md` (OpenAI GPT-6.2 Astra) on `5958719`, verdict SEND
BACK, Option A kept. Each finding was checked against the repo first. **All eight were
confirmed; none is rebutted.** Two are adopted in a different form than suggested ("differs").

| Finding | Verified by | Outcome |
|---|---|---|
| **R2-1** required `surface` breaks the source ZIP | `index.template:42-56`, `example.template:4`, `source-archives.mjs:70-76,238-239`, ownership harness `:71`. Reproduced on a generated, extracted `bmx-endurance` ZIP: base 0 diagnostics; required field → `src/index.ts(42,56) TS2741`; optional field + facade → 0 (section 3). | **Fixed.** Optional field, default `'workbench'`; both pages, the facade and the harness pass it explicitly; `mountShowcase(host)` unchanged for callers; files in scope; AC16 typechecks two extracted generated ZIPs with no publish. **Differs:** the facade keeps accepting `ViewerOptions` instead of a narrowed type, so a consumer can still choose `'workbench'`. |
| **R2-2** Lens test cannot carry a WebGL handle across documents | `browser.cjs:63-73`; `stage.ts:89-95`. The reviewer's driver error is taken as given; the cause is visible in the test. | **Fixed.** Split into `archiveNavigation` (fresh locators per document) and `teardown` (in-document hash transition, same realm, leak assertion kept) (section 3, AC16). |
| **R2-3** routing cases, titles, BFCache page views | `capture-run.ts:12-17`; `index.ts:10,33`; `showcase.ts:61`; `main.ts:127-129,237-243`; `analytics.ts:140,218,242`. Probe on the base build: home and viewer documents return from the cache with `persisted = true` and no new page view (8.2). | **Fixed.** Ordered cases 8.1-8.6 with exact destinations; membership checked on every row that depends on it; static title = live title for Lens and Pixi; one page view on a persisted restore, no remount; cache-off and cache-on runs with proof of the path; local sink, no GA traffic (section 3, AC7, AC8, AC10, AC18). |
| **R2-4** render rights | `CREDITS.md:27-31`; `content.ts:289-293`; `motion.ts:69-70`; `leesin/buildSourceMeshes.ts:66-92`; twelve more demos that draw images (S1). Added: the default image is itself a render of `awp-medusa-v2`. | **Fixed.** Default image for a licensed or image-sampling render and for anything unclear; rights recorded per id against the file's SHA-256; no reference photo, ever; S1 is a per-id table; the default image gets its own approval (section 4, S1). |
| **R2-5** checker false greens | Header-only files keep their dimensions (reviewer); `index.html:150-151` is rewritten by Vite; JSON-LD is raw script text. | **Fixed.** V7a structure check, labelled as such, rejects both header-only files (section 6 probe); real pixel decode in Chrome (AC2), tied to CI by SHA-256 (V7b); pinned home baseline excluding bundler tags (V9, AC4); separate JSON-LD serialization and raw parse (V4); fallback description checked (V6); 16 KiB by position (V5). **Differs:** the pixel decode runs where cards are made, not in CI, because CI has no decoder and no dependency is added; V7b carries the result. |
| **R2-6** oracles conflated | AC5-8 import source; base `dist/demos.json` has no `shareUrl`; 39 cards = 32 viewers + 7 standalone (`workbench.ts:173-339`); `gtag` undefined under automation (`analytics.ts:140,242`). | **Fixed.** 8.6 is the four oracles; 8.3 names the oracle, the copyable command and the named assertion per criterion; AC14 covers viewer ids only, keeps the seven standalone destinations and has a known-outbound positive control. |
| **R2-7** generic viewer is not readiness | `demo.ts:496-506,1128,1172-1190,1465-1495`; `workbench.ts:1024-1047` keeps its viewer in a closure; the ownership probe patches a Vite dev module. | **Fixed.** Identity gate: requested id, prewarm not failed, positive geometry, a drawn frame (8.3); wrong-model and failed-prewarm controls (AC12, AC20); workbench Groot asserts a positive mount, then no HUD, with the HUD proven live in the same document (AC13). |
| **R2-8** bounded promises | `check-pages-size.mjs:22` prints no margin; 2.3 records an absolute `Location`. | **Fixed.** Old image URLs can 404, disclosed (section 4, R14, Q6); margin print in scope; the goal says "serves"; the redirect is compared after resolving (8.4, AC15, 8.7). |

Owner decisions: Q1-Q8 carry the review's verdicts; Q3, Q6, Q7 and Q8 have the clarifications it
asked for; S1 is a per-id table and S2 a checklist (section 10).

Not established in this revision: the outbound-click positive control and the Groot package's
example in a browser (both marked **[unverified]**); which prewarm request the failed-prewarm
control uses; everything listed under round 1 below.

### Round 1

Kept as written for revision 1. Where round 2 changed an outcome (`surface` is optional, the
Lens test is split, image rights, the checker's image and home rules, the oracles), the round 2
table above is current.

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
for revision 1 and again for revision 2 (`ECONNREFUSED`, 2026-12-14); no recalled history was
used.
