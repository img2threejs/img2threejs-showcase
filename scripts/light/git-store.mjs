// Private, hardlink-only Git administration for light workspaces.
//
// The donor clone (the user's existing checkout) is only ever READ: rev-parse/ls-tree/cat-file
// with optional locks disabled. Its immutable object files are hardlinked into a private bare
// store beside it; every ref, config, index, sparse pattern and worktree registration lives in the
// store. No alternates, no copy fallback, no fetch, no hooks, no ambient GIT_* configuration.
import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  closeSync, existsSync, fsyncSync, linkSync, lstatSync, mkdirSync, openSync, readFileSync,
  readdirSync, realpathSync, renameSync, rmdirSync, statSync, unlinkSync, writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LightError, fail } from './selection.mjs';

// ---------------------------------------------------------------- sandboxed git

/** Environment for every Git process this tool starts: nothing inherited that can redirect Git. */
export function gitEnv(extra = {}) {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (key.startsWith('GIT_') || key === 'EMAIL') continue;
    env[key] = value;
  }
  return {
    ...env,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: os.devNull,
    GIT_TERMINAL_PROMPT: '0',
    GIT_OPTIONAL_LOCKS: '0',
    GIT_NO_LAZY_FETCH: '1',
    GIT_ALLOW_PROTOCOL: 'none-allowed',
    GIT_ATTR_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'img2threejs light', GIT_AUTHOR_EMAIL: 'light@localhost',
    GIT_COMMITTER_NAME: 'img2threejs light', GIT_COMMITTER_EMAIL: 'light@localhost',
    ...extra,
  };
}

const safety = ['-c', `core.hooksPath=${os.devNull}`, '-c', 'core.fsmonitor=false', '-c', 'maintenance.auto=false',
  '-c', 'gc.auto=0', '-c', 'protocol.allow=never', '-c', 'core.untrackedCache=false', '-c', 'feature.manyFiles=false'];

export function git(args, { cwd, input, allowFail = false, env } = {}) {
  const result = spawnSync('git', [...safety, ...args], { cwd, input, env: gitEnv(env), maxBuffer: 1 << 28 });
  if (result.error) throw result.error;
  if (result.status !== 0 && !allowFail) {
    throw new LightError('git-failed', `git ${args.join(' ')} failed (${result.status}): ${result.stderr.toString().trim()}`);
  }
  return allowFail ? result : result.stdout;
}
const text = (buffer) => buffer.toString('utf8').trim();

// ---------------------------------------------------------------- durable files

export function fsyncDir(dir) {
  const fd = openSync(dir, 'r');
  try { fsyncSync(fd); } finally { closeSync(fd); }
}

/** Atomic, fsynced JSON replace. */
export function writeJsonAtomic(file, data) {
  const temp = `${file}.${process.pid}.${randomUUID()}.tmp`;
  const fd = openSync(temp, 'wx', 0o600);
  try { writeFileSync(fd, JSON.stringify(data, null, 2) + '\n'); fsyncSync(fd); } finally { closeSync(fd); }
  renameSync(temp, file);
  fsyncDir(path.dirname(file));
}

export const readJsonFile = (file) => JSON.parse(readFileSync(file, 'utf8'));

// ---------------------------------------------------------------- donor identity

/** Resolve the donor clone from any of its checkouts; read-only. */
export function donorIdentity(cwd) {
  const out = text(git(['rev-parse', '--path-format=absolute', '--git-common-dir', '--is-bare-repository', '--is-shallow-repository'], { cwd })).split('\n');
  const commonDir = realpathSync(out[0]);
  if (out[2] === 'true') fail('donor-shallow', 'shallow clone: light workspaces need a complete local clone (git fetch --unshallow in your own clone first)');
  const info = statSync(commonDir);
  const mainTop = out[1] === 'true' || path.basename(commonDir) !== '.git' ? commonDir : path.dirname(commonDir);
  return { commonDir, dev: info.dev, ino: info.ino, mainTop, cwd: realpathSync(cwd) };
}

