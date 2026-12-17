// Programmatic Vite for one generation: configFile:false, publicDir:false, private cache, an exact
// pre-static allow gate for dev and an emitted allow-set for preview. This controls which trusted,
// pinned project files are served; it is not a security sandbox for untrusted code.
import assert from 'node:assert/strict';
import { lstatSync, readFileSync, readdirSync, realpathSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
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

function options(ctx, port, handlers, onModule) {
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
    server: { host: '127.0.0.1', port, strictPort: true, hmr: { host: '127.0.0.1' },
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

export async function buildSelected(ctx) {
  if (existsSync(path.join(ctx.out, 'light-manifest.json'))) return JSON.parse(readFileSync(path.join(ctx.out, 'light-manifest.json'), 'utf8'));
  assert(!existsSync(ctx.out) || readdirSync(ctx.out).length === 0, `incomplete build output at ${ctx.out}; remove it and rebuild`);
  const modules = new Set();
  await ctx.tools.vite.build(options(ctx, 0, {}, (id) => modules.add(id)));
  const zip = await createArchive(ctx);
  const emit = (name, bytes) => {
    const full = path.join(ctx.out, name);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, bytes, { flag: 'wx' });
  };
  emit(ctx.zipRoute.slice(1), zip);
  for (const [route, file] of ctx.assetMap) emit(route.slice(1), readFileSync(file));
  const files = {};
  for (const name of walk(ctx.out)) {
    if (name.startsWith('.vite/')) continue;
    const bytes = readFileSync(path.join(ctx.out, name));
    files[name] = { sha256: sha256(bytes), bytes: bytes.byteLength };
  }
  const moduleNames = [...modules].map((id) => (id.startsWith(ctx.root + path.sep) ? `app:${slash(path.relative(ctx.root, id))}`
    : id.startsWith(ctx.tools.nm + path.sep) ? `dep:${slash(path.relative(ctx.tools.nm, id))}` : id)).sort();
  const manifest = { schemaVersion: 1, id: ctx.id, generation: ctx.generation, route: ctx.route, modules: moduleNames,
    public: [...ctx.assetMap.keys()], zip: { route: ctx.zipRoute, sha256: sha256(zip), bytes: zip.byteLength }, files };
  emit('light-manifest.json', JSON.stringify(manifest, null, 2) + '\n');
  return manifest;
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

export async function startDev(ctx, { port: requested = 0, requestLog } = {}) {
  const port = await freePort(requested);
  const zipBytes = await createArchive(ctx);
  const config = options(ctx, port, { zipBytes, requestLog });
  // Prewarm the exact optimizer graph before listening: no cache wildcard is ever needed.
  const metadata = await ctx.tools.vite.optimizeDeps(await ctx.tools.vite.resolveConfig(config, 'serve'));
  assert(Object.keys(metadata.optimized).every((spec) => ctx.allowedBare.has(spec)), 'optimizer discovered a foreign package specifier');
  const server = await ctx.tools.vite.createServer(config);
  try { await server.listen(); } catch (error) { await server.close(); throw error; }
  return { origin: `http://127.0.0.1:${server.httpServer.address().port}`, server, close: () => server.close() };
}

export async function startPreview(ctx, { port: requested = 0, requestLog } = {}) {
  const port = await freePort(requested);
  const manifest = JSON.parse(readFileSync(path.join(ctx.out, 'light-manifest.json'), 'utf8'));
  assert.equal(manifest.generation, ctx.generation, 'build output is from another generation; rebuild');
  for (const [name, record] of Object.entries(manifest.files)) {
    assert.equal(sha256(readFileSync(path.join(ctx.out, name))), record.sha256, `build output ${name} changed after build`);
  }
  const previewAllowed = new Set(Object.keys(manifest.files).filter((name) => name !== 'light-manifest.json' && name !== 'index.html').map((name) => `/${name}`));
  const zipBytes = readFileSync(path.join(ctx.out, ctx.zipRoute.slice(1)));
  const server = await ctx.tools.vite.preview(options(ctx, port, { previewAllowed, requestLog, zipBytes }));
  return {
    origin: `http://127.0.0.1:${server.httpServer.address().port}`,
    close: () => new Promise((resolve, reject) => server.httpServer.close((error) => (error ? reject(error) : resolve()))),
  };
}
