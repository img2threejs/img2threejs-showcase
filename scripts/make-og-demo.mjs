import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, lstat, mkdir, mkdtemp, readFile, readdir, rm, unlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inspectJpeg } from './share-html.mjs';
import { escapeHtml, loadShareCatalog } from './share-pages.mjs';
import { demoPath } from '../src/share.ts';
import { startPagesServer } from '../tests/share/pages-server.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
export const WIDTH = 1200;
export const HEIGHT = 630;
export const MAX_CARD_BYTES = 120_000;
export const FALLBACK_TEMPLATE = 'scripts/og-fallback.template.html';
const fonts = new Map([400, 600].map((weight) => [weight, `public/greenvale/fonts/be-vietnam-pro-${weight}-lat.woff2`]));
export const FALLBACK_INPUTS = [FALLBACK_TEMPLATE, ...fonts.values()];
export const FALLBACK_ALT = 'The img2threejs wordmark over an abstract wireframe landscape: live Three.js model showcases.';

export function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

export async function launchChrome({ bfcache = false, alias = false } = {}) {
  const { chromium } = createRequire(import.meta.url)('playwright-core');
  return chromium.launch({
    headless: true,
    ...(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' }),
    ...(bfcache ? { ignoreDefaultArgs: ['--disable-back-forward-cache'] } : {}),
    args: ['--enable-gpu', '--enable-webgl', '--ignore-gpu-blocklist',
      ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []),
      ...(alias ? ['--host-resolver-rules=MAP img2threejs.io 127.0.0.1', '--disable-blink-features=AutomationControlled', '--no-proxy-server'] : [])],
  });
}

async function encodeCard(page) {
  for (let quality = 84; quality >= 60; quality -= 4) {
    const bytes = await page.screenshot({ type: 'jpeg', quality, clip: { x: 0, y: 0, width: WIDTH, height: HEIGHT } });
    if (bytes.length > MAX_CARD_BYTES) continue;
    const { width, height, metadata } = inspectJpeg(bytes);
    if (width !== WIDTH || height !== HEIGHT || metadata) throw new Error('invalid card dimensions or JPEG metadata');
    const dimensions = await page.evaluate(async (base64) => {
      const data = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([data], { type: 'image/jpeg' }));
      try { return [bitmap.width, bitmap.height]; } finally { bitmap.close(); }
    }, bytes.toString('base64'));
    if (dimensions[0] !== WIDTH || dimensions[1] !== HEIGHT) throw new Error('invalid decoded card dimensions');
    return bytes;
  }
  throw new Error('JPEG exceeds 120,000 bytes at minimum quality 60');
}

export async function captureFallback(browser, { template = path.join(root, FALLBACK_TEMPLATE), directory = root } = {}) {
  const templateUrl = pathToFileURL(template).href;
  const fontUrls = [...fonts.values()].map((file) => pathToFileURL(path.join(directory, file)).href);
  // Only the exact three declared inputs may enter the picture. To avoid system fonts silently
  // filling in, verify the declared face objects as well as their successfully loaded font URLs.
  const allowed = new Set([templateUrl, ...fontUrls]);
  const loaded = new Set();
  const denied = new Set();
  const context = await browser.newContext({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1, serviceWorkers: 'block' });
  try {
    await context.route('**/*', (route) => {
      const url = route.request().url();
      if (allowed.has(url)) return route.continue();
      denied.add(url);
      return route.abort();
    });
    context.on('requestfinished', (request) => loaded.add(request.url()));
    const page = await context.newPage();
    await page.goto(templateUrl, { waitUntil: 'load' });
    const ready = await page.evaluate(async () => {
      await document.fonts.ready;
      const faces = [...document.fonts];
      return document.documentElement.dataset.drawn === 'true' && faces.length === 2 && [400, 600].every((weight) =>
        faces.some((face) => face.family.replaceAll('"', '') === 'Be Vietnam Pro' && face.weight === String(weight) && face.status === 'loaded'));
    });
    if (denied.size) {
      const url = denied.values().next().value;
      throw new Error(`${url.startsWith('file:') ? 'unexpected local input' : 'off-origin request'}: ${url}`);
    }
    if (!ready || !fontUrls.every((url) => loaded.has(url))) throw new Error('font not loaded: Be Vietnam Pro 400 and 600 are required');
    const bytes = await encodeCard(page);
    if (denied.size) throw new Error(`off-origin request: ${denied.values().next().value}`);
    return bytes;
  } finally {
    await context.close();
  }
}

