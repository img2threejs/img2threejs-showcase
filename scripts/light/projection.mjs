// Serving generations: an immutable, content-addressed copy of exactly the selected runtime files
// (with the three projected host files) plus the authored archive inputs. Dev/build/preview/export
// and typecheck all consume one generation id, so a concurrent sync can never mix inputs.
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  describe, diskIO, fail, projectHost, projectRegistry, readJson, registryPath, sha256,
} from './selection.mjs';
import { acquire, dirtyEntries, git, readJsonFile, writeJsonAtomic, fsyncDir } from './git-store.mjs';

const archiveTooling = ['package.json', 'scripts/source-archives.mjs', 'scripts/source-release.mjs', 'scripts/source-package/example.template', 'scripts/source-package/index.template',
  'scripts/source-package/robot-example.template', 'scripts/source-package/robot-index.template'];

/** The host keeps importing '../source-download'; in light mode that module is the local provider. */
export const sourceDownloadShim = "export { downloadShowcaseSource } from './light/local-source-download';\nexport type { ShowcaseSourceDownload } from './light/local-source-download';\n";

export function lightIndexHtml(id, title) {
  const esc = (value) => String(value).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  return `<!doctype html>\n<html lang="en" data-light-id="${esc(id)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title ?? id)} · light workspace</title></head><body><div id="app"></div><script type="module" src="/src/light/entry.ts"></script></body></html>\n`;
}

/** Files of one generation, keyed by served path (relative to the serve root). */
export function planGeneration(ts, worktree, id, trackedSelection = []) {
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
  };
  const generation = sha256(JSON.stringify({ serve: manifest.serve, assets: manifest.assets, authored: manifest.authored })).slice(0, 16);
  return { manifest: { ...manifest, generation }, serve, assets, authored };
}

export function genRoot(ctx, slug) { return path.join(ctx.root, 'gen', slug); }

/**
 * Materialize a validated generation and switch `current.json` to it atomically. The previous
 * good generation stays until a later sync succeeds; failures leave it in place.
 */
export function sync(ctx, op, ts, depsDir) {
  const release = acquire(ctx.root, `gen-${op.slug}`, 'sync');
  try {
    const tracked = new Set(git(['ls-files', '-z'], { cwd: op.target }).toString().split('\0').filter(Boolean));
    const plan = planGeneration(ts, op.target, op.id, op.paths.filter((name) => tracked.has(name)));
    const root = genRoot(ctx, op.slug);
    mkdirSync(path.join(root, 'generations'), { recursive: true });
    const ownerFile = path.join(root, 'owner.json');
    if (!existsSync(ownerFile)) writeJsonAtomic(ownerFile, { operation: op.operation, slug: op.slug, target: op.target });
    else if (readJsonFile(ownerFile).operation !== op.operation) fail('gen-foreign', `${root} belongs to another operation`);
    const dir = path.join(root, 'generations', plan.manifest.generation);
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
    writeJsonAtomic(path.join(root, 'current.json'), { generation: plan.manifest.generation, at: new Date().toISOString() });
    const dirty = dirtyEntries(op.target).map((line) => line.slice(3));
    return { generation: plan.manifest.generation, dir, manifest: plan.manifest, dirty };
  } finally { release(); }
}

export function currentGeneration(ctx, slug) {
  const root = genRoot(ctx, slug);
  const pointer = path.join(root, 'current.json');
  if (!existsSync(pointer)) fail('no-generation', `no synced generation for ${slug}; run npm run light:sync`);
  const { generation } = readJsonFile(pointer);
  const dir = path.join(root, 'generations', generation);
  const manifest = JSON.parse(readFileSync(path.join(dir, 'generation.json'), 'utf8'));
  return { generation, dir, manifest, cache: path.join(root, 'cache', generation), out: path.join(root, 'dist', generation) };
}

/** Owned generated data is removed only when its owner record matches the operation. */
export function removeGenerated(ctx, op) {
  const root = genRoot(ctx, op.slug);
  if (!existsSync(root)) return 'absent';
  const ownerFile = path.join(root, 'owner.json');
  if (!existsSync(ownerFile) || readJsonFile(ownerFile).operation !== op.operation) return 'retained (owner mismatch)';
  const known = new Set(['owner.json', 'current.json', 'generations', 'cache', 'dist', 'export']);
  if (readdirSync(root).some((name) => !known.has(name))) return 'retained (unknown entries)';
  const quarantine = path.join(ctx.root, 'gen', `.removed-${op.slug}-${Date.now()}`);
  renameSync(root, quarantine);
  rmSync(quarantine, { recursive: true });
  return 'removed';
}