/** Default persistent tool root: a dedicated sibling of the main checkout. */
export function defaultRoot(donor) {
  return path.join(path.dirname(donor.mainTop), `${path.basename(donor.mainTop)}.light`);
}

function assertSupportedDonor(donor) {
  const config = git(['config', '--null', '--name-only', '--list', '--local'], { cwd: donor.cwd, allowFail: true });
  const keys = config.status === 0 ? config.stdout.toString().split('\0') : [];
  if (keys.some((key) => key === 'extensions.partialclone' || /^remote\..*\.promisor$/.test(key))) {
    fail('donor-promisor', 'partial/promisor clone: objects may be missing; use a complete clone');
  }
  const format = text(git(['rev-parse', '--show-object-format'], { cwd: donor.cwd }));
  if (format !== 'sha1') fail('donor-object-format', `unsupported object format ${format}`);
  const objects = path.join(donor.commonDir, 'objects');
  if (realpathSync(objects) !== objects) fail('donor-alias', 'object directory is a symlink/alias');
  for (const name of ['info/alternates', 'info/http-alternates']) {
    if (existsSync(path.join(objects, name))) fail('donor-alternates', `borrowed objects (${name}); use a complete clone`);
  }
  return objects;
}

// ---------------------------------------------------------------- tool root / namespace

export const inside = (child, parent) => child === parent || child.startsWith(parent + path.sep);

/**
 * Canonical form of a path that may not exist yet, without writing: the nearest existing ancestor
 * is realpath'd and every existing component must be a real directory (no symlink/alias).
 */
