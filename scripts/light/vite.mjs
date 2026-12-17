// Programmatic Vite for one generation: configFile:false, publicDir:false, private cache, an exact
// pre-static allow gate for dev and an emitted allow-set for preview. This controls which trusted,
// pinned project files are served; it is not a security sandbox for untrusted code.
import assert from 'node:assert/strict';
import { lstatSync, readFileSync, readdirSync, realpathSync, renameSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { randomBytes, randomUUID } from 'node:crypto';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readJson, sha256 } from './selection.mjs';
import { createArchive } from './export.mjs';

export async function loadTools(depsDir) {
  const nm = path.join(depsDir, 'node_modules');
  const vite = await import(pathToFileURL(path.join(nm, 'vite/dist/node/index.js')).href);
  const ts = (await import(pathToFileURL(path.join(nm, 'typescript/lib/typescript.js')).href)).default;
  return { vite, ts, nm: realpathSync(nm) };
}

const slash = (file) => file.split(path.sep).join('/');
const contentType = (file) => (/\.webp$/.test(file) ? 'image/webp' : /\.png$/.test(file) ? 'image/png'
  : /\.jpe?g$/.test(file) ? 'image/jpeg' : /\.svg$/.test(file) ? 'image/svg+xml' : 'application/octet-stream');

export function context(gen, tools) {
  const serveRoot = realpathSync(path.join(gen.dir, 'serve'));
  const files = new Set(Object.keys(gen.manifest.serve).map((name) => path.join(serveRoot, name)));
  const assetMap = new Map(Object.keys(gen.manifest.assets).map((route) => [route, path.join(gen.dir, 'assets', route.slice(1))]));
  const framework = readJson('framework.json');
  const allowedBare = new Set(framework.packageImports);
  const threeRoot = path.join(tools.nm, 'three');
  const dependencyFiles = new Set([path.join(threeRoot, 'build/three.module.js'),
    ...framework.packageImports.filter((spec) => spec.startsWith('three/')).map((spec) => path.join(threeRoot, spec.slice('three/'.length)))]);
  const viteClient = new Set(['client.mjs', 'env.mjs'].map((file) => path.join(tools.nm, 'vite/dist/client', file)));
  mkdirSync(gen.cache, { recursive: true });
  return {
    ...gen, id: gen.manifest.id, root: serveRoot, cache: realpathSync(gen.cache), files, assetMap, allowedBare,
    dependencyFiles, viteClient, tools, route: `/demo/${gen.manifest.id}/`, zipRoute: `/source/${gen.manifest.id}.zip`,
  };
}

function isExactReal(file, set) {
  if (!set.has(file)) return false;
  try { return lstatSync(file).isFile() && realpathSync(file) === file; } catch { return false; }
}

function optimizerFiles(ctx) {
  try {
    const md = JSON.parse(readFileSync(path.join(ctx.cache, 'deps/_metadata.json'), 'utf8'));
    return new Set(Object.values({ ...md.optimized, ...md.chunks }).map((record) => path.join(ctx.cache, 'deps', record.file)));
  } catch (error) {
    if (error.code === 'ENOENT') return new Set();
    throw error;
  }
}

function devAllowed(ctx, pathname, query) {
  if ([...query.keys()].some((key) => !['import', 'direct', 'url', 't', 'v'].includes(key))) return false;
  if (pathname === '/@vite/client' || pathname === '/@vite/env') return true;
  const file = pathname.startsWith('/@fs/') ? path.resolve('/', pathname.slice(5)) : path.join(ctx.root, pathname);
  if (file !== path.resolve(file)) return false;
  if (isExactReal(file, ctx.files) || isExactReal(file, ctx.viteClient)) return true;
  if (file.startsWith(ctx.cache + path.sep)) {
    const managed = optimizerFiles(ctx);
    if (isExactReal(file, managed)) return true;
    if (file.endsWith('.map') && managed.has(file.slice(0, -4))) return isExactReal(file, new Set([file]));
  }
  return false;
}