export async function writeFallback(browser, options = {}) {
  const bytes = await captureFallback(browser, options);
  const dir = options.output ?? path.join(root, 'public');
  const sha = sha256(bytes);
  const file = `og-fallback.${sha.slice(0, 10)}.jpg`;
  const inputs = Object.fromEntries(await Promise.all(FALLBACK_INPUTS.map(async (input) => [input,
    sha256(await readFile(input === FALLBACK_TEMPLATE && options.template ? options.template : path.join(options.directory ?? root, input))),
  ])));
  await writeFile(path.join(dir, file), bytes);
  for (const old of await readdir(dir)) {
    if (old !== file && /^og-fallback\.[a-f0-9]{10}\.jpg$/.test(old)) await unlink(path.join(dir, old));
  }
  const record = {
    file, sha256: sha, approval: 'pending',
    basis: 'item 321 e7137: first-party picture, no render and no reference',
    generator: 'scripts/make-og-demo.mjs --fallback', inputs, alt: FALLBACK_ALT,
  };
  return { record, bytes: bytes.length };
}

export function admitRender(id, catalog, cards) {
  const entry = catalog.find((entry) => entry.id === id);
  if (!entry) throw new Error(`outside production catalog: ${id}`);
  if (!Object.hasOwn(cards, id) || !cards[id].basis?.trim()) throw new Error(`no render clearance: ${id}`);
  return entry;
}

function missing(error) {
  if (error.code !== 'ENOENT') throw error;
  return undefined;
}

export async function assertCleanTree(directory = root) {
  if (execFileSync('git', ['status', '--porcelain', '--untracked-files=all'], { cwd: directory, encoding: 'utf8' }).trim()) {
    throw new Error('dirty tree: commit or remove changes before capturing');
  }
  for (const input of ['public/baseline', 'public/mesh']) {
    if (await lstat(path.join(directory, input)).catch(missing)) throw new Error(`ignored input exists: ${input}`);
  }
  const models = await readdir(path.join(directory, 'public/models')).catch(missing) ?? [];
  const ignored = models.find((name) => /\.glb$/i.test(name));
  if (ignored) throw new Error(`ignored input exists: public/models/${ignored}`);
}

async function isolatedContext(browser, allow, run, viewport = { width: WIDTH, height: HEIGHT }) {
  const denied = [];
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, reducedMotion: 'reduce', serviceWorkers: 'block' });
  try {
    await context.route('**/*', (route) => {
      const url = route.request().url();
      if (allow(url)) return route.continue();
      denied.push(url);
      return route.abort();
    });
    const result = await run(await context.newPage()).catch((error) => {
      if (denied.length) throw new Error(`off-origin request: ${denied[0]}`);
      throw error;
    });
    if (denied.length) throw new Error(`off-origin request: ${denied[0]}`);
    return result;
  } finally {
    await context.close();
  }
}