export function canonicalPath(target) {
  const abs = path.resolve(target);
  const rest = [];
  let cursor = abs;
  while (!existsSync(cursor) && !lstatSync(cursor, { throwIfNoEntry: false })) {
    rest.unshift(path.basename(cursor));
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
  const real = realpathSync(cursor);
  if (real !== cursor) fail('path-alias', `${abs} has a symlinked or aliased component (${cursor} -> ${real}); use ${path.join(real, ...rest)}`);
  return { canonical: path.join(real, ...rest), existing: real, exists: rest.length === 0 };
}

/**
 * Every path the donor owns: main checkout, common dir and every registered worktree plus its
 * per-tree admin dir. Read-only; an inventory failure is a refusal, never an empty list.
 */
export function donorOwnedPaths(donor) {
  const out = git(['--git-dir', donor.commonDir, 'worktree', 'list', '--porcelain'], { allowFail: true });
  if (out.status !== 0) fail('inventory-failed', `cannot list worktrees of ${donor.commonDir}: ${out.stderr.toString().trim()}`);
  const paths = new Set([donor.mainTop, donor.commonDir]);
  for (const line of out.stdout.toString().split('\n')) {
    if (!line.startsWith('worktree ')) continue;
    const item = line.slice(9);
    paths.add(existsSync(item) ? realpathSync(item) : item);
  }
  const admin = path.join(donor.commonDir, 'worktrees');
  if (existsSync(admin)) {
    for (const name of readdirSync(admin)) {
      paths.add(path.join(admin, name));
      try { paths.add(path.dirname(realpathSync(readFileSync(path.join(admin, name, 'gitdir'), 'utf8').trim()))); } catch { /* prunable */ }
    }
  }
  return [...paths];
}

const rootDirs = ['locks', 'ops', 'trees', 'gen', 'deps', 'retired'];

/** Write-free root resolution and validation. Returns { root, exists, identity }. */
export function resolveRoot(rootArg, donor) {
  const { canonical, exists } = canonicalPath(rootArg);
  for (const owned of donorOwnedPaths(donor)) {
    if (inside(canonical, owned) || inside(owned, canonical)) fail('root-overlap', `light root ${canonical} overlaps donor-owned path ${owned}`);
  }
  const identity = { schemaVersion: 1, donorCommonDir: donor.commonDir, dev: donor.dev, ino: donor.ino };
  if (exists) {
    if (!statSync(canonical).isDirectory()) fail('root-foreign', `${canonical} is not a directory`);
    const marker = path.join(canonical, 'namespace.json');
    if (!existsSync(marker)) fail('root-foreign', `${canonical} exists without a namespace marker; refusing to adopt it (even empty paths are never adopted)`);
    const known = readJsonFile(marker);
    // A moved donor keeps device+inode; a different clone with the same path does not.
    if (known.dev !== donor.dev || known.ino !== donor.ino) {
      fail('root-foreign', `${canonical} belongs to clone ${known.donorCommonDir} (dev ${known.dev}, inode ${known.ino}), not ${donor.commonDir}`);
    }
  }
  return { root: canonical, exists, store: path.join(canonical, 'store.git'), identity };
}

/** Validate first, then create (exclusive mkdir of a missing root) and return the context. */
export function openRoot(rootArg, donor) {
  const resolved = resolveRoot(rootArg, donor);
  const real = resolved.root;
  if (!resolved.exists) {
    if (!existsSync(path.dirname(real))) fail('invalid-path', `parent of light root ${real} does not exist`);
    mkdirSync(real, { mode: 0o700 }); // EEXIST -> a concurrent creator; refuse rather than adopt
    writeJsonAtomic(path.join(real, 'namespace.json'), resolved.identity);
  }
  for (const dir of rootDirs) mkdirSync(path.join(real, dir), { recursive: true, mode: 0o700 });
  return { root: real, store: path.join(real, 'store.git'), identity: resolved.identity };
}

// ---------------------------------------------------------------- locks

function processGone(owner) {
  if (!owner.pid || owner.host !== os.hostname()) return false;
  try { process.kill(owner.pid, 0); return false; } catch (error) { return error.code === 'ESRCH'; }
}

/**
 * mkdir-exclusive lock with owner record. Never reaped implicitly: `takeover` is only passed for
 * an explicit `--resume <operationId>` that already matched the journal, and then only a lock whose
 * recorded owner process no longer exists on this host is adopted.
 */
export function acquire(root, name, operation, { waitMs = 0, takeover = false } = {}) {
  const dir = path.join(root, 'locks', `${name}.lock`);
  const deadline = Date.now() + waitMs;
  for (;;) {
    try { mkdirSync(dir, { mode: 0o700 }); break; } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      let owner = {};
      try { owner = readJsonFile(path.join(dir, 'owner.json')); } catch { /* being written */ }
      if (takeover && processGone(owner)) break;
      if (Date.now() < deadline) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100); continue; }
      fail('locked', `${name} is locked by ${JSON.stringify(owner)}. If that process is gone and you have inspected the workspace, remove ${dir} and retry with --resume <operationId>.`);
    }
  }
  writeJsonAtomic(path.join(dir, 'owner.json'), { pid: process.pid, host: os.hostname(), operation, startedAt: new Date().toISOString() });
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    unlinkSync(path.join(dir, 'owner.json'));
    rmdirSync(dir);
  };
}

// ---------------------------------------------------------------- object snapshot

const loose = /^[0-9a-f]{2}\/[0-9a-f]{38}$/;
const packed = /^pack\/pack-[0-9a-f]{40}\.(?:pack|idx|rev)$/;
const ignored = /^(?:info\/packs|info\/commit-graph|info\/commit-graphs\/.*|pack\/multi-pack-index.*|pack\/pack-[0-9a-f]{40}\.(?:keep|bitmap|mtimes)|pack\/tmp_.*|tmp_.*|[0-9a-f]{2}\/tmp_.*|incoming-.*)$/;

function objectFiles(objects) {
  const out = [];
  const walk = (prefix) => {
    for (const entry of readdirSync(path.join(objects, prefix), { withFileTypes: true })) {
      const name = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) { walk(name); continue; }
      if (/\.promisor$/.test(name)) fail('donor-promisor', `promisor pack ${name}`);
      if (loose.test(name) || packed.test(name)) {
        if (!entry.isFile()) fail('donor-object-layout', `object ${name} is not a regular file`);
        out.push(name);
      } else if (!ignored.test(name)) fail('donor-object-layout', `unsupported object layout entry ${name}`);
    }
  };
  walk('');
  return out.sort();
}