const notFound = (response) => { response.writeHead(404, { 'Content-Type': 'text/plain' }); response.end('Not in the selected light workspace'); };
const reply = (response, type, body, extra = {}) => { response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store', ...extra }); response.end(body); };

function middleware(ctx, { zipBytes, previewAllowed, requestLog }) {
  return (request, response, next) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') return notFound(response);
    const url = new URL(request.url, 'http://127.0.0.1');
    let name;
    try { name = decodeURIComponent(url.pathname); } catch { return notFound(response); }
    if (!name.startsWith('/') || name.includes('\\') || name.includes('\0') || name.split('/').includes('..')) return notFound(response);
    requestLog?.push(`${request.method} ${request.url}`);
    if (name === '/' || name === ctx.route || name === `${ctx.route}index.html` || name === '/index.html') {
      if (url.search) return notFound(response);
      request.url = '/index.html';
      return next();
    }
    if (name === ctx.zipRoute && !url.search && zipBytes) {
      return reply(response, 'application/zip', zipBytes, { 'Content-Disposition': `attachment; filename="${ctx.id}-source.zip"` });
    }
    if (previewAllowed) return previewAllowed.has(name) && !url.search ? next() : notFound(response);
    if (ctx.assetMap.has(name) && !url.search) {
      const asset = ctx.assetMap.get(name);
      return reply(response, contentType(asset), readFileSync(asset));
    }
    return devAllowed(ctx, name, url.searchParams) ? next() : notFound(response);
  };
}

function options(ctx, port, handlers, onModule, { clientPort } = {}) {
  const plugin = {
    name: 'light-selected-only', enforce: 'pre',
    configureServer(server) { server.middlewares.use(middleware(ctx, handlers)); },
    configurePreviewServer(server) { server.middlewares.use(middleware(ctx, handlers)); },
    load(raw) {
      const file = raw.split('?')[0];
      if (raw.startsWith('\0vite/')) return undefined;
      if (isExactReal(file, ctx.files) || isExactReal(file, ctx.dependencyFiles) || isExactReal(file, ctx.viteClient)) return undefined;
      if (file.startsWith(ctx.cache + path.sep) && isExactReal(file, optimizerFiles(ctx))) return undefined;
      if (file === path.join(ctx.root, 'index.html')) return undefined;
      throw new Error(`unapproved Vite load: ${raw}`);
    },
    resolveId(source, importer) {
      if (source.startsWith('.') || source.startsWith('/') || source.startsWith('\0') || !importer) return null;
      if (!ctx.allowedBare.has(source.split('?')[0]) && !source.startsWith('vite/')) throw new Error(`unapproved package import ${source} from ${importer}`);
      return null;
    },
    moduleParsed(info) { onModule?.(info.id); },
  };
  return {
    configFile: false, envFile: false, root: ctx.root, cacheDir: ctx.cache, publicDir: false, base: '/', appType: 'mpa',
    logLevel: process.env.LIGHT_VITE_LOG ?? 'warn', clearScreen: false,
    plugins: [plugin],
    optimizeDeps: { entries: ['index.html'], include: [...ctx.allowedBare] },
    server: { host: '127.0.0.1', port, strictPort: true, hmr: { host: '127.0.0.1', ...(clientPort ? { clientPort } : {}) },
      fs: { strict: true, allow: [ctx.root, ctx.cache, path.join(ctx.tools.nm, 'vite/dist/client')] } },
    preview: { host: '127.0.0.1', port, strictPort: true },
    build: { outDir: ctx.out, emptyOutDir: false, manifest: true, target: 'es2020', assetsInlineLimit: 0,
      rollupOptions: { input: path.join(ctx.root, 'index.html') } },
  };
}