export async function composeRenderCard(browser, picture, template = path.join(root, 'scripts/og-demo.template.html')) {
  const directory = await mkdtemp(path.join(tmpdir(), 'showcase-og-compose-'));
  try {
    const html = path.join(directory, 'index.html');
    const render = path.join(directory, 'render.png');
    await Promise.all([copyFile(template, html), writeFile(render, picture)]);
    const url = pathToFileURL(html).href;
    const allowed = new Set([url, pathToFileURL(render).href]);
    return await isolatedContext(browser, (request) => allowed.has(request), async (page) => {
      await page.goto(url, { waitUntil: 'load' });
      await page.locator('img').evaluate((image) => image.decode());
      return encodeCard(page);
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export async function captureRenderCard(browser, origin, id, { template } = {}) {
  const url = new URL(origin);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.origin !== origin) throw new Error('capture origin must be loopback');
  const { waitForDemoReady } = await import('../tests/share/e2e.mjs');
  const picture = await isolatedContext(browser, (request) => new URL(request).origin === origin, async (page) => {
    const result = await page.goto(new URL(demoPath(id, '/'), origin).href, { waitUntil: 'domcontentloaded', timeout: 180_000 });
    if (!result?.ok()) throw new Error(`capture document HTTP ${result?.status()}`);
    const canvas = await waitForDemoReady(page, id);
    // Hide DOM chrome without changing canvas size, authored camera, materials or lighting.
    await canvas.evaluate((surface) => {
      const visible = new Set();
      for (let node = surface; node; node = node.parentElement ?? node.getRootNode().host) visible.add(node);
      for (const root of new Set([...visible].map((node) => node.getRootNode()))) {
        for (const element of root.querySelectorAll('body *')) {
          if (!visible.has(element) && element instanceof HTMLElement) element.style.visibility = 'hidden';
        }
        if (root instanceof ShadowRoot) {
          for (const element of root.querySelectorAll('*')) {
            if (!visible.has(element) && element instanceof HTMLElement) element.style.visibility = 'hidden';
          }
        }
      }
    });
    return canvas.screenshot({ timeout: 30_000, type: 'png' });
  }, { width: 1200, height: 630 });
  return composeRenderCard(browser, picture, template);
}

export async function writeRenderCard(browser, origin, id, output, options) {
  const bytes = await captureRenderCard(browser, origin, id, options);
  const sha = sha256(bytes);
  const file = `${id}.${sha.slice(0, 10)}.jpg`;
  await mkdir(output, { recursive: true });
  await writeFile(path.join(output, file), bytes);
  for (const old of await readdir(output)) {
    if (old !== file && old.slice(0, -15) === id && /\.[a-f0-9]{10}\.jpg$/.test(old)) await unlink(path.join(output, old));
  }
  return { id, file, sha256: sha, bytes: bytes.length };
}

async function writeSheet(catalog, record, directory) {
  const folder = directory ?? path.join(root, '.render-review');
  await mkdir(folder, { recursive: true });
  const fallback = path.join(directory ?? path.join(root, 'public'), record.fallback.file);
  const renderRoot = directory ?? path.join(root, 'public/og');
  const drafts = directory ? (await readdir(directory)).sort() : [];
  const figures = [];
  async function figure(title, file, card, prefix = '') {
    const bytes = await readFile(file);
    const digest = sha256(bytes);
    const approved = card.approved && card.file === path.basename(file) && card.sha256 === digest;
    const src = escapeHtml(path.relative(folder, file));
    const note = prefix + (approved ? 'Recorded bytes' : 'Approval pending');
    return `<figure><img width="1200" height="630" src="${src}" alt=""><figcaption>${escapeHtml(title)}
      <br>${escapeHtml(note)} · ${bytes.length} bytes<br><code>${digest}</code></figcaption></figure>`;
  }
  figures.push(await figure('Shared fallback card', fallback, record.fallback));
  for (const { id, title } of catalog) {
    const card = Object.hasOwn(record.cards, id) ? record.cards[id] : undefined;
    const candidates = directory
      ? (card ? drafts.filter((name) => name.slice(0, -15) === id && /\.[a-f0-9]{10}\.jpg$/.test(name)) : [])
      : (card?.file ? [card.file] : []);
    if (candidates.length) {
      for (const candidate of candidates) figures.push(await figure(title, path.join(renderRoot, candidate), card, `${id} · `));
      continue;
    }
    const note = directory && card ? 'no candidate in this review directory'
      : `fallback card: ${record.fallbackCard[id] ?? (card ? 'render approval pending' : 'not recorded')}`;
    figures.push(`<p><strong>${escapeHtml(title)}</strong> (${id}) — ${escapeHtml(note)}</p>`);
  }
  const output = path.join(folder, 'og-sheet.html');
  await writeFile(output, `<!doctype html><html lang="en"><meta charset="utf-8"><title>Demo share cards</title>
<style>body{margin:48px auto;max-width:1050px;padding:0 24px;font:16px/1.5 system-ui}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(295px,1fr));gap:20px}figure{margin:0}img{width:100%;height:auto}code{overflow-wrap:anywhere}p{margin:0}</style>
<h1>Demo share cards</h1><p>Review the exact bytes below; a candidate does not indicate release approval.</p><main>${figures.join('\n')}</main></html>`);
  return output;
}

async function main([mode, ...args]) {
  if (mode === '--fallback' && !args.length) {
    const browser = await launchChrome();
    try { console.log(JSON.stringify(await writeFallback(browser), null, 2)); }
    finally { await browser.close(); }
    return;
  }
  const reuse = args.includes('--reuse-dist');
  const reviewAt = args.indexOf('--review-dir');
  const directory = reviewAt < 0 ? undefined : args[reviewAt + 1] && path.resolve(args[reviewAt + 1]);
  if (!mode || mode === '--fallback' || (reviewAt >= 0 && !directory) || (reuse && directory)
    || args.some((arg, index) => arg !== '--reuse-dist' && arg !== '--review-dir' && !(reviewAt >= 0 && index === reviewAt + 1))) {
    throw new Error('Usage: make-og-demo.mjs --fallback | <id>|--all [--reuse-dist | --review-dir <directory>] | --sheet [--review-dir <directory>]');
  }
  const record = JSON.parse(await readFile(path.join(root, 'scripts/share-cards.json'), 'utf8'));
  const { catalog } = await loadShareCatalog();
  if (mode === '--sheet' && !reuse) {
    console.log(await writeSheet(catalog, record, directory));
    return;
  }
  const ids = mode === '--all' ? Object.keys(record.cards) : [mode];
  for (const id of ids) admitRender(id, catalog, record.cards);
  await assertCleanTree();
  if (!reuse) execFileSync('npm', ['run', 'build'], { cwd: root, stdio: 'inherit' });
  const output = directory ?? path.join(root, reuse ? '.render-review/og-draft' : 'public/og');
  const server = await startPagesServer(path.join(root, 'dist'));
  let browser;
  try {
    browser = await launchChrome();
    for (const id of ids) console.log(JSON.stringify(await writeRenderCard(browser, server.origin, id, output)));
    if (directory) await copyFile(path.join(root, 'public', record.fallback.file), path.join(directory, record.fallback.file));
  } finally {
    await browser?.close();
    await server.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  void main(process.argv.slice(2)).catch((error) => { console.error(error.message); process.exitCode = 1; });
}