/** Hardlink every immutable object file not yet in the store. Returns counts and bytes. */
function linkObjects(objects, storeObjects, link = linkSync) {
  let linked = 0; let bytes = 0;
  for (const name of objectFiles(objects)) {
    const src = path.join(objects, name);
    const dst = path.join(storeObjects, name);
    if (existsSync(dst)) continue;
    mkdirSync(path.dirname(dst), { recursive: true });
    try {
      link(src, dst);
    } catch (error) {
      if (error.code === 'ENOENT') continue; // donor maintenance removed it; connectivity check decides
      if (error.code === 'EXDEV') fail('cross-device', 'donor objects and the light root are on different filesystems; choose a --root on the same volume');
      fail('hardlink-refused', `hardlink-only snapshot refused for ${name}: ${error.code}. No copy fallback.`);
    }
    const a = lstatSync(src, { throwIfNoEntry: false }); const b = lstatSync(dst);
    if (!b.isFile() || (a && (a.ino !== b.ino || a.dev !== b.dev))) fail('hardlink-refused', `object ${name} is not physically shared`);
    linked += 1; bytes += b.size;
  }
  return { linked, bytes };
}

/** Create or refresh the private store so `base` is fully connected. */
export function ensureStore(ctx, donor, base, { link } = {}) {
  const objects = assertSupportedDonor(donor);
  if (statSync(objects).dev !== statSync(ctx.root).dev) {
    fail('cross-device', `donor objects (${objects}) and light root (${ctx.root}) are on different filesystems; use --root on the same volume`);
  }
  const release = acquire(ctx.root, 'store', `snapshot ${base}`, { waitMs: 120_000 });
  try {
    let created = false;
    if (!existsSync(ctx.store)) {
      const pending = path.join(ctx.root, `store.pending-${randomUUID()}`);
      git(['init', '--bare', '--template=', '-q', pending]);
      for (const [key, value] of [['core.repositoryformatversion', '1'], ['extensions.worktreeConfig', 'true'],
        ['gc.auto', '0'], ['maintenance.auto', 'false'], ['core.logAllRefUpdates', 'true']]) {
        git(['--git-dir', pending, 'config', key, value]);
      }
      // With per-worktree config, core.bare must not live in the shared config or every linked
      // worktree would be treated as bare (gitworkflows: extensions.worktreeConfig).
      git(['--git-dir', pending, 'config', '--unset', 'core.bare']);
      git(['--git-dir', pending, 'config', '--worktree', 'core.bare', 'true']);
      const stats = linkObjects(objects, path.join(pending, 'objects'), link);
      verifyConnected(pending, base);
      git(['--git-dir', pending, 'update-ref', 'refs/light/anchor', base]);
      writeJsonAtomic(path.join(pending, 'light-owner.json'), { ...ctx.identity, createdAt: new Date().toISOString(), stats });
      renameSync(pending, ctx.store);
      fsyncDir(ctx.root);
      created = true;
      return { created, ...stats };
    }
    const owner = readJsonFile(path.join(ctx.store, 'light-owner.json'));
    if (owner.dev !== ctx.identity.dev || owner.ino !== ctx.identity.ino) fail('store-foreign', 'private store belongs to another clone');
    const present = git(['--git-dir', ctx.store, 'cat-file', '-e', `${base}^{commit}`], { allowFail: true }).status === 0;
    const stats = present ? { linked: 0, bytes: 0 } : linkObjects(objects, path.join(ctx.store, 'objects'), link);
    verifyConnected(ctx.store, base);
    return { created, ...stats };
  } finally { release(); }
}

function verifyConnected(gitDir, base) {
  const commit = git(['--git-dir', gitDir, 'cat-file', '-e', `${base}^{commit}`], { allowFail: true });
  if (commit.status !== 0) fail('base-missing', `base ${base} is not available in the local clone; no fetch is attempted`);
  const walk = git(['--git-dir', gitDir, 'rev-list', '--objects', '--missing=error', base], { allowFail: true });
  if (walk.status !== 0) fail('object-churn', `could not obtain a connected snapshot of ${base}: ${walk.stderr.toString().trim()}`);
}