function walk(root, prefix = '') {
  const result = [];
  for (const entry of readdirSync(path.join(root, prefix), { withFileTypes: true })) {
    const name = path.join(prefix, entry.name);
    if (entry.isDirectory()) result.push(...walk(root, name));
    else if (entry.isFile()) result.push(slash(name));
    else throw new Error(`unexpected output entry: ${name}`);
  }
  return result.sort();
}

/** Build evidence lives beside (not inside) the output: the admitted token's manifest and ZIP digests. */
const evidenceFile = (out) => `${out}.evidence.json`;

/**
 * Exact output set and digests against the manifest, the manifest against the separately written
 * evidence for this token, its id/route against the generation, and the ZIP against an archive
 * regenerated from the generation's authored inputs. Returns a problem string or null.
 */
export async function verifyBuild(ctx) {
  const out = ctx.out;
  let manifest; let raw; let evidence;
  try { raw = readFileSync(path.join(out, 'light-manifest.json')); manifest = JSON.parse(raw.toString('utf8')); } catch { return 'light-manifest.json unreadable'; }
  try { evidence = JSON.parse(readFileSync(evidenceFile(out), 'utf8')); } catch { return 'build evidence missing'; }
  if (manifest.generation !== ctx.generation || evidence.generation !== ctx.generation) return `built from generation ${manifest.generation}`;
  if (evidence.manifestSha256 !== sha256(raw)) return 'light-manifest.json differs from its build evidence';
  if (manifest.id !== ctx.id || manifest.route !== ctx.route || manifest.zip?.route !== ctx.zipRoute) return 'manifest id/route differ from the generation';
  const zipName = ctx.zipRoute.slice(1);
  if (!manifest.files[zipName] || !manifest.files['index.html']) return 'manifest lacks the page or the ZIP';
  const expectedZip = sha256(await createArchive(ctx));
  if (manifest.zip.sha256 !== expectedZip || evidence.zipSha256 !== expectedZip || manifest.files[zipName].sha256 !== expectedZip) return 'ZIP differs from the archive of this generation';
  const present = walk(out).filter((name) => name !== 'light-manifest.json').sort();
  const expected = Object.keys(manifest.files).sort();
  if (JSON.stringify(present) !== JSON.stringify(expected)) return 'output file set differs from the manifest';
  for (const [name, record] of Object.entries(manifest.files)) {
    if (sha256(readFileSync(path.join(out, name))) !== record.sha256) return `${name} differs from the manifest`;
  }
  return null;
}

/**
 * Build one generation into private staging, record exactly what Rollup emitted plus the selected
 * public assets and the ZIP, verify the staging tree equals that set, then promote atomically.
 * Existing output is reused only after full verification; otherwise it is quarantined (never
 * deleted) and rebuilt.
 */
