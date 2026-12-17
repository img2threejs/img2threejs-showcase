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

// ---------------------------------------------------------------- test-only injection
//
// Production never sets this. The test harness (tests/light/harness.mjs) installs a callback to
// simulate a crash at a named durable boundary or to act as a deterministic barrier (for example a
// late write through an already-open handle), and may inject a disposable account home so tests
// never touch the real one. Nothing here reads paths or switches from the process environment.
export const testHooks = { at: null, home: null };
export function hook(point, data) { if (testHooks.at) testHooks.at(point, data); }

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
  if (out[1] === 'true') fail('donor-unsupported', 'bare repository: run from a conventional clone with a checkout');
  const info = statSync(commonDir);
  // Lossless identity: bigint inode and birth time (a re-clone at the same path and inode differs).
  const exact = statSync(commonDir, { bigint: true });
  const mainTop = path.basename(commonDir) !== '.git' ? commonDir : path.dirname(commonDir);
  return { commonDir, dev: info.dev, ino: info.ino, inode: exact.ino.toString(), birthtimeNs: exact.birthtimeNs.toString(), uid: info.uid, mainTop, cwd: realpathSync(cwd) };
}

/**
 * The OS account's home directory from the user record (never $HOME, cwd or an override). Tests
 * inject a disposable home through the harness only.
 */
export function accountHome() {
  const raw = testHooks.home ?? os.userInfo().homedir;
  let home;
  try { home = realpathSync(raw); } catch { fail('home-unsupported', `account home ${raw} is not readable; nothing was changed`); }
  const info = statSync(home);
  const uid = typeof process.getuid === 'function' ? process.getuid() : null;
  if (!info.isDirectory() || (uid !== null && info.uid !== uid)) fail('home-unsupported', `account home ${home} is not a directory owned by this user; nothing was changed`);
  return { home, dev: info.dev };
}

/** Exact name of a light slot in the account home; nothing else is ever treated as one. */
export const slotPattern = /^\.img2threejs-light-[0-9]+$/;
/** The one private root of this clone: keyed by the common dir's inode on the home volume. */
export const slotRoot = (donor) => path.join(accountHome().home, `.img2threejs-light-${donor.inode}`);
/** Where the superseded tool kept its root (a sibling of the checkout); reported, never used. */
export const legacyRoot = (donor) => path.join(path.dirname(donor.mainTop), `${path.basename(donor.mainTop)}.light`);

/** Read-only donor prerequisites; runs in the preflight, before any namespace or store write. */
export function assertSupportedDonor(donor) {
  const config = git(['config', '--null', '--name-only', '--list', '--local'], { cwd: donor.cwd, allowFail: true });
  // An unreadable configuration is not an empty one: refuse rather than miss a promisor setting.
  if (config.status !== 0) fail('donor-config', `cannot read the clone's configuration: ${config.stderr.toString().trim()}`);
  const keys = config.stdout.toString().split('\0');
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
  // Markers alone count: a promisor pack or a shallow file means objects may be missing even when
  // the configuration was edited.
  if (existsSync(path.join(donor.commonDir, 'shallow'))) fail('donor-shallow', 'shallow clone (shallow file present); use a complete clone. Nothing was changed.');
  const packs = path.join(objects, 'pack');
  const promisor = existsSync(packs) ? readdirSync(packs).find((name) => name.endsWith('.promisor')) : null;
  if (promisor) fail('donor-promisor', `partial/promisor clone (objects/pack/${promisor}); use a complete clone. Nothing was changed.`);
  for (const name of ['info/grafts', 'objects/info/grafts']) {
    if (existsSync(path.join(donor.commonDir, name))) fail('donor-unsupported', `${name} rewrites history; unsupported. Nothing was changed.`);
  }
  const uid = typeof process.getuid === 'function' ? process.getuid() : null;
  if (uid !== null && donor.uid !== uid) fail('donor-owner', `${donor.commonDir} is owned by another user; unsupported. Nothing was changed.`);
  if (statSync(objects).dev !== donor.dev) fail('cross-device', `${objects} is on another volume than ${donor.commonDir}; unsupported. Nothing was changed.`);
  return objects;
}

