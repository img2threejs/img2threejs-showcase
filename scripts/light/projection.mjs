// Serving generations: an immutable, content-addressed copy of exactly the selected runtime files
// (with the three projected host files) plus the authored archive inputs. Dev/build/preview/export
// and typecheck all consume one generation id, so a concurrent sync can never mix inputs.
import { existsSync, mkdirSync, readFileSync, readdirSync, readlinkSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  describe, diskIO, fail, projectHost, projectRegistry, readJson, registryPath, sha256,
} from './selection.mjs';
import { dirtyEntries, git, isLocked, readJsonFile, writeJsonAtomic, fsyncDir } from './git-store.mjs';
import { toolRoot } from './selection.mjs';

const archiveTooling = ['package.json', 'scripts/source-archives.mjs', 'scripts/source-release.mjs', 'scripts/source-package/example.template', 'scripts/source-package/index.template',
  'scripts/source-package/robot-example.template', 'scripts/source-package/robot-index.template'];

/** The host keeps importing '../source-download'; in light mode that module is the local provider. */
export const sourceDownloadShim = "export { downloadShowcaseSource } from './light/local-source-download';\nexport type { ShowcaseSourceDownload } from './light/local-source-download';\n";

export function lightIndexHtml(id, title) {
  const esc = (value) => String(value).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  return `<!doctype html>\n<html lang="en" data-light-id="${esc(id)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title ?? id)} · light workspace</title></head><body><div id="app"></div><script type="module" src="/src/light/entry.ts"></script></body></html>\n`;
}

/** Files of one generation, keyed by served path (relative to the serve root). */
/** Digest of the running light tooling: a different tool is a different generation. */
export function toolDigest() {
  const names = readJson('framework.json').tooling.filter((name) => name.startsWith('scripts/light/')).sort();
  return sha256(names.map((name) => `${name}\0${sha256(readFileSync(path.join(toolRoot, name)))}`).join('\n'));
}

export function planGeneration(ts, worktree, id, trackedSelection = [], identity = {}) {
  const io = diskIO(worktree);
  // A tracked selected file that vanished from disk is a user deletion: never fall back to the blob.
  const deleted = trackedSelection.filter((name) => !io.isFile(name));
  if (deleted.length) fail('selected-file-missing', `selected files are deleted or not regular: ${deleted.join(', ')}. Restore them (git restore <path>) or commit the deletion, then re-run npm run light:sync.`);
  const framework = readJson('framework.json');
  const descriptor = describe(ts, io, id, framework);
  if (descriptor.status !== 'eligible') fail(descriptor.reasonCode, `${id} is not eligible (${descriptor.kind}): ${descriptor.diagnostic}`);
  const serve = new Map();
  const missing = [];
  const read = (name) => {
    const bytes = io.read(name);
    if (!bytes) missing.push(name);
    return bytes;
  };
  for (const name of descriptor.runtimeFiles) {
    if (name === registryPath) serve.set(name, Buffer.from(projectRegistry(ts, read(name).toString('utf8'), id, descriptor)));
    else if (name === 'src/pages/demo.ts') serve.set(name, Buffer.from(projectHost(ts, read(name).toString('utf8'))));
    else if (name === 'src/source-download.ts') serve.set(name, Buffer.from(sourceDownloadShim));
    else serve.set(name, read(name));
  }
  for (const name of ['src/light/entry.ts', 'src/light/contracts.ts', 'src/light/local-source-download.ts']) serve.set(name, read(name));
  if (missing.length) fail('selected-file-missing', `selected files are deleted or not regular: ${missing.join(', ')}. Restore them (git restore) or commit the deletion and re-run sync.`);
  serve.set('index.html', Buffer.from(lightIndexHtml(id, descriptor.title)));
  const assets = new Map(descriptor.runtimeAssets.map((name) => [`/${name.slice('public/'.length)}`, read(name)]));
  const authored = new Map();
  // Raw (unprojected) authored bytes: the archiver follows the catalog's own type imports.
  for (const name of [...descriptor.runtimeFiles, ...descriptor.runtimeAssets]) authored.set(name, read(name));
  for (const name of archiveTooling) if (io.isFile(name)) authored.set(name, read(name));
  if (missing.length) fail('selected-file-missing', `selected files are deleted: ${missing.join(', ')}`);
  const manifest = {
    schemaVersion: 1, id, kind: descriptor.kind,
    serve: Object.fromEntries([...serve].sort().map(([k, v]) => [k, sha256(v)])),
    assets: Object.fromEntries([...assets].sort().map(([k, v]) => [k, sha256(v)])),
    authored: Object.fromEntries([...authored].sort().map(([k, v]) => [k, sha256(v)])),
    descriptor,
    // Everything else that decides served, compiled and archived bytes: pinned base and selection,
    // tool, dependency store and lock, compiler configuration.
    identity,
  };
  const generation = sha256(JSON.stringify({ serve: manifest.serve, assets: manifest.assets, authored: manifest.authored, descriptor, identity })).slice(0, 16);
  return { manifest: { ...manifest, generation }, serve, assets, authored };
}