export async function buildSelected(ctx, { readers = () => [] } = {}) {
  let quarantined = null;
  if (existsSync(ctx.out)) {
    let problem;
    try { problem = await verifyBuild(ctx); } catch (error) { problem = error.message; }
    if (!problem) return { ...JSON.parse(readFileSync(path.join(ctx.out, 'light-manifest.json'), 'utf8')), reused: true };
    // Never move output out from under a running preview that holds a reader lease on it.
    const held = readers();
    if (held.length) throw Object.assign(new Error(`build output ${ctx.out} no longer verifies (${problem}) but is being served by ${held.map((r) => `pid ${r.owner?.pid}`).join(', ')}; it is not replaced underneath it. Stop the preview, then build again.`), { code: 'build-live' });
    quarantined = `${ctx.out}.quarantine-${randomUUID()}`;
    renameSync(ctx.out, quarantined);
  }
  const staging = `${ctx.out}.staging-${randomUUID()}`;
  const modules = new Set();
  const result = await ctx.tools.vite.build(options({ ...ctx, out: staging }, 0, {}, (id) => modules.add(id)));
  const emitted = new Set((Array.isArray(result) ? result : [result]).flatMap((item) => item.output.map((chunk) => chunk.fileName)));
  const zip = await createArchive(ctx);
  const emit = (name, bytes) => {
    const full = path.join(staging, name);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, bytes, { flag: 'wx' });
    emitted.add(name);
  };
  emit(ctx.zipRoute.slice(1), zip);
  for (const [route, file] of ctx.assetMap) emit(route.slice(1), readFileSync(file));
  emitted.add('.vite/manifest.json');
  const present = walk(staging);
  const stray = present.filter((name) => !emitted.has(name));
  const absent = [...emitted].filter((name) => !present.includes(name));
  assert(!stray.length && !absent.length, `build output differs from the emitted set (stray ${stray.join(', ')}; missing ${absent.join(', ')}); staging kept at ${staging}`);
  const files = {};
  for (const name of [...emitted].sort()) {
    const bytes = readFileSync(path.join(staging, name));
    files[name] = { sha256: sha256(bytes), bytes: bytes.byteLength };
  }
  const moduleNames = [...modules].map((id) => (id.startsWith(ctx.root + path.sep) ? `app:${slash(path.relative(ctx.root, id))}`
    : id.startsWith(ctx.tools.nm + path.sep) ? `dep:${slash(path.relative(ctx.tools.nm, id))}` : id)).sort();
  const manifest = { schemaVersion: 2, id: ctx.id, generation: ctx.generation, route: ctx.route, modules: moduleNames,
    public: [...ctx.assetMap.keys()], zip: { route: ctx.zipRoute, sha256: sha256(zip), bytes: zip.byteLength }, files };
  const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 2) + '\n');
  writeFileSync(path.join(staging, 'light-manifest.json'), manifestBytes, { flag: 'wx' });
  if (existsSync(evidenceFile(ctx.out))) renameSync(evidenceFile(ctx.out), `${evidenceFile(ctx.out)}.quarantine-${randomUUID()}`);
  renameSync(staging, ctx.out);
  // Evidence last: an interrupted promotion has no evidence and is never reused.
  writeFileSync(evidenceFile(ctx.out), JSON.stringify({ generation: ctx.generation, manifestSha256: sha256(manifestBytes), zipSha256: manifest.zip.sha256 }) + '\n', { flag: 'wx' });
  return { ...manifest, quarantined };
}

/** Vite treats port 0 as "default"; resolve a free loopback port explicitly (strictPort stays on). */
export function freePort(port) {
  if (port) return Promise.resolve(port);
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => { const { port: free } = probe.address(); probe.close(() => resolve(free)); });
  });
}

export async function startDev(ctx, { port: requested = 0, requestLog, clientPort } = {}) {
  const port = await freePort(requested);
  const zipBytes = await createArchive(ctx);
  const config = options(ctx, port, { zipBytes, requestLog }, undefined, { clientPort });
  // Prewarm the exact optimizer graph before listening: no cache wildcard is ever needed.
  const metadata = await ctx.tools.vite.optimizeDeps(await ctx.tools.vite.resolveConfig(config, 'serve'));
  assert(Object.keys(metadata.optimized).every((spec) => ctx.allowedBare.has(spec)), 'optimizer discovered a foreign package specifier');
  const server = await ctx.tools.vite.createServer(config);
  try { await server.listen(); } catch (error) { await server.close(); throw error; }
  return { origin: `http://127.0.0.1:${server.httpServer.address().port}`, port: server.httpServer.address().port, server, zipBytes, close: () => server.close() };
}

const invalid = (message) => Object.assign(new Error(message), { code: 'candidate-invalid' });

async function getFrom(base, route, headers = {}) {
  const response = await fetch(`${base}${route}`, { headers });
  const body = Buffer.from(await response.arrayBuffer());
  if (response.status !== 200) throw invalid(`candidate answered ${response.status} for ${route}: ${body.toString('utf8').slice(0, 300)}`);
  return { body, type: response.headers.get('content-type') ?? '' };
}