/** Read-only proof, against the donor itself, that the base and all its objects are present. */
export function verifyDonorBase(donor, base) { verifyConnected(donor.commonDir, base); }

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
  const paths = new Set([donor.mainTop, donor.commonDir]);
  for (const item of registrations(null, donor.commonDir)) paths.add(existsSync(item) ? realpathSync(item) : item);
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

/**
 * Write-free resolution of this clone's one private root: `<account home>/.img2threejs-light-<inode
 * of the common dir>`. The home must be on the clone's volume and outside every checkout. An
 * existing slot is used only when its schema-2 marker records exactly this clone (path, device,
 * inode, birth time, owner); a moved clone is refused (no rebind) and a schema-1 root is legacy.
 * Returns { root, exists, store, identity }.
 */
export function resolveRoot(donor) {
  const { home, dev } = accountHome();
  for (const owned of donorOwnedPaths(donor)) {
    if (inside(home, owned)) fail('home-unsupported', `account home ${home} is inside the clone path ${owned}; unsupported. Nothing was changed.`);
  }
  if (dev !== donor.dev) fail('cross-device', `the clone (${donor.commonDir}) and the account home (${home}) are on different volumes; light workspaces need the clone on the home volume. Nothing was changed.`);
  const root = path.join(home, `.img2threejs-light-${donor.inode}`);
  const identity = { schemaVersion: 2, donorCommonDir: donor.commonDir, dev: donor.dev, ino: donor.ino, inode: donor.inode, birthtimeNs: donor.birthtimeNs, uid: donor.uid, root };
  const info = lstatSync(root, { throwIfNoEntry: false });
  if (!info) return { root, exists: false, store: path.join(root, 'store.git'), identity };
  if (!info.isDirectory() || realpathSync(root) !== root) fail('root-unsafe', `${root} is not a real directory; nothing was changed`);
  const marker = path.join(root, 'namespace.json');
  let markerInfo = lstatSync(marker, { throwIfNoEntry: false });
  // A concurrent cold creator publishes the marker with the directory; wait briefly for that,
  // never adopt a directory that stays without a marker.
  for (let i = 0; !markerInfo && i < 30 && isEmptyOwnDir(root); i++) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    markerInfo = lstatSync(marker, { throwIfNoEntry: false });
  }
  if (!markerInfo) fail('root-foreign', `${root} exists without a namespace marker; refusing to adopt it (even empty paths are never adopted). Nothing was changed.`);
  if (!markerInfo.isFile()) fail('root-unsafe', `${marker} is not a regular file; refusing to use ${root}`);
  let known;
  try { known = readJsonFile(marker); } catch { fail('root-foreign', `${marker} is unreadable; nothing was changed`); }
  if (known.schemaVersion !== 2) fail('legacy-root', `${root} was written by an older light tool (schema ${known.schemaVersion}); it is left untouched. Use that version for it.`);
  if (known.inode !== identity.inode || known.dev !== identity.dev || known.birthtimeNs !== identity.birthtimeNs || known.uid !== identity.uid || known.root !== root) {
    fail('root-foreign', `${root} belongs to another clone (recorded ${known.donorCommonDir}, inode ${known.inode}, born ${known.birthtimeNs}); nothing was changed`);
  }
  if (known.donorCommonDir !== donor.commonDir) {
    fail('root-moved', `${root} belongs to this clone as it was recorded at ${known.donorCommonDir}; it is now at ${donor.commonDir}. Nothing was changed: move the clone back to continue (there is no automatic rebind); your workspaces and their branches stay under ${root}.`);
  }
  return { root, exists: true, store: path.join(root, 'store.git'), identity: known };
}

/**
 * Before a new slot is allocated: every other exact-name slot in the home must have a readable
 * marker, and none may record this clone's path (a different clone was there; its store is never
 * inherited, and a new slot beside it would hide it).
 */
