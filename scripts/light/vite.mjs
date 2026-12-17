// Programmatic Vite build of one generation: configFile:false, envFile:false, publicDir:false,
// private cache, no source maps, an exact load/resolve allow-list. There is no Vite dev server or
// optimizer on any light path: dev and preview both serve a verified build from memory
// (static.mjs). This controls which trusted, pinned project files are built; it is not a security
// sandbox for untrusted code.
import assert from 'node:assert/strict';
import { lstatSync, readFileSync, readdirSync, realpathSync, renameSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { hook } from './git-store.mjs';
import { readJson, sha256 } from './selection.mjs';
import { createArchive } from './export.mjs';

export async function loadTools(depsDir) {
  const nm = path.join(depsDir, 'node_modules');
  const vite = await import(pathToFileURL(path.join(nm, 'vite/dist/node/index.js')).href);
  const ts = (await import(pathToFileURL(path.join(nm, 'typescript/lib/typescript.js')).href)).default;
  return { vite, ts, nm: realpathSync(nm) };
}

const slash = (file) => file.split(path.sep).join('/');

export function context(gen, tools) {
  const serveRoot = realpathSync(path.join(gen.dir, 'serve'));
  const files = new Set(Object.keys(gen.manifest.serve).map((name) => path.join(serveRoot, name)));
  const assetMap = new Map(Object.keys(gen.manifest.assets).map((route) => [route, path.join(gen.dir, 'assets', route.slice(1))]));
  const framework = readJson('framework.json');
  const allowedBare = new Set(framework.packageImports);
  const threeRoot = path.join(tools.nm, 'three');
  const dependencyFiles = new Set([path.join(threeRoot, 'build/three.module.js'),
    ...framework.packageImports.filter((spec) => spec.startsWith('three/')).map((spec) => path.join(threeRoot, spec.slice('three/'.length)))]);
  mkdirSync(gen.cache, { recursive: true });
  return {
    ...gen, id: gen.manifest.id, root: serveRoot, cache: realpathSync(gen.cache), files, assetMap, allowedBare,
    dependencyFiles, tools, route: `/demo/${gen.manifest.id}/`, zipRoute: `/source/${gen.manifest.id}.zip`,
  };
}

function isExactReal(file, set) {
  if (!set.has(file)) return false;
  try { return lstatSync(file).isFile() && realpathSync(file) === file; } catch { return false; }
}

function options(ctx, onModule) {
  const plugin = {
    name: 'light-selected-only', enforce: 'pre',
    load(raw) {
      const file = raw.split('?')[0];
      if (raw.startsWith('\0vite/')) return undefined;
      if (isExactReal(file, ctx.files) || isExactReal(file, ctx.dependencyFiles)) return undefined;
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
    build: { outDir: ctx.out, emptyOutDir: false, manifest: true, target: 'es2020', assetsInlineLimit: 0, sourcemap: false, copyPublicDir: false,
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
  return selectedEdges(ctx, manifest, (name) => readFileSync(path.join(out, name)));
}

/**
 * Selected inputs that must reach the page by their actual emitted URL: every public asset at its
 * exact route with the generation's bytes; every non-code module asset (e.g. NOTICE.txt imported
 * with `new URL(..., import.meta.url)`) as exactly one emitted file with the input's digest whose
 * hashed name a selected chunk references; both stylesheets in the module graph and their emitted
 * CSS linked by the page. Returns a problem string or null.
 */
function selectedEdges(ctx, manifest, read) {
  const emitted = Object.keys(manifest.files);
  for (const [route, digest] of Object.entries(ctx.manifest.assets)) {
    if (manifest.files[route.slice(1)]?.sha256 !== digest) return `public asset ${route} is not the generation's bytes`;
  }
  const js = emitted.filter((name) => name.endsWith('.js')).map((name) => read(name).toString('utf8'));
  if (!js.length) return 'no JavaScript was emitted';
  for (const [input, digest] of Object.entries(ctx.manifest.serve)) {
    if (/\.(?:ts|js|mjs|css|html|json)$/.test(input)) continue;
    const hits = emitted.filter((name) => name.startsWith('assets/') && manifest.files[name].sha256 === digest);
    if (hits.length !== 1) return `${input} was emitted ${hits.length} times (expected exactly one hashed asset)`;
    if (!js.some((text) => text.includes(path.posix.basename(hits[0])))) return `${input} (${hits[0]}) is not referenced by any selected chunk`;
  }
  const page = read('index.html').toString('utf8');
  const css = emitted.filter((name) => name.endsWith('.css'));
  const inputs = Object.keys(ctx.manifest.serve).filter((name) => name.endsWith('.css'));
  if (inputs.length && !css.length) return 'selected stylesheets produced no CSS';
  for (const input of inputs) if (!manifest.modules.includes(`app:${input}`)) return `${input} is not in the module graph`;
  for (const name of css) if (!page.includes(`href="/${name}"`)) return `${name} is not linked by the page`;
  return null;
}

/**
 * Build one generation into private staging, record exactly what Rollup emitted plus the selected
 * public assets and the ZIP, verify the staging tree equals that set, then promote atomically.
 * Existing output is reused only after full verification; otherwise it is quarantined (never
 * deleted) and rebuilt.
 */
export async function buildSelected(ctx) {
  let quarantined = null;
  if (existsSync(ctx.out)) {
    let problem;
    try { problem = await verifyBuild(ctx); } catch (error) { problem = error.message; }
    if (!problem) return { ...JSON.parse(readFileSync(path.join(ctx.out, 'light-manifest.json'), 'utf8')), reused: true };
    // A running server holds its own sealed copy in memory: moving this output aside cannot change it.
    quarantined = `${ctx.out}.quarantine-${randomUUID()}`;
    renameSync(ctx.out, quarantined);
  }
  const staging = `${ctx.out}.staging-${randomUUID()}`;
  const modules = new Set();
  const result = await ctx.tools.vite.build(options({ ...ctx, out: staging }, (id) => modules.add(id)));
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
  const edge = selectedEdges(ctx, manifest, (name) => readFileSync(path.join(staging, name)));
  assert(!edge, `selected build is incomplete: ${edge}; staging kept at ${staging}`);
  const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 2) + '\n');
  writeFileSync(path.join(staging, 'light-manifest.json'), manifestBytes, { flag: 'wx' });
  if (existsSync(evidenceFile(ctx.out))) renameSync(evidenceFile(ctx.out), `${evidenceFile(ctx.out)}.quarantine-${randomUUID()}`);
  renameSync(staging, ctx.out);
  hook('build-promoted', { out: ctx.out });
  // Evidence last: an interrupted promotion has no evidence and is never reused.
  writeFileSync(evidenceFile(ctx.out), JSON.stringify({ generation: ctx.generation, manifestSha256: sha256(manifestBytes), zipSha256: manifest.zip.sha256 }) + '\n', { flag: 'wx' });
  return { ...manifest, quarantined };
}