/**
 * Fresh Vite HMR WebSocket on `port`: the upgrade must be accepted (101) and the server's first
 * message must be `connected`. With `origin` the request carries the page's token like a browser.
 */
export function hmrHandshake(port, { origin = null, token = null } = {}) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1');
    let buffer = Buffer.alloc(0);
    const done = (error, value) => { clearTimeout(timer); socket.destroy(); if (error) reject(error); else resolve(value); };
    const timer = setTimeout(() => done(invalid(`no HMR handshake on port ${port}`)), 15_000);
    socket.on('connect', () => socket.write([`GET /${token ? `?token=${encodeURIComponent(token)}` : ''} HTTP/1.1`, `Host: 127.0.0.1:${port}`, 'Upgrade: websocket', 'Connection: Upgrade',
      `Sec-WebSocket-Key: ${randomBytes(16).toString('base64')}`, 'Sec-WebSocket-Version: 13', 'Sec-WebSocket-Protocol: vite-hmr', ...(origin ? [`Origin: ${origin}`] : []), '', ''].join('\r\n')));
    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      const end = buffer.indexOf('\r\n\r\n');
      if (end < 0) return;
      if (!/^HTTP\/1\.1 101/.test(buffer.subarray(0, end).toString('latin1'))) return done(invalid(`HMR upgrade refused: ${buffer.subarray(0, end).toString('latin1').split('\r\n')[0]}`));
      const frame = buffer.subarray(end + 4);
      if (frame.length < 2) return;
      const length = frame[1] & 0x7f;
      if (length > 125) return done(invalid('unexpected first HMR frame'));
      if (frame.length < 2 + length) return;
      let message;
      try { message = JSON.parse(frame.subarray(2, 2 + length).toString('utf8')); } catch { return done(invalid('unreadable first HMR message')); }
      return message.type === 'connected' ? done(null, message) : done(invalid(`first HMR message is ${message.type}`));
    });
    socket.on('error', (error) => done(invalid(`HMR connection failed: ${error.message}`)));
  });
}

/**
 * Candidate gate before a switch, as real requests against the candidate's own listener: the exact
 * route answers with this demo; every selected module and stylesheet is served through its
 * transform pipeline; every selected public asset answers with exactly the generation's bytes; the
 * local ZIP is the generation's archive; and a fresh HMR WebSocket is accepted.
 */
export async function probe(backend, ctx) {
  const base = `http://127.0.0.1:${backend.port}`;
  if (!(await getFrom(base, ctx.route)).body.toString('utf8').includes(`data-light-id="${ctx.id}"`)) throw invalid('candidate page is not this demo');
  const served = Object.keys(ctx.manifest.serve).sort();
  for (const name of served.filter((item) => /\.(?:ts|js|mjs)$/.test(item))) await getFrom(base, `/${name}`);
  for (const name of served.filter((item) => item.endsWith('.css'))) {
    const { body, type } = await getFrom(base, `/${name}?direct`, { Accept: 'text/css' });
    if (!type.startsWith('text/css') || !body.length) throw invalid(`stylesheet /${name} answered ${type || 'no type'} (${body.length} B)`);
  }
  for (const [route, digest] of Object.entries(ctx.manifest.assets)) {
    if (sha256((await getFrom(base, route)).body) !== digest) throw invalid(`asset ${route} differs from the generation's bytes`);
  }
  if (!(await getFrom(base, ctx.zipRoute)).body.equals(backend.zipBytes)) throw invalid('candidate ZIP differs');
  await hmrHandshake(backend.port);
}

/**
 * After the public switch: the stable origin answers the route with this demo, serves the
 * candidate's own transformed entry module and ZIP, and a fresh page-style HMR connection (the
 * client module's token, the page's Origin) is accepted through the same public address.
 */