export function assertSlotFree(donor, root) {
  const home = path.dirname(root);
  for (const name of readdirSync(home).filter((entry) => slotPattern.test(entry) && path.join(home, entry) !== root)) {
    let known;
    try { known = readJsonFile(path.join(home, name, 'namespace.json')); } catch {
      fail('root-ambiguous', `${path.join(home, name)} has no readable marker; cannot prove it does not belong to this clone. Nothing was changed.`);
    }
    if (known.donorCommonDir === donor.commonDir) {
      fail('root-conflict', `${path.join(home, name)} records a different clone at ${donor.commonDir} (inode ${known.inode}); it is not inherited and nothing was changed. Inspect it, or move it aside if you no longer need it.`);
    }
  }
}

function isEmptyOwnDir(dir) {
  try {
    const info = lstatSync(dir);
    return info.isDirectory() && (typeof process.getuid !== 'function' || info.uid === process.getuid()) && readdirSync(dir).length === 0;
  } catch { return false; }
}

/**
 * Every existing private child must be exactly what this tool creates: a real directory (no
 * symlink, alias or file) owned by this user and not writable by others. Read-only.
 */
export function assertPrivateLayout(root) {
  const uid = typeof process.getuid === 'function' ? process.getuid() : null;
  for (const name of [...rootDirs, 'store.git']) {
    const dir = path.join(root, name);
    const info = lstatSync(dir, { throwIfNoEntry: false });
    if (!info) continue;
    if (!info.isDirectory() || realpathSync(dir) !== dir) fail('root-unsafe', `${dir} is not a real directory (symlink, alias or file); refusing to use ${root}. Nothing was changed.`);
    if ((uid !== null && info.uid !== uid) || (info.mode & 0o022)) fail('root-unsafe', `${dir} is owned by another user or writable by others (mode ${(info.mode & 0o777).toString(8)}); refusing to use it. Nothing was changed.`);
  }
}

/**
 * Validate first, then create. A missing root is assembled completely (marker + private dirs) in
 * a pending sibling. Publication first claims the target name with an exclusive mkdir (it fails
 * on any existing entry, empty or not, so a directory that appeared meanwhile is never replaced),
 * then renames the assembled root over that just-claimed empty directory. A creator that loses the
 * claim adopts the winner's root only after the same validation (marker identity), and removes
 * exactly the files it created itself.
 */
export function openRoot(donor) {
  let resolved = resolveRoot(donor);
  const real = resolved.root;
  if (!resolved.exists) {
    assertSlotFree(donor, real);
    resolved = { ...resolved, identity: { ...resolved.identity, namespace: randomUUID() } };
    const pending = path.join(path.dirname(real), `.${path.basename(real)}.pending-${randomUUID()}`);
    mkdirSync(pending, { mode: 0o700 });
    for (const dir of rootDirs) mkdirSync(path.join(pending, dir), { mode: 0o700 });
    writeJsonAtomic(path.join(pending, 'namespace.json'), resolved.identity);
    hook('root-before-publish', { root: real, pending });
    const discard = () => {
      // Discard only our own just-created, still-empty skeleton.
      unlinkSync(path.join(pending, 'namespace.json'));
      for (const dir of rootDirs) rmdirSync(path.join(pending, dir));
      rmdirSync(pending);
    };
    let claimed = false;
    try { mkdirSync(real, { mode: 0o700 }); claimed = true; } catch (error) { if (error.code !== 'EEXIST') { discard(); throw error; } }
    if (claimed) {
      try { renameSync(pending, real); } catch (error) {
        discard();
        fail('root-foreign', `${real} received foreign content while it was being published; it is left as found. Nothing else was changed.`);
      }
      fsyncDir(path.dirname(real));
    } else {
      discard();
      resolved = resolveRoot(donor);
      if (!resolved.exists) fail('root-foreign', `${real} appeared during publication and is not a light root`);
    }
  }
  assertPrivateLayout(real);
  for (const dir of rootDirs) {
    // Older roots may lack a newer private dir: create it exclusively (never through a link).
    if (!lstatSync(path.join(real, dir), { throwIfNoEntry: false })) mkdirSync(path.join(real, dir), { mode: 0o700 });
  }
  return { root: real, store: path.join(real, 'store.git'), identity: resolved.identity };
}