export function genRoot(ctx, slug) { return path.join(ctx.root, 'gen', slug); }

/**
 * Materialize one validated, immutable candidate generation. The caller holds the `gen-<slug>`
 * lease for the whole call and publishes `current.json` (publishCurrent) only after every later
 * gate for its command passed, so a failing candidate never replaces the previous good one.
 * An existing directory for the same token is reused only after exact verification; a corrupt one
 * is quarantined, but never while it may be live (served) — that is refused instead.
 */
export function sync(ctx, op, ts, deps, { identity = {}, live = [] } = {}) {
  const depsDir = deps?.dir ?? null;
  {
    const tracked = new Set(git(['ls-files', '-z'], { cwd: op.target }).toString().split('\0').filter(Boolean));
    const full = { base: op.base, selection: [...op.paths, ...(op.extraFiles ?? [])].sort(), tool: toolDigest(), deps: deps?.identity ?? null, ...identity };
    const plan = planGeneration(ts, op.target, op.id, op.paths.filter((name) => tracked.has(name)), full);
    const root = genRoot(ctx, op.slug);
    mkdirSync(path.join(root, 'generations'), { recursive: true });
    const ownerFile = path.join(root, 'owner.json');
    if (!existsSync(ownerFile)) writeJsonAtomic(ownerFile, { operation: op.operation, slug: op.slug, target: op.target });
    else if (readJsonFile(ownerFile).operation !== op.operation) fail('gen-foreign', `${root} belongs to another operation`);
    const dir = path.join(root, 'generations', plan.manifest.generation);
    let quarantined = null;
    if (existsSync(dir)) {
      // Never reuse unverified output: an existing generation must match its manifest byte for byte.
      const problem = verifyGeneration(dir, plan.manifest, depsDir);
      if (problem) {
        const pointer = path.join(root, 'current.json');
        const current = existsSync(pointer) ? readJsonFile(pointer).generation : null;
        if (live.includes(plan.manifest.generation) || (current === plan.manifest.generation && isLocked(ctx.root, `serve-${op.slug}`))) {
          fail('generation-live-corrupt', `live generation ${plan.manifest.generation} no longer matches its manifest (${problem}); it is not replaced underneath its server. Stop the server, then sync again.`);
        }
        quarantined = path.join(root, 'quarantine', `${plan.manifest.generation}-${randomUUID()}`);
        mkdirSync(path.dirname(quarantined), { recursive: true });
        renameSync(dir, quarantined);
        fsyncDir(path.dirname(dir));
      }
    }
    if (!existsSync(dir)) {
      const temp = `${dir}.tmp-${randomUUID()}`;
      const put = (base, name, bytes) => {
        const full = path.join(temp, base, name);
        mkdirSync(path.dirname(full), { recursive: true });
        writeFileSync(full, bytes, { flag: 'wx' });
      };
      for (const [name, bytes] of plan.serve) put('serve', name, bytes);
      for (const [route, bytes] of plan.assets) put('assets', route.slice(1), bytes);
      for (const [name, bytes] of plan.authored) put('authored', name, bytes);
      if (depsDir) {
        // The only link in a generation: the shared, lockfile-keyed dependency root.
        symlinkSync(path.join(depsDir, 'node_modules'), path.join(temp, 'serve', 'node_modules'), 'dir');
        symlinkSync(path.join(depsDir, 'node_modules'), path.join(temp, 'authored', 'node_modules'), 'dir');
      }
      writeFileSync(path.join(temp, 'generation.json'), JSON.stringify(plan.manifest, null, 2) + '\n', { flag: 'wx' });
      renameSync(temp, dir);
      fsyncDir(path.dirname(dir));
    }
    const dirty = dirtyEntries(op.target).map((line) => line.slice(3));
    return { generation: plan.manifest.generation, dir, manifest: plan.manifest, dirty, quarantined };
  }
}

