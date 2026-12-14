import { createHash } from 'node:crypto';
import { readFile, readdir, unlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inspectJpeg } from './share-html.mjs';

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

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] !== '--fallback') throw new Error('Usage: make-og-demo.mjs --fallback');
  const browser = await launchChrome();
  try { console.log(JSON.stringify(await writeFallback(browser), null, 2)); }
  finally { await browser.close(); }
}