// ---------------------------------------------------------------- leases (locks)
//
// A lease is the directory locks/<name>.lock holding owner.json (random token, operation, PID, OS
// process start, host). It is published fully assembled with one rename, which fails when the name
// exists and is not empty, so a lease is never observable without its owner record.
//
// Recovery never moves or vacates the canonical lease. A recoverer first publishes its own mutex
// locks/<name>.lock/recovering (exclusive: one recoverer at a time). Under that mutex it re-reads
// owner.json and replaces it in place (atomic file rename) only if the token is still the one it
// judged stale and that owner is still proven gone. Every in-place owner change happens under the
// mutex, so a second recoverer that judged the same owner stale finds a different token and backs
// off: a live successor is never displaced. A live holder releases by renaming its whole lease away.

/**
 * Process incarnation from the kernel and the OS: `absent` only when the kernel reports no such
 * process (ESRCH). A process that exists but whose start cannot be read is `unknown`, never absent.
 */
export function processInfo(pid) {
  try { process.kill(pid, 0); } catch (error) {
    if (error.code === 'ESRCH') return { state: 'absent', start: null };
    if (error.code !== 'EPERM') return { state: 'unknown', start: null };
  }
  const out = spawnSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', env: { PATH: process.env.PATH ?? '/usr/bin:/bin', LC_ALL: 'C', TZ: 'UTC' } });
  const start = out.stdout?.trim();
  if (out.error || out.status !== 0 || !start) return { state: 'unknown', start: null };
  return { state: 'alive', start };
}
let selfStart;
const ownStart = () => (selfStart === undefined ? (selfStart = processInfo(process.pid).start) : selfStart);

/**
 * `gone` only if the owner ran on this host and either the kernel has no process with its PID, or
 * the process now holding that PID has a different recorded OS start (a reused PID). The same
 * start (indistinguishable incarnations), an unreadable start, another host, a malformed record or
 * any failed query is never `gone`.
 */
export function ownerState(owner) {
  if (!owner || !Number.isInteger(owner.pid) || owner.pid <= 0 || owner.host !== os.hostname()) return 'unknown';
  const now = processInfo(owner.pid);
  if (now.state === 'absent') return 'gone';
  // Start times compare only when both were read the same way (UTC, C locale); otherwise the
  // incarnation cannot be distinguished and the owner is treated as running.
  if (now.state === 'alive') return owner.start && owner.startTz === 'UTC' && now.start !== owner.start ? 'gone' : 'live';
  return 'unknown';
}

const lockDir = (root, name) => path.join(root, 'locks', `${name}.lock`);
const readOwner = (dir) => { try { return readJsonFile(path.join(dir, 'owner.json')); } catch { return null; } };
export const isLocked = (root, name) => Boolean(lstatSync(lockDir(root, name), { throwIfNoEntry: false }));
export const leaseOwner = (root, name) => readOwner(lockDir(root, name));

/** Publish a directory holding one JSON record at `dest` with a single rename; false if taken. */
function publishRecordDir(root, dest, file, record) {
  const temp = path.join(root, 'locks', `.${path.basename(dest)}.${record.token}.${randomUUID().slice(0, 8)}.tmp`);
  mkdirSync(temp, { mode: 0o700 });
  writeJsonAtomic(path.join(temp, file), record);
  try {
    if (lstatSync(dest, { throwIfNoEntry: false })) { const busy = new Error('busy'); busy.code = 'EEXIST'; throw busy; }
    renameSync(temp, dest);
    return true;
  } catch (error) {
    unlinkSync(path.join(temp, file)); rmdirSync(temp);
    if (['EEXIST', 'ENOTEMPTY', 'ENOENT'].includes(error.code)) return false;
    throw error;
  }
}