export async function probePublic(front, backend, ctx) {
  const direct = `http://127.0.0.1:${backend.port}`;
  if (!(await getFrom(front.origin, ctx.route)).body.toString('utf8').includes(`data-light-id="${ctx.id}"`)) throw invalid('public route is not this demo');
  const entry = '/src/light/entry.ts';
  if (!(await getFrom(front.origin, entry)).body.equals((await getFrom(direct, entry)).body)) throw invalid('public origin does not serve the adopted candidate');
  if (!(await getFrom(front.origin, ctx.zipRoute)).body.equals(backend.zipBytes)) throw invalid('public ZIP is not the adopted generation\'s');
  const client = (await getFrom(front.origin, '/@vite/client')).body.toString('utf8');
  const token = /const wsToken = "([^"]*)"/.exec(client)?.[1] ?? null;
  await hmrHandshake(front.port, { origin: front.origin, token });
}

/**
 * Stable public loopback listener. It forwards HTTP and WebSocket upgrades to the current backend;
 * `switchTo` changes the backend atomically for new requests, so the public address never closes
 * while a replacement is prepared, and a failed candidate never becomes reachable.
 */
export async function startFront(requested = 0) {
  let target = null;
  const server = http.createServer((request, response) => {
    if (!target) { response.writeHead(503, { 'Content-Type': 'text/plain' }); response.end('starting'); return; }
    const upstream = http.request({ host: '127.0.0.1', port: target.port, method: request.method, path: request.url, headers: request.headers }, (reply) => {
      response.writeHead(reply.statusCode, reply.headers);
      reply.pipe(response);
    });
    upstream.on('error', () => { if (!response.headersSent) response.writeHead(502); response.end(); });
    request.pipe(upstream);
  });
  server.on('upgrade', (request, socket, head) => {
    if (!target) { socket.destroy(); return; }
    const upstream = net.connect(target.port, '127.0.0.1', () => {
      const lines = [`${request.method} ${request.url} HTTP/${request.httpVersion}`];
      for (let i = 0; i < request.rawHeaders.length; i += 2) lines.push(`${request.rawHeaders[i]}: ${request.rawHeaders[i + 1]}`);
      upstream.write(`${lines.join('\r\n')}\r\n\r\n`);
      if (head?.length) upstream.write(head);
      socket.pipe(upstream).pipe(socket);
    });
    upstream.on('error', () => socket.destroy());
    socket.on('error', () => upstream.destroy());
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(requested, '127.0.0.1', resolve); });
  const { port } = server.address();
  return {
    port, origin: `http://127.0.0.1:${port}`,
    switchTo(backend) { target = backend; },
    close: () => new Promise((resolve) => { server.close(() => resolve()); server.closeAllConnections?.(); }),
  };
}

export async function startPreview(ctx, { port: requested = 0, requestLog } = {}) {
  const port = await freePort(requested);
  const problem = await verifyBuild(ctx);
  assert(!problem, `build output is not the verified build of generation ${ctx.generation}: ${problem}; rebuild`);
  const manifest = JSON.parse(readFileSync(path.join(ctx.out, 'light-manifest.json'), 'utf8'));
  for (const [name, record] of Object.entries(manifest.files)) {
    assert.equal(sha256(readFileSync(path.join(ctx.out, name))), record.sha256, `build output ${name} changed after build`);
  }
  const previewAllowed = new Set(Object.keys(manifest.files).filter((name) => name !== 'light-manifest.json' && name !== 'index.html' && !name.startsWith('.vite/')).map((name) => `/${name}`));
  const zipBytes = readFileSync(path.join(ctx.out, ctx.zipRoute.slice(1)));
  const server = await ctx.tools.vite.preview(options(ctx, port, { previewAllowed, requestLog, zipBytes }));
  return {
    origin: `http://127.0.0.1:${server.httpServer.address().port}`,
    close: () => new Promise((resolve, reject) => server.httpServer.close((error) => (error ? reject(error) : resolve()))),
  };
}
