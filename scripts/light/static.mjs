// One selected, verified build served from memory. Dev and preview share this responder: the
// listener holds one sealed map of exact responses and never reads the disk, watches files or
// switches backends. After an edit the author stops the server and starts it again.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { hook } from './git-store.mjs';
import { fail, sha256 } from './selection.mjs';

const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8', '.zip': 'application/zip',
};

/**
 * Read every approved emitted file of a verified build exactly once, check those very buffers
 * against the build manifest, and return the private response map. Only `index.html` gets the
 * page aliases; the ZIP is an attachment; build metadata (`light-manifest.json`, `.vite/`) is never
 * served. Every same-origin reference in the page must resolve inside the map.
 */
export function sealResponses(ctx) {
  const manifestBytes = readFileSync(path.join(ctx.out, 'light-manifest.json'));
  const manifest = JSON.parse(manifestBytes.toString('utf8'));
  const map = new Map();
  const put = (route, entry) => {
    if (map.has(route)) fail('build-unservable', `${route} would be served twice`);
    map.set(route, entry);
  };
  for (const [name, record] of Object.entries(manifest.files)) {
    if (name.startsWith('.vite/')) continue;
    const body = readFileSync(path.join(ctx.out, name));
    if (body.byteLength !== record.bytes || sha256(body) !== record.sha256) fail('build-changed', `${name} changed after it was verified; nothing is served. Stop other writers and run npm run light:build again.`);
    const type = types[path.extname(name).toLowerCase()];
    if (!type || !/^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/.test(name)) fail('build-unservable', `${name} has no approved route or type`);
    const entry = { body, type, extra: {} };
    if (name === 'index.html') {
      for (const route of ['/', '/index.html', ctx.route, `${ctx.route}index.html`]) put(route, entry);
    } else if (`/${name}` === ctx.zipRoute) {
      put(ctx.zipRoute, { ...entry, extra: { 'Content-Disposition': `attachment; filename="${ctx.id}-source.zip"` } });
    } else put(`/${name}`, entry);
  }
  const page = map.get('/')?.body.toString('utf8') ?? '';
  if (!page.includes(`data-light-id="${ctx.id}"`)) fail('build-unservable', 'the built page is not this demo');
  for (const [, ref] of page.matchAll(/(?:src|href)="([^"]+)"/g)) {
    if (!map.has(ref)) fail('build-unservable', `the built page references ${ref}, which is not in the selected build`);
  }
  return { map, generation: manifest.generation, manifestSha256: sha256(manifestBytes), zipSha256: manifest.zip.sha256 };
}

const plain = { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const exactPath = /^\/(?:[A-Za-z0-9_-][A-Za-z0-9._-]*\/)*(?:[A-Za-z0-9_-][A-Za-z0-9._-]*)?$/;

/**
 * Bind 127.0.0.1 (port 0 = OS-assigned, otherwise exactly that port, no retry), answer 503 until a
 * self-probe through the same handler (startup-only nonce) has fetched every route of the map and
 * the denials, then expose the map. Returns { origin, port, run, close }. Nothing is announced
 * here; the caller prints the readiness receipt after this resolves.
 */
export async function serveSnapshot({ id, role, sealed, port = 0 }) {
  const { map, generation, manifestSha256, zipSha256 } = sealed;
  const run = randomBytes(16).toString('hex');
  let nonce = randomBytes(24).toString('hex');
  let live = false;
  let bound = 0;
  const readyBody = Buffer.from(JSON.stringify({ id, role, generation, run, manifestSha256, zipSha256 }));
  const deny = (response, status, text) => { response.writeHead(status, plain); response.end(text); };
  const server = http.createServer((request, response) => {
    if (!live && !(nonce && request.headers['x-light-probe'] === nonce)) return deny(response, 503, 'light: starting');
    if (request.method !== 'GET' && request.method !== 'HEAD') return deny(response, 405, 'light: GET or HEAD only');
    const host = request.headers.host;
    if (host !== `127.0.0.1:${bound}` && host !== `localhost:${bound}`) return deny(response, 421, 'light: unexpected Host');
    // Raw path, before any normalization: no query, encoding, dot segments or empty segments.
    const raw = request.url ?? '';
    const entry = raw === '/__light/ready' ? { body: readyBody, type: 'application/json', extra: {} } : exactPath.test(raw) ? map.get(raw) : null;
    if (!entry) return deny(response, 404, 'Not in the selected light workspace');
    response.writeHead(200, {
      'Content-Type': entry.type, 'Content-Length': entry.body.byteLength, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
      'X-Light-Generation': generation, 'X-Light-Run': run, ...entry.extra,
    });
    response.end(request.method === 'HEAD' ? undefined : entry.body);
  });
  server.on('upgrade', (_request, socket) => socket.destroy());
  server.on('connect', (_request, socket) => socket.destroy());
  server.on('clientError', (_error, socket) => socket.destroy());
  await new Promise((resolve, reject) => {
    server.once('error', (error) => reject(error.code === 'EADDRINUSE'
      ? Object.assign(new Error(`port ${port} on 127.0.0.1 is in use; stop what uses it or pass another --port (0 picks a free one)`), { code: 'port-in-use' }) : error));
    server.listen(port, '127.0.0.1', resolve);
  });
  bound = server.address().port;
  const origin = `http://127.0.0.1:${bound}`;
  const close = () => new Promise((resolve) => { live = false; server.close(() => resolve()); server.closeAllConnections(); });
  try {
    await probe(origin, nonce, { map, run, generation, readyBody, id });
  } catch (error) { await close(); throw error; }
  nonce = null;
  live = true;
  return { origin, port: bound, run, close };
}

/** Real requests through the bound handler: every route exact, the denials denied. */
async function probe(origin, nonce, { map, run, generation, readyBody, id }) {
  const bad = (message) => Object.assign(new Error(`startup self-check failed: ${message}`), { code: 'self-check' });
  hook('serve-probe', { origin });
  const get = (route, { method = 'GET', withNonce = true } = {}) => fetch(origin + route, { method, headers: withNonce ? { 'x-light-probe': nonce } : {} });
  if ((await get('/', { withNonce: false })).status !== 503) throw bad('content answered before readiness');
  for (const [route, entry] of map) {
    const response = await get(route);
    const body = Buffer.from(await response.arrayBuffer());
    if (response.status !== 200 || !body.equals(entry.body)) throw bad(`${route} answered ${response.status} with other bytes`);
    if (response.headers.get('content-type') !== entry.type || response.headers.get('x-light-generation') !== generation || response.headers.get('x-light-run') !== run) throw bad(`${route} headers`);
  }
  if (!Buffer.from(await (await get('/__light/ready')).arrayBuffer()).equals(readyBody)) throw bad('readiness tuple');
  for (const route of ['/light-manifest.json', '/.vite/manifest.json', '/?probe', `/demo/${id}`, '/%2e%2e/package.json']) {
    if ((await get(route)).status !== 404) throw bad(`${route} was not denied`);
  }
}