/** Retract a directory record this process published, only while it still carries our token. */
function retractRecordDir(root, dir, file, token) {
  let record = null;
  try { record = readJsonFile(path.join(dir, file)); } catch { return; }
  if (record?.token !== token) return;
  const gone = path.join(root, 'locks', `.${path.basename(dir)}.done-${token}`);
  renameSync(dir, gone);
  unlinkSync(path.join(gone, file));
  try { rmdirSync(gone); } catch { /* holds a concurrent recoverer's mutex: left outside the canonical path */ }
}

/** One serialized, in-place transfer of a lease whose owner `held` was judged gone. */
function transfer(root, name, held, owner) {
  const dir = lockDir(root, name);
  const mutex = path.join(dir, 'recovering');
  const me = { token: owner.token, pid: owner.pid, start: owner.start, startTz: 'UTC', host: owner.host, operation: owner.operation, at: new Date().toISOString() };
  if (!publishRecordDir(root, mutex, 'recoverer.json', me)) return lstatSync(dir, { throwIfNoEntry: false }) ? 'recovering' : 'retry';
  try {
    hook('lease-recovering', { name, held });
    const now = readOwner(dir);
    if (!now || now.token !== held.token || ownerState(now) !== 'gone') return 'changed';
    writeJsonAtomic(path.join(dir, 'owner.json'), { ...owner, recoveredFrom: { token: held.token, pid: held.pid, start: held.start, operation: held.operation } });
    return 'ours';
  } finally { retractRecordDir(root, mutex, 'recoverer.json', owner.token); }
}

/**
 * Exclusive lease. Takeover is never implicit: the caller passes `takeover` — `{ operation }` for
 * an explicit resume/remove/restore of that same operation, or `{ any: true }` for shared private
 * state whose holders only write unpublished temporary paths (store snapshot, dependency install,
 * generations) — and the recorded owner must be proven gone. Anything ambiguous is refused with the
 * owner's identity and nothing is changed. `intent` is kept in the owner record, so an operation
 * interrupted before its first journal record is still listed with its exact resume command.
 */
export function acquire(root, name, operation, { waitMs = 0, takeover = null, releaseOnExit = false, intent = null } = {}) {
  const dir = lockDir(root, name);
  const deadline = Date.now() + waitMs;
  const token = randomUUID();
  const owner = { token, pid: process.pid, start: ownStart(), startTz: 'UTC', host: os.hostname(), operation, startedAt: new Date().toISOString(), ...(intent ? { intent } : {}) };
  for (;;) {
    if (publishRecordDir(root, dir, 'owner.json', owner)) break;
    const held = readOwner(dir);
    if (!held && !lstatSync(dir, { throwIfNoEntry: false })) continue; // released meanwhile
    const eligible = Boolean(takeover && held && (takeover.any || held.operation === takeover.operation));
    const state = held ? ownerState(held) : 'unknown';
    let why = !held ? 'its owner record is unreadable' : !takeover ? 'it is in use or its owner was interrupted'
      : !eligible ? 'it belongs to a different operation'
        : state === 'live' ? 'its owner is running (it cannot be proven to have exited)' : 'its owner cannot be proven to have exited';
    if (eligible && state === 'gone') {
      hook('lease-judged', { name, held });
      const result = transfer(root, name, held, owner);
      if (result === 'ours') break;
      if (result === 'retry' || result === 'changed') continue;
      why = `another process is recovering it (${path.join(dir, 'recovering')})`;
    }
    if (Date.now() < deadline) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100); continue; }
    const who = held ? `operation ${JSON.stringify(held.operation)} (pid ${held.pid} on ${held.host}, since ${held.startedAt})` : 'an unreadable owner record';
    fail('locked', `${name} is held by ${who}; ${why}. Nothing was changed. npm run light -- list shows every lease and its owner's state; resume an interrupted operation with the command it prints (a lease is recovered only when its recorded process is proven gone). Never delete a lease while a light process may be running.`);
  }
  let mine = true;
  // Long-running servers: a library's own signal handler (Vite installs one) may call
  // process.exit() first; the lease is still released, synchronously, by its owner on exit.
  const onExit = () => { try { release(); } catch { /* reported by list; recoverable when proven gone */ } };
  if (releaseOnExit) process.once('exit', onExit);
  const release = () => {
    if (!mine) return;
    mine = false;
    process.removeListener('exit', onExit);
    const current = readOwner(dir);
    if (current?.token !== token) fail('lock-lost', `${name}: lease ${dir} is no longer ours (owner ${JSON.stringify(current)}); leaving it untouched`);
    retractRecordDir(root, dir, 'owner.json', token);
  };
  release.token = token;
  return release;
}