/** Point `current.json` at a generation that passed every gate of its command. */
export function publishCurrent(ctx, slug, generation) {
  writeJsonAtomic(path.join(genRoot(ctx, slug), 'current.json'), { generation, at: new Date().toISOString() });
}

/** Exact file set and digests of a generation directory; returns a problem string or null. */
export function verifyGeneration(dir, manifest, depsDir) {
  let recorded;
  try { recorded = JSON.parse(readFileSync(path.join(dir, 'generation.json'), 'utf8')); } catch { return 'generation.json unreadable'; }
  if (JSON.stringify(recorded) !== JSON.stringify(manifest)) return 'generation.json differs from the plan';
  const expected = new Map();
  for (const [name, digest] of Object.entries(manifest.serve)) expected.set(`serve/${name}`, digest);
  for (const [route, digest] of Object.entries(manifest.assets)) expected.set(`assets${route}`, digest);
  for (const [name, digest] of Object.entries(manifest.authored)) expected.set(`authored/${name}`, digest);
  const links = new Set(depsDir ? ['serve/node_modules', 'authored/node_modules'] : []);
  const seen = new Set();
  const walk = (rel) => {
    for (const entry of readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const name = rel ? `${rel}/${entry.name}` : entry.name;
      if (name === 'generation.json') continue;
      if (entry.isSymbolicLink()) { if (!links.has(name) || readlinkSync(path.join(dir, name)) !== path.join(depsDir, 'node_modules')) throw new Error(`unexpected link ${name}`); seen.add(name); continue; }
      if (entry.isDirectory()) { walk(name); continue; }
      if (!entry.isFile() || expected.get(name) !== sha256(readFileSync(path.join(dir, name)))) throw new Error(`${name} differs`);
      seen.add(name);
    }
  };
  try { walk(''); } catch (error) { return error.message; }
  for (const name of [...expected.keys(), ...links]) if (!seen.has(name)) return `${name} missing`;
  return null;
}

export function currentGeneration(ctx, slug) {
  const root = genRoot(ctx, slug);
  const pointer = path.join(root, 'current.json');
  if (!existsSync(pointer)) fail('no-generation', `no synced generation for ${slug}; run npm run light:sync`);
  return loadGeneration(ctx, slug, readJsonFile(pointer).generation);
}

/** Load one exact generation by its token (commands hold the token; never re-read the pointer). */
export function loadGeneration(ctx, slug, generation) {
  if (!/^[0-9a-f]{16}$/.test(generation)) fail('no-generation', `invalid generation token ${generation}`);
  const root = genRoot(ctx, slug);
  const dir = path.join(root, 'generations', generation);
  const manifest = JSON.parse(readFileSync(path.join(dir, 'generation.json'), 'utf8'));
  return { generation, dir, manifest, cache: path.join(root, 'cache', generation), out: path.join(root, 'dist', generation) };
}

/**
 * Generated data is never recursively deleted: nested content below a known name (dist, cache,
 * generations) cannot be proven tool-written, so the whole owned tree is moved aside to a
 * reversible retained path and reported. Foreign or unowned data stays exactly where it is.
 */
export function retireGenerated(ctx, op, retired) {
  const root = genRoot(ctx, op.slug);
  if (!existsSync(root)) return existsSync(retired) ? { message: `retained at ${retired}`, path: retired } : { message: 'absent', path: null };
  const ownerFile = path.join(root, 'owner.json');
  if (!existsSync(ownerFile) || readJsonFile(ownerFile).operation !== op.operation) return { message: `retained in place at ${root} (owner mismatch)`, path: root };
  if (existsSync(retired)) fail('retire-ambiguous', `${retired} already exists; generated data stays at ${root}`);
  renameSync(root, retired);
  fsyncDir(path.dirname(root));
  fsyncDir(path.dirname(retired));
  return { message: `retained at ${retired} (moved aside, nothing deleted; inspect it and delete it yourself when no longer needed)`, path: retired };
}