/** Resolve a ref/sha in the donor to an immutable commit without writing anything. */
export function resolveBase(donor, ref) {
  const out = git(['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`], { cwd: donor.cwd, allowFail: true });
  if (out.status !== 0) fail('base-missing', `cannot resolve base ${ref} in ${donor.cwd}`);
  return text(out.stdout);
}

// ---------------------------------------------------------------- pinned tree reads (pre-checkout)

export function treeFiles(gitDir, base) {
  const out = git(['--git-dir', gitDir, 'ls-tree', '-r', '-z', '--full-tree', base]).toString().split('\0').filter(Boolean);
  const files = new Map();
  for (const line of out) {
    const [meta, name] = line.split('\t');
    const [mode, type, oid] = meta.split(' ');
    if (type === 'blob' && (mode === '100644' || mode === '100755')) files.set(name, oid);
  }
  return files;
}

/** io over the pinned tree: blobs are read on demand from the private store. */
export function treeIO(gitDir, base) {
  const files = treeFiles(gitDir, base);
  const cache = new Map();
  return {
    isFile: (name) => files.has(name),
    read(name) {
      if (!files.has(name)) return null;
      if (!cache.has(name)) cache.set(name, git(['--git-dir', gitDir, 'cat-file', 'blob', files.get(name)]));
      return cache.get(name);
    },
    oid: (name) => files.get(name),
  };
}

// ---------------------------------------------------------------- worktree lifecycle

export const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const reserved = new Set(['con', 'prn', 'aux', 'nul', 'store', 'locks', 'ops', 'trees', 'gen', 'deps', 'retired',
  ...Array.from({ length: 9 }, (_, i) => `com${i + 1}`), ...Array.from({ length: 9 }, (_, i) => `lpt${i + 1}`)]);

export function validateSlug(slug) {
  if (!slug || !slugPattern.test(slug) || slug.length > 64 || reserved.has(slug)) fail('invalid-slug', `invalid or reserved slug ${JSON.stringify(slug)} (kebab-case, <= 64 chars)`);
  return slug;
}

export function validateBranch(ctx, branch) {
  if (git(['check-ref-format', '--branch', branch], { allowFail: true }).status !== 0 || branch.startsWith('-')) fail('invalid-branch', `invalid branch ${branch}`);
  return branch;
}

/** Canonical target path checks: dedicated, non-aliased, absent, not overlapping registrations. */
export function validateTarget(ctx, donor, target) {
  const parent = path.dirname(target);
  let realParent;
  try { realParent = realpathSync(parent); } catch { fail('invalid-path', `parent of ${target} does not exist`); }
  const canonical = path.join(realParent, path.basename(target));
  if (canonical !== path.resolve(target)) fail('invalid-path', `${target} has a symlinked component; use ${canonical}`);
  if (existsSync(canonical) || lstatSync(canonical, { throwIfNoEntry: false })) fail('target-exists', `${canonical} already exists (even empty paths are never adopted)`);
  if (inside(canonical, ctx.root) && path.dirname(canonical) !== path.join(ctx.root, 'trees')) fail('invalid-path', `${canonical} is inside the private light root; only ${path.join(ctx.root, 'trees')}/<slug> is allowed there`);
  if (inside(ctx.root, canonical)) fail('invalid-path', `${canonical} contains the light root`);
  // Case-insensitive volumes: refuse a sibling that differs only by case.
  const lower = path.basename(canonical).toLowerCase();
  if (readdirSync(realParent).some((name) => name.toLowerCase() === lower)) fail('target-exists', `${canonical} collides by case with an existing entry`);
  const registered = donorOwnedPaths(donor).concat(existsSync(ctx.store) ? registrations(null, ctx.store) : []);
  for (const item of registered) {
    if (inside(canonical, item) || inside(item, canonical)) fail('invalid-path', `${canonical} overlaps registered worktree ${item}`);
  }
  if (statSync(realParent).dev !== statSync(ctx.root).dev) fail('cross-device', 'workspace must be on the same volume as the light root');
  return canonical;
}

function registrations(cwd, gitDir) {
  const args = gitDir ? ['--git-dir', gitDir, 'worktree', 'list', '--porcelain'] : ['worktree', 'list', '--porcelain'];
  const out = git(args, { cwd, allowFail: true });
  if (out.status !== 0) fail('inventory-failed', `cannot list worktrees (${gitDir ?? cwd}): ${out.stderr.toString().trim()}`);
  return out.stdout.toString().split('\n').filter((line) => line.startsWith('worktree ')).map((line) => line.slice(9));
}

const opFile = (ctx, slug) => path.join(ctx.root, 'ops', `${slug}.json`);
export const readOp = (ctx, slug) => (existsSync(opFile(ctx, slug)) ? readJsonFile(opFile(ctx, slug)) : null);
export function journal(ctx, op, phase, extra = {}) {
  Object.assign(op, extra, { phase, updatedAt: new Date().toISOString() });
  op.history = [...(op.history ?? []), phase];
  writeJsonAtomic(opFile(ctx, op.slug), op);
  if (process.env.IMG2_LIGHT_STOP_AFTER === phase) {
    // Test hook: simulate a crash at a durable boundary (no cleanup runs).
    process.stderr.write(`light: simulated interruption after ${phase}\n`);
    process.exit(75);
  }
}

/** Every entry below a directory, as relative POSIX paths, including directories and symlinks. */
export function inventory(root) {
  const out = new Map();
  const walk = (prefix) => {
    for (const entry of readdirSync(path.join(root, prefix), { withFileTypes: true })) {
      const name = prefix ? `${prefix}/${entry.name}` : entry.name;
      const kind = entry.isSymbolicLink() ? 'link' : entry.isDirectory() ? 'dir' : entry.isFile() ? 'file' : 'other';
      out.set(name, kind);
      if (kind === 'dir' && name !== '.git') walk(name);
    }
  };
  walk('');
  return out;
}

export function expectedInventory(files) {
  const out = new Map([['.git', 'file']]);
  for (const name of files) {
    out.set(name, 'file');
    const parts = name.split('/');
    for (let i = 1; i < parts.length; i++) out.set(parts.slice(0, i).join('/'), 'dir');
  }
  return out;
}

const sameInventory = (a, b) => a.size === b.size && [...a].every(([k, v]) => b.get(k) === v);

/** Literal non-cone patterns: every path is anchored and contains no glob metacharacters. */
export function sparsePatterns(paths, extraFiles = []) {
  for (const name of [...paths, ...extraFiles]) if (/[*?[\]\\!#\s]/.test(name) || name.endsWith('/')) fail('invalid-path', `sparse path is not a literal file: ${name}`);
  return [...paths, ...extraFiles].map((name) => `/${name}`).join('\n') + '\n';
}

/**
 * Create the worktree with no checkout, install per-worktree literal sparse patterns, then
 * materialize. Phases are journaled; IMG2_LIGHT_STOP_AFTER simulates a crash at each boundary.
 */
export function createWorktree(ctx, op) {
  const { target, branch, base, paths } = op;
  if (op.phase === 'reserved') {
    const branchExists = git(['--git-dir', ctx.store, 'show-ref', '--verify', '--quiet', `refs/heads/${branch}`], { allowFail: true }).status === 0;
    if (lstatSync(target, { throwIfNoEntry: false })) {
      // Registration gap: `worktree add` finished but its journal record did not. Adopt only the
      // exact pair this operation creates (pointer-only tree, our branch at the base, back-pointing
      // per-tree admin in the private store); anything else is left untouched and reported.
      const unsafe = (why) => fail('resume-unsafe', `${target} exists but is not exactly the registration this operation creates (${why}); nothing was changed. Inspect it: if it is not yours move it away, then resume with --resume ${op.operation}.`);
      if (!branchExists || branchTip(ctx, branch) !== base) unsafe(`branch ${branch} is not at ${base}`);
      if (!sameInventory(inventory(target), new Map([['.git', 'file']]))) unsafe('it contains files');
      try { verifyOwnedWorktree(ctx, { ...op, gitdir: undefined }); } catch (error) { unsafe(error.message); }
      journal(ctx, op, 'registered', { gitdir: realpathSync(text(git(['rev-parse', '--path-format=absolute', '--git-dir'], { cwd: target }))), adoptedRegistration: true });
    } else {
      if (branchExists) fail('branch-exists', `branch ${branch} already exists in the private store without a workspace; nothing was changed. Inspect it (git --git-dir ${ctx.store} log ${branch}) and choose --branch, or resume after removing it yourself`);
      git(['--git-dir', ctx.store, 'worktree', 'add', '--no-checkout', '-b', branch, target, base]);
      if (process.env.IMG2_LIGHT_CRASH_AT === 'worktree-added') { process.stderr.write('light: simulated crash after worktree add\n'); process.exit(75); }
      const first = inventory(target);
      if (!sameInventory(first, new Map([['.git', 'file']]))) fail('eager-checkout', `worktree add wrote ${[...first.keys()].join(', ')}`);
      journal(ctx, op, 'registered', { gitdir: realpathSync(text(git(['rev-parse', '--path-format=absolute', '--git-dir'], { cwd: target }))) });
    }
  }
  if (op.phase === 'registered') {
    verifyOwnedWorktree(ctx, op);
    const now = inventory(target);
    if (!sameInventory(now, new Map([['.git', 'file']]))) fail('resume-unsafe', `registered worktree has unknown data: ${[...now.keys()].join(', ')}`);
    if (text(git(['rev-parse', 'HEAD'], { cwd: target })) !== base) fail('resume-unsafe', 'registered branch advanced; refusing to rewrite it');
    git(['config', '--worktree', 'core.sparseCheckout', 'true'], { cwd: target });
    git(['config', '--worktree', 'core.sparseCheckoutCone', 'false'], { cwd: target });
    const info = path.join(op.gitdir, 'info');
    mkdirSync(info, { recursive: true });
    op.initialPatterns = sparsePatterns(paths, op.extraFiles ?? []);
    writeFileSync(path.join(info, 'sparse-checkout'), op.initialPatterns, { flag: 'w' });
    const beforeRead = inventory(target);
    if (!sameInventory(beforeRead, new Map([['.git', 'file']]))) fail('eager-checkout', 'sparse setup materialized files');
    git(['read-tree', '-mu', 'HEAD'], { cwd: target });
    const ready = inventory(target);
    if (!sameInventory(ready, expectedInventory(paths))) {
      const extra = [...ready.keys()].filter((k) => !expectedInventory(paths).has(k));
      fail('selection-mismatch', `materialized set differs from selection; unexpected: ${extra.slice(0, 10).join(', ')}`);
    }
    const nonSkip = git(['ls-files', '-v', '-z'], { cwd: target }).toString().split('\0').filter(Boolean)
      .filter((line) => !line.startsWith('S ')).map((line) => line.slice(2)).sort();
    if (nonSkip.join('\n') !== [...paths].sort().join('\n')) fail('selection-mismatch', 'sparse index differs from selection');
    journal(ctx, op, 'materialized');
  }
}

export function verifyOwnedWorktree(ctx, op) {
  const dotgit = path.join(op.target, '.git');
  const info = lstatSync(dotgit, { throwIfNoEntry: false });
  if (!info || !info.isFile()) fail('foreign-workspace', `${op.target} is not a light worktree`);
  if (realpathSync(op.target) !== op.target) fail('foreign-workspace', `${op.target} is aliased`);
  const [gitdirRaw, commonRaw] = text(git(['rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir'], { cwd: op.target })).split('\n');
  const common = realpathSync(commonRaw);
  if (common !== ctx.store) fail('foreign-workspace', `${op.target} belongs to ${common}, not the private store`);
  // Exact per-tree registration: the recorded gitdir is this tree's admin dir and points back here.
  const gitdir = realpathSync(gitdirRaw);
  if (op.gitdir && gitdir !== op.gitdir) fail('foreign-workspace', `${op.target} is registered at ${gitdir}, not the recorded ${op.gitdir}`);
  if (path.dirname(gitdir) !== path.join(ctx.store, 'worktrees')) fail('foreign-workspace', `${gitdir} is not a registration of the private store`);
  const back = readFileSync(path.join(gitdir, 'gitdir'), 'utf8').trim();
  if (back !== dotgit) fail('foreign-workspace', `${gitdir} points at ${back}, not ${dotgit}`);
  const head = git(['symbolic-ref', '--quiet', 'HEAD'], { cwd: op.target, allowFail: true });
  if (head.status !== 0 || text(head.stdout) !== `refs/heads/${op.branch}`) fail('foreign-workspace', `${op.target} is not on ${op.branch}`);
}

/** NUL-safe staged/unstaged/untracked/ignored inventory. Empty means clean. */
export function dirtyEntries(target) {
  return git(['status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignored=matching'], { cwd: target })
    .toString().split('\0').filter(Boolean);
}

export function branchTip(ctx, branch) {
  const out = git(['--git-dir', ctx.store, 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], { allowFail: true });
  return out.status === 0 ? text(out.stdout) : null;
}

export function removeWorktree(ctx, op, { beforeRemove = () => {} } = {}) {
  verifyOwnedWorktree(ctx, op);
  const dirty = dirtyEntries(op.target);
  if (dirty.length) fail('dirty', `refusing to remove ${op.target}: ${dirty.length} staged/unstaged/untracked/ignored entries (first: ${JSON.stringify(dirty[0].slice(3))}). Commit or move them; nothing was deleted.`);
  const tracked = git(['ls-files', '-z', '-t'], { cwd: op.target }).toString().split('\0').filter(Boolean)
    .filter((line) => !line.startsWith('S ')).map((line) => line.slice(2));
  const actual = inventory(op.target);
  const expected = expectedInventory(tracked);
  if (!sameInventory(actual, expected)) {
    const unknown = [...actual].filter(([k, v]) => expected.get(k) !== v).map(([k]) => k);
    fail('unknown-files', `refusing to remove ${op.target}: unknown filesystem entries ${unknown.slice(0, 5).join(', ')}`);
  }
  beforeRemove();
  // Reversible retained move first: after the atomic rename no writer using the workspace path can
  // add files to the tree being removed. Re-check there; only then let Git delete it.
  const retired = path.join(ctx.root, 'retired', `${op.slug}-tree-${op.operation}-${Date.now()}`);
  mkdirSync(path.dirname(retired), { recursive: true, mode: 0o700 });
  git(['--git-dir', ctx.store, 'worktree', 'move', op.target, retired]);
  if (process.env.IMG2_LIGHT_TEST_WRITE_AFTER_MOVE) writeFileSync(path.join(retired, process.env.IMG2_LIGHT_TEST_WRITE_AFTER_MOVE), 'late concurrent write\n');
  const lateDirty = dirtyEntries(retired);
  const lateTracked = git(['ls-files', '-z', '-t'], { cwd: retired }).toString().split('\0').filter(Boolean).filter((line) => !line.startsWith('S ')).map((line) => line.slice(2));
  if (lateDirty.length || !sameInventory(inventory(retired), expectedInventory(lateTracked))) {
    const back = git(['--git-dir', ctx.store, 'worktree', 'move', retired, op.target], { allowFail: true });
    if (back.status !== 0) fail('removal-retained', `a file appeared during removal; nothing was deleted. The workspace is retained at ${retired} (restore: git --git-dir ${ctx.store} worktree move ${retired} ${op.target})`);
    fail('dirty', `a file appeared in ${op.target} during removal (${JSON.stringify((lateDirty[0] ?? '').slice(3))}); the workspace was restored and nothing was deleted`);
  }
  const result = git(['--git-dir', ctx.store, 'worktree', 'remove', retired], { allowFail: true });
  if (result.status !== 0) fail('git-refused', `git refused to remove ${retired}: ${result.stderr.toString().trim()}; it is retained there`);
  if (existsSync(retired)) fail('git-refused', `${retired} still exists after removal`);
  return branchTip(ctx, op.branch);
}

export { execFileSync };