/** acquire() that waits without blocking the event loop (a server keeps answering while it waits). */
export async function acquireAsync(root, name, operation, { waitMs = 0, ...options } = {}) {
  const deadline = Date.now() + waitMs;
  for (;;) {
    try { return acquire(root, name, operation, { ...options, waitMs: 0 }); } catch (error) {
      if (error.code !== 'locked' || Date.now() >= deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
}

/** Every lease with its owner record and the owner's state (read-only; used by list). */
export function leases(root) {
  const dir = path.join(root, 'locks');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((entry) => entry.endsWith('.lock')).sort().map((entry) => {
    const owner = readOwner(path.join(dir, entry));
    return { name: entry.slice(0, -'.lock'.length), owner, state: owner ? ownerState(owner) : 'unknown', recovering: existsSync(path.join(dir, entry, 'recovering')) };
  });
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
  // Holders only write an unpublished store.pending-* directory, so a proven-gone holder's lease is
  // recoverable by anyone; its pending directory is left in place for inspection, never adopted.
  const release = acquire(ctx.root, 'store', `snapshot ${base}`, { waitMs: 120_000, takeover: { any: true } });
  try {
    hook('store-leased', { base });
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
    const ownerFile = path.join(ctx.store, 'light-owner.json');
    if (!lstatSync(ownerFile, { throwIfNoEntry: false })?.isFile()) fail('store-foreign', `${ownerFile} is missing or not a regular file; the store is not reused`);
    const owner = readJsonFile(ownerFile);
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
  // The default parent (<root>/trees) may not exist yet during the read-only preflight of a cold
  // root: it is validated logically (no alias in its existing ancestors) and checked again later.
  const planned = parent === path.join(ctx.root, 'trees') && !lstatSync(parent, { throwIfNoEntry: false });
  let realParent;
  if (planned) realParent = canonicalPath(parent).canonical;
  else try { realParent = realpathSync(parent); } catch { fail('invalid-path', `parent of ${target} does not exist`); }
  const canonical = path.join(realParent, path.basename(target));
  if (canonical !== path.resolve(target)) fail('invalid-path', `${target} has a symlinked component; use ${canonical}`);
  if (existsSync(canonical) || lstatSync(canonical, { throwIfNoEntry: false })) fail('target-exists', `${canonical} already exists (even empty paths are never adopted)`);
  if (inside(canonical, ctx.root) && path.dirname(canonical) !== path.join(ctx.root, 'trees')) fail('invalid-path', `${canonical} is inside the private light root; only ${path.join(ctx.root, 'trees')}/<slug> is allowed there`);
  if (inside(ctx.root, canonical)) fail('invalid-path', `${canonical} contains the light root`);
  // Case-insensitive volumes: refuse a sibling that differs only by case.
  const lower = path.basename(canonical).toLowerCase();
  if (!planned && readdirSync(realParent).some((name) => name.toLowerCase() === lower)) fail('target-exists', `${canonical} collides by case with an existing entry`);
  const registered = donorOwnedPaths(donor).concat(existsSync(ctx.store) ? registrations(null, ctx.store) : []);
  for (const item of registered) {
    if (inside(canonical, item) || inside(item, canonical)) fail('invalid-path', `${canonical} overlaps registered worktree ${item}`);
  }
  // Read-only preflight works before the root exists: compare with its nearest existing ancestor.
  if (statSync(canonicalPath(realParent).existing).dev !== statSync(canonicalPath(ctx.root).existing).dev) fail('cross-device', 'workspace must be on the same volume as the light root');
  return canonical;
}

/** Registered worktree paths, parsed from NUL-terminated porcelain records (any byte in a path is safe). */
export function registrations(cwd, gitDir) {
  const args = gitDir ? ['--git-dir', gitDir, 'worktree', 'list', '--porcelain', '-z'] : ['worktree', 'list', '--porcelain', '-z'];
  const out = git(args, { cwd, allowFail: true });
  if (out.status !== 0) fail('inventory-failed', `cannot list worktrees (${gitDir ?? cwd}): ${out.stderr.toString().trim()}`);
  return out.stdout.toString().split('\0').filter((field) => field.startsWith('worktree ')).map((field) => field.slice(9));
}

const opFile = (ctx, slug) => path.join(ctx.root, 'ops', `${slug}.json`);
export const readOp = (ctx, slug) => (existsSync(opFile(ctx, slug)) ? readJsonFile(opFile(ctx, slug)) : null);
export function journal(ctx, op, phase, extra = {}) {
  Object.assign(op, extra, { phase, updatedAt: new Date().toISOString() });
  op.history = [...(op.history ?? []), phase];
  writeJsonAtomic(opFile(ctx, op.slug), op);
  hook('journaled', { phase, op });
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
 * materialize. Phases are journaled; tests simulate a crash after each boundary via the hooks.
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
      hook('worktree-added', { op });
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

/** Exact filesystem tree equals the tracked non-skip set: no unknown file, dir, link or ignored entry. */
export function assertRetirable(ctx, op, target = op.target) {
  verifyOwnedWorktree(ctx, { ...op, target });
  const dirty = dirtyEntries(target);
  if (dirty.length) fail('dirty', `refusing to remove ${target}: ${dirty.length} staged/unstaged/untracked/ignored entries (first: ${JSON.stringify(dirty[0].slice(3))}). Commit or move them; nothing was changed.`);
  const tracked = git(['ls-files', '-z', '-t'], { cwd: target }).toString().split('\0').filter(Boolean)
    .filter((line) => !line.startsWith('S ')).map((line) => line.slice(2));
  const actual = inventory(target);
  const expected = expectedInventory(tracked);
  if (!sameInventory(actual, expected)) {
    const unknown = [...actual].filter(([k, v]) => expected.get(k) !== v).map(([k]) => k);
    fail('unknown-files', `refusing to remove ${target}: unknown filesystem entries ${unknown.slice(0, 5).join(', ')}; nothing was changed`);
  }
}

/** The unique retained destination of one operation's author tree (inside the private root). */
export function retainedTreePath(ctx, op) {
  return path.join(ctx.root, 'retired', `${op.slug}-tree-${op.operation}`);
}

/**
 * Retain, never delete. The author tree is moved (a registered `git worktree move`, which keeps
 * every byte, the per-tree admin dir and the branch) to a unique destination that was journaled
 * before the move. Writes through handles opened before the move land in the retained tree. The
 * move is complete only when the retained registration verifies at the destination: same per-tree
 * gitdir, back-pointer to the destination, same branch, original path absent.
 */
export function moveRetained(ctx, op, from, to) {
  if (!inside(to, path.join(ctx.root, 'retired')) || path.dirname(to) !== path.join(ctx.root, 'retired')) fail('invalid-path', `retained destination ${to} is not a private retired path`);
  if (lstatSync(to, { throwIfNoEntry: false })) fail('retire-ambiguous', `retained destination ${to} already exists; nothing was moved`);
  git(['--git-dir', ctx.store, 'worktree', 'move', from, to]);
  fsyncDir(path.dirname(to));
}

export function verifyRetained(ctx, op, at) {
  verifyOwnedWorktree(ctx, { ...op, target: at });
  if (!registrations(null, ctx.store).some((item) => (existsSync(item) ? realpathSync(item) : item) === at)) fail('retire-unverified', `${at} is not registered in ${ctx.store}`);
}

export { execFileSync };
