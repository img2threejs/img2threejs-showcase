// Private, hardlink-only Git administration for light workspaces.
//
// The donor clone (the user's existing checkout) is only ever READ: rev-parse/ls-tree/cat-file
// with optional locks disabled. Its immutable object files are hardlinked into a private bare
// store beside it; every ref, config, index, sparse pattern and worktree registration lives in the
// store. No alternates, no copy fallback, no fetch, no hooks, no ambient GIT_* configuration.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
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

// core.attributesFile=<null device>: no ambient user attributes (the XDG default
// $XDG_CONFIG_HOME/git/attributes is read even when the global config is disabled). Checkout and
// its verification see the same sources: the pinned tree's .gitattributes plus the private store's
// own info/attributes, which the tool never creates and checks is absent.
const safety = ['-c', `core.hooksPath=${os.devNull}`, '-c', 'core.fsmonitor=false', '-c', 'maintenance.auto=false',
  '-c', 'gc.auto=0', '-c', 'protocol.allow=never', '-c', 'core.untrackedCache=false', '-c', 'feature.manyFiles=false',
  '-c', `core.attributesFile=${os.devNull}`];

export function git(args, { cwd, input, allowFail = false, env, claim = null, region = null } = {}) {
  // A mutating Git child of an operation is bound to its claim (launch/exit evidence in the log).
  const result = claim
    ? runChild(claim, `git ${args.filter((arg) => !arg.startsWith('-') && !arg.startsWith('/')).slice(0, 2).join(' ')}`, region ?? cwd, 'git', [...safety, ...args], { cwd, input, env: gitEnv(env) })
    : spawnSync('git', [...safety, ...args], { cwd, input, env: gitEnv(env), maxBuffer: 1 << 28 });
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
  // A checkout of a tool-owned private store (a light tree, a retired tree, or a legacy root) is
  // never a clone: deriving a slot from it would make a second owner of the same work.
  assertNotPrivate(commonDir, realpathSync(cwd));
  if (out[2] === 'true') fail('donor-shallow', 'shallow clone: light workspaces need a complete local clone (git fetch --unshallow in your own clone first)');
  if (out[1] === 'true') fail('donor-unsupported', 'bare repository: run from a conventional clone with a checkout');
  const info = statSync(commonDir);
  // Lossless identity: bigint inode and birth time (a re-clone at the same path and inode differs).
  const exact = statSync(commonDir, { bigint: true });
  const mainTop = path.basename(commonDir) !== '.git' ? commonDir : path.dirname(commonDir);
  return { commonDir, dev: info.dev, ino: info.ino, inode: exact.ino.toString(), birthtimeNs: exact.birthtimeNs.toString(), uid: info.uid, mainTop, cwd: realpathSync(cwd) };
}

/**
 * Read-only: refuse when the common dir is a light store (it carries light-owner.json, is named
 * store.git/store.pending-* inside a root, or a namespace marker or exact slot name is among the
 * ancestors of the common dir or of the invocation directory). The owning clone recorded in the
 * root's marker is named so the user can run the command from there. Never cleans or migrates.
 */
export function assertNotPrivate(commonDir, cwd) {
  let root = null;
  if (lstatSync(path.join(commonDir, 'light-owner.json'), { throwIfNoEntry: false })) root = path.dirname(commonDir);
  for (const start of [commonDir, cwd]) {
    for (let dir = start; !root; dir = path.dirname(dir)) {
      if (slotPattern.test(path.basename(dir)) || (/\.light$/.test(path.basename(dir)) && lstatSync(path.join(dir, 'store.git'), { throwIfNoEntry: false }))
        || (lstatSync(path.join(dir, 'namespace.json'), { throwIfNoEntry: false }) && lstatSync(path.join(dir, 'store.git'), { throwIfNoEntry: false }))) root = dir;
      if (path.dirname(dir) === dir) break;
    }
  }
  if (!root) return;
  let owner = null;
  try { owner = readJsonFile(path.join(root, 'namespace.json')).donorCommonDir ?? null; } catch { owner = null; }
  const where = owner ? `its clone is ${owner}: run the command from that clone (or one of its ordinary worktrees)` : 'its owning clone is not recorded readably: run the command from your original clone';
  fail('donor-private', `${cwd} belongs to the private light root ${root} (store ${commonDir}), not to a clone; ${where}. Nothing was changed.`);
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
  // Effective configuration as this tool's Git sees it (local, worktree and included files; system
  // and global are disabled for every Git child).
  const config = git(['config', '--null', '--name-only', '--list'], { cwd: donor.cwd, allowFail: true });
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
  // The same read-only layout enumeration the snapshot links from: an already-unsupported object
  // directory is refused here, before any root, namespace or journal exists.
  objectFiles(objects, donor);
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

// ---------------------------------------------------------------- claims (append-only slot logs)
//
// Every exclusive resource <name> (admin store, slug, target/branch reservation, gen, serve, deps)
// is a log directory locks/<name>.log of numbered slots 00000000.json, 00000001.json, ... Each slot
// is written complete and fsynced to a private temp file, then published with an exclusive
// link(2) to the next number (two publishers of the same successor cannot both win), then the
// directory is fsynced. A published slot is never overwritten, renamed or unlinked. Each record
// carries its sequence, key, root namespace, the SHA-256 of its predecessor's bytes and a checksum
// of its own body; a gap, a bad checksum, a broken chain, a foreign entry or an impossible
// transition makes the whole log invalid, which blocks (fail closed) and is never repaired.
//
//   claim        follows genesis or a finish: { token, operation, pid, boot, uid, startedAt, intent? }
//   child-start  only by the holder, before a mutating child (Git/npm/scaffold) is launched:
//                { child: { id, label, region, command, args, pidFile } }; the child itself writes
//                its PID to pidFile before exec, so a launch is provable after the parent dies.
//   child-end    only by the holder, after the child exited: { child: { id, pid, status } }
//   finish       closes exactly the latest claim (its seq, token and slot digest):
//                by "release" (the holder; outcome done|refused) or by "recover" (checked).
//
// There is no automatic takeover. A claim left by an interrupted process stays held until
// `npm run light -- recover <name> --token <token>` appends a finish for it, which requires: the
// token is the latest claim's, its owner is proven gone (a different valid boot, or this boot and
// ESRCH for its PID; the hostname is never consulted), every child it launched without a child-end
// is proven gone the same way, and the log is unchanged when the finish is linked. Two recoverers
// race for the same slot: exactly one wins, and a replay or a stale decision cannot finish a
// successor's claim (it names another token and slot).

const slotName = /^[0-9]{8}\.json$/;
const childPidName = /^child-[0-9a-f-]{36}\.pid$/;
const tempName = /^\.tmp-[0-9a-f-]{36}$/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const uidNow = () => (typeof process.getuid === 'function' ? process.getuid() : null);
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
export const claimLogDir = (root, name) => path.join(root, 'locks', `${name}.log`);
const slotPath = (root, name, seq) => path.join(claimLogDir(root, name), `${String(seq).padStart(8, '0')}.json`);
function rootNamespace(root) {
  try { return readJsonFile(path.join(root, 'namespace.json')).namespace ?? null; } catch { return null; }
}
const sealRecord = (body) => Buffer.from(JSON.stringify({ ...body, sum: sha(Buffer.from(JSON.stringify(body))) }) + '\n');

/** This boot's identity: macOS kern.bootsessionuuid, Linux /proc/sys/kernel/random/boot_id. */
let selfBoot;
export function bootId() {
  if (selfBoot !== undefined) return selfBoot;
  let raw = null;
  try {
    if (process.platform === 'linux') raw = readFileSync('/proc/sys/kernel/random/boot_id', 'utf8');
    else if (process.platform === 'darwin') {
      const out = spawnSync('/usr/sbin/sysctl', ['-n', 'kern.bootsessionuuid'], { encoding: 'utf8' });
      if (out.status === 0) raw = out.stdout;
    }
  } catch { raw = null; }
  const id = raw?.trim().toLowerCase();
  selfBoot = id && uuid.test(id) ? id : null;
  return selfBoot;
}

/**
 * `gone` only with proof: the record names a valid boot and either that boot is not this one, or
 * it is this boot and the kernel reports no process with the recorded PID (ESRCH). An existing PID
 * (whatever its start time), EPERM, a missing/invalid boot id, an unreadable current boot or a
 * malformed record is never gone. The hostname is not consulted.
 */
export function ownerState(owner) {
  const boot = bootId();
  if (!owner || !Number.isInteger(owner.pid) || owner.pid <= 0 || typeof owner.boot !== 'string' || !uuid.test(owner.boot) || !boot) return 'unknown';
  if (owner.boot !== boot) return 'gone';
  try { process.kill(owner.pid, 0); } catch (error) {
    if (error.code === 'ESRCH') return 'gone';
    return error.code === 'EPERM' ? 'live' : 'unknown';
  }
  return 'live';
}

/**
 * Read and validate one claim log (read-only). Returns { name, dir, records, nextSeq, digest (of the
 * last slot, or 'genesis'), held (latest claim when not finished, with its slot and slotDigest),
 * children (child-start records of the held claim without a child-end), invalid (reason) }.
 */
export function readClaims(root, name) {
  const dir = claimLogDir(root, name);
  const out = { name, dir, records: [], nextSeq: 0, digest: 'genesis', held: null, children: [], invalid: null };
  let entries;
  try {
    const info = lstatSync(dir);
    if (!info.isDirectory()) { out.invalid = `${dir} is not a directory`; return out; }
    entries = readdirSync(dir);
  } catch (error) {
    if (error.code !== 'ENOENT') out.invalid = `unreadable (${error.code})`;
    return out;
  }
  const foreign = entries.filter((entry) => !slotName.test(entry) && !childPidName.test(entry) && !tempName.test(entry));
  if (foreign.length) { out.invalid = `unexpected entries ${foreign.slice(0, 5).join(', ')}`; return out; }
  const slots = entries.filter((entry) => slotName.test(entry)).sort();
  const namespace = rootNamespace(root);
  let open = new Map();
  for (let seq = 0; seq < slots.length; seq++) {
    const bad = (why) => { out.invalid = `slot ${slots[seq]}: ${why}`; return out; };
    if (slots[seq] !== path.basename(slotPath(root, name, seq))) return bad(`gap: slot ${path.basename(slotPath(root, name, seq))} is missing`);
    let bytes;
    let record;
    try {
      if (!lstatSync(path.join(dir, slots[seq])).isFile()) return bad('not a regular file');
      bytes = readFileSync(path.join(dir, slots[seq]));
      record = JSON.parse(bytes.toString('utf8'));
    } catch { return bad('unreadable or not JSON'); }
    const { sum, ...body } = record ?? {};
    if (typeof sum !== 'string' || sum !== sha(Buffer.from(JSON.stringify(body)))) return bad('checksum mismatch');
    if (record.v !== 2 || record.seq !== seq || record.key !== name || record.namespace !== namespace || record.prev !== out.digest) return bad('sequence, key, namespace or predecessor digest mismatch');
    if (typeof record.token !== 'string' || !uuid.test(record.token)) return bad('invalid token');
    if (record.kind === 'claim') {
      if (out.held) return bad('claim over an unfinished claim');
      out.held = { ...record, slot: path.join(dir, slots[seq]), slotDigest: sha(bytes) };
      open = new Map();
    } else if (record.kind === 'child-start' || record.kind === 'child-end') {
      if (!out.held || record.token !== out.held.token || typeof record.child?.id !== 'string') return bad('child record outside its claim');
      if (record.kind === 'child-start') {
        if (open.has(record.child.id) || record.child.pidFile !== path.join(dir, `child-${record.child.id}.pid`)) return bad('duplicate or misplaced child');
        open.set(record.child.id, record);
      } else if (!open.delete(record.child.id)) return bad('child-end without child-start');
    } else if (record.kind === 'finish') {
      const c = record.claim;
      if (!out.held || c?.seq !== out.held.seq || c?.token !== out.held.token || c?.digest !== out.held.slotDigest) return bad('finish does not close the latest claim');
      if (!['release', 'recover'].includes(record.by) || (record.by === 'release' && record.token !== out.held.token)) return bad('invalid finish');
      out.held = null;
      open = new Map();
    } else return bad(`unknown kind ${JSON.stringify(record.kind)}`);
    out.records.push(record);
    out.digest = sha(bytes);
    out.nextSeq = seq + 1;
  }
  out.children = [...open.values()];
  return out;
}

/**
 * Append one record as slot `log.nextSeq`. Returns { won: true, slot, digest } or { won: false }
 * when another publisher linked that slot first. A failure before the link (nothing visible) is
 * rethrown as is. Once the slot may be visible, a failure is reported as `claim-uncertain` and
 * NEVER as "not taken": the caller must treat the record as published.
 */
function appendSlot(root, name, log, body) {
  const dir = claimLogDir(root, name);
  if (!lstatSync(dir, { throwIfNoEntry: false })) {
    try { mkdirSync(dir, { mode: 0o700 }); fsyncDir(path.dirname(dir)); } catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  const bytes = sealRecord({ v: 2, seq: log.nextSeq, key: name, namespace: rootNamespace(root), prev: log.digest, ...body });
  const slot = slotPath(root, name, log.nextSeq);
  const temp = path.join(dir, `.tmp-${randomUUID()}`);
  const fd = openSync(temp, 'wx', 0o600);
  try { writeFileSync(fd, bytes); fsyncSync(fd); } finally { closeSync(fd); }
  const dropTemp = () => { try { unlinkSync(temp); } catch { /* a leftover temp is never a slot */ } };
  const uncertain = (error) => new LightError('claim-uncertain',
    `${name}: ${body.kind} slot ${slot} may be visible but could not be confirmed durable (${error.message}). It is treated as published: nothing is retried or released automatically. ${
      body.kind === 'claim' ? `After this process exits, check nothing of operation ${body.operation} still runs, then: npm run light -- recover ${name} --token ${body.token}` : 'npm run light -- list shows its state'}`);
  try {
    hook('slot-linking', { name, slot, kind: body.kind });
    linkSync(temp, slot);
  } catch (error) {
    if (error.code === 'EEXIST') { dropTemp(); return { won: false }; }
    // Unknown link outcome: visible only if the slot holds exactly these bytes.
    // Only a genuinely absent slot (ENOENT) means "not published"; an unreadable one is unknown.
    let seen = null;
    try { seen = readFileSync(slot); } catch (readError) {
      if (readError.code !== 'ENOENT') throw uncertain(error);
      seen = null;
    }
    if (seen === null) { dropTemp(); throw error; }
    if (!seen.equals(bytes)) { dropTemp(); return { won: false }; }
    throw uncertain(error);
  }
  try {
    hook('slot-linked', { name, slot, kind: body.kind });
    fsyncDir(dir);
  } catch (error) { throw uncertain(error); }
  dropTemp();
  return { won: true, slot, digest: sha(bytes) };
}

const invalidLog = (log, code = 'claim-log-invalid') => fail(code, `${log.name}: claim log ${log.dir} is invalid (${log.invalid}); nothing was changed. It is never repaired, replaced or taken over automatically: inspect it.`);

/** The holder appends one record to its own claim; anything else holding the log is lock-lost. */
function appendOwn(root, name, token, body) {
  const log = readClaims(root, name);
  if (log.invalid) invalidLog(log, 'lock-lost');
  if (log.held?.token !== token) fail('lock-lost', `${name}: the claim is no longer ours (latest ${JSON.stringify(log.held?.token ?? 'finished')}); leaving it untouched`);
  const result = appendSlot(root, name, log, { token, ...body });
  if (!result.won) fail('lock-lost', `${name}: slot ${log.nextSeq} was published by another process while we held the claim; leaving it untouched`);
  return result;
}

/**
 * Run a mutating child (Git, npm, scaffold) bound to a held claim: child-start is durable before
 * launch, the child writes its own PID before exec, child-end records its exit. Returns spawnSync's
 * result. A parent that dies in between leaves the child unresolved: recovery then requires proof
 * that this exact child is gone, never only the parent.
 */
export function runChild(claim, label, region, command, args, { cwd, env, input, stdio, encoding } = {}) {
  const id = randomUUID();
  const pidFile = path.join(claimLogDir(claim.claimRoot, claim.claimName), `child-${id}.pid`);
  appendOwn(claim.claimRoot, claim.claimName, claim.token, { kind: 'child-start', operation: claim.operation, child: { id, label, region, command, args, cwd: cwd ?? null, pidFile } });
  const launch = { label, region, pidFile, argv: ['/bin/sh', '-c', 'printf %s "$$" > "$0" && exec "$@"', pidFile, command, ...args] };
  hook('child-launching', launch);
  const result = spawnSync(launch.argv[0], launch.argv.slice(1), { cwd, env, input, stdio, encoding, maxBuffer: 1 << 28 });
  let pid = null;
  try { pid = Number(readFileSync(pidFile, 'utf8')) || null; } catch { pid = null; }
  hook('child-exited', { label, region, pid });
  appendOwn(claim.claimRoot, claim.claimName, claim.token, { kind: 'child-end', operation: claim.operation, child: { id, pid, status: result.status, signal: result.signal ?? null, error: result.error?.code ?? null } });
  return result;
}

/**
 * Exclusive claim, tried until `waitMs` while a running holder finishes. Never taken over: a claim
 * whose holder was interrupted is refused with its owner and the exact checked recovery command.
 * `intent` is kept in the claim, so an operation interrupted before its first journal record is
 * still listed with its exact resume command. Returns release(outcome = 'done' | 'refused'), with
 * .token and .child(label, region, command, args, options) for bound mutating children.
 */
export function acquire(root, name, operation, { waitMs = 0, releaseOnExit = false, intent = null } = {}) {
  const deadline = Date.now() + waitMs;
  const token = randomUUID();
  const claim = { kind: 'claim', token, operation, pid: process.pid, boot: bootId(), uid: uidNow(), startedAt: new Date().toISOString(), ...(intent ? { intent } : {}) };
  let mine = null;
  for (;;) {
    const log = readClaims(root, name);
    if (log.invalid) invalidLog(log);
    if (!log.held) {
      const result = appendSlot(root, name, log, claim);
      if (result.won) { mine = { seq: log.nextSeq, digest: result.digest }; break; }
      continue; // another publisher won this slot: re-read, never apply a stale decision
    }
    const held = log.held;
    const state = ownerState(held);
    // Only a running holder can finish: an interrupted one waits for explicit recovery instead.
    if (state === 'live' && Date.now() < deadline) { pause(100); continue; }
    const who = `operation ${JSON.stringify(held.operation)} (pid ${held.pid}, since ${held.startedAt})`;
    const why = state === 'gone'
      ? `its owner is proven gone; after checking nothing of that operation still runs, finish it with: npm run light -- recover ${name} --token ${held.token}`
      : state === 'live' ? 'its owner is running (it cannot be proven to have exited)' : 'its owner cannot be proven to have exited';
    fail('locked', `${name} is held by ${who}; ${why}. Nothing was changed. npm run light -- list shows every claim; claims are never taken over automatically. Never delete or edit a claim log.`);
  }
  let active = true;
  // Long-running servers: a library's own signal handler may call process.exit() first; the claim
  // is still finished, synchronously, by its owner on exit.
  const onExit = () => { try { release(); } catch { /* reported by list; recoverable when proven gone */ } };
  if (releaseOnExit) process.once('exit', onExit);
  const release = (outcome = 'done') => {
    if (!active) return;
    active = false;
    process.removeListener('exit', onExit);
    appendOwn(root, name, token, { kind: 'finish', by: 'release', outcome: outcome === 'refused' ? 'refused' : 'done', operation, pid: process.pid, boot: bootId(), at: new Date().toISOString(), claim: { seq: mine.seq, token, digest: mine.digest } });
  };
  Object.assign(release, { token, claimRoot: root, claimName: name, operation });
  release.child = (label, region, command, args, options) => runChild(release, label, region, command, args, options);
  return release;
}

/**
 * Checked recovery of one claim: an explicit finish, not an acquisition. The token must be the
 * latest claim's, its owner proven gone and every child it launched without a recorded end proven
 * gone (a child whose PID file is absent cannot be excluded; it is accepted only by naming its id
 * in `childAbsent` after checking). `evidence` (e.g. the operation's journal phase and digest) is
 * recorded in the finish. The log is re-read immediately before the exclusive link; a concurrent
 * recoverer or a replay loses that slot and changes nothing.
 */
export function recoverLease(root, name, token, { childAbsent = [], evidence = null, recheck = null } = {}) {
  const log = readClaims(root, name);
  if (log.invalid) invalidLog(log, 'recover-refused');
  const held = log.held;
  if (!held) fail('recover-refused', `${name} is not held; nothing was changed`);
  if (held.token !== token) fail('recover-refused', `${name} is now held by token ${held.token}, not ${token}; nothing was changed`);
  const state = ownerState(held);
  if (state !== 'gone') fail('recover-refused', `${name}: owner pid ${held.pid} (boot ${held.boot ?? 'unrecorded'}) is ${state === 'live' ? 'running' : 'not provably gone'}; nothing was changed`);
  const children = [];
  for (const start of log.children) {
    const c = start.child;
    let raw = null;
    // Absent means no PID was ever published; an existing but unreadable or non-regular PID file
    // is ambiguous and is refused unchanged (never read as absence).
    try {
      const info = lstatSync(c.pidFile, { throwIfNoEntry: false });
      if (info && !info.isFile()) fail('recover-refused', `${name}: ${c.pidFile} is not a regular file; nothing was changed. Inspect it.`);
      raw = info ? readFileSync(c.pidFile, 'utf8') : null;
    } catch (error) {
      if (error instanceof LightError) throw error;
      fail('recover-refused', `${name}: child PID file ${c.pidFile} exists but cannot be read (${error.code}); its child can be neither confirmed nor excluded. Nothing was changed.`);
    }
    if (raw === null) {
      if (!childAbsent.includes(c.id)) {
        fail('recover-refused', `${name}: child ${c.label} (${c.id}) writing ${c.region} was being launched by the gone owner and its launch can neither be confirmed nor excluded; nothing was changed. Check that no ${c.command} process works on ${c.region}, then: npm run light -- recover ${name} --token ${token} --child-absent ${c.id}`);
      }
      children.push({ id: c.id, label: c.label, pid: null, proof: 'checked-absent' });
      continue;
    }
    const pid = /^[0-9]+$/.test(raw) ? Number(raw) : null;
    const childState = pid ? ownerState({ pid, boot: held.boot }) : 'unknown';
    if (childState !== 'gone') {
      fail('recover-refused', `${name}: child ${c.label} (pid ${pid ?? 'unreadable'}) writing ${c.region} is ${childState === 'live' ? 'still running' : 'not provably gone'}; nothing was changed. Let it finish (or stop it), then re-run: npm run light -- recover ${name} --token ${token}`);
    }
    children.push({ id: c.id, label: c.label, pid, proof: held.boot === bootId() ? 'esrch' : 'other-boot' });
  }
  hook('lease-recovering', { name, held });
  const now = readClaims(root, name);
  if (now.invalid || now.nextSeq !== log.nextSeq || now.digest !== log.digest) fail('recover-refused', `${name} changed while recovering; nothing was changed`);
  // The caller's evidence (e.g. the operation journal's exact bytes and phase) must still hold.
  if (recheck) recheck();
  const result = appendSlot(root, name, log, {
    kind: 'finish', by: 'recover', token: randomUUID(), operation: held.operation, pid: process.pid, boot: bootId(), uid: uidNow(), at: new Date().toISOString(),
    claim: { seq: held.seq, token, digest: held.slotDigest }, proof: { owner: held.boot === bootId() ? 'esrch' : 'other-boot', children }, evidence,
  });
  if (!result.won) fail('recover-refused', `${name} was recovered or changed by another process; nothing was changed`);
  return { ...held, retained: held.slot, finish: result.slot, children };
}

/** acquire() that waits without blocking the event loop (a server keeps answering while it waits). */
export async function acquireAsync(root, name, operation, { waitMs = 0, ...options } = {}) {
  const deadline = Date.now() + waitMs;
  for (;;) {
    try { return acquire(root, name, operation, { ...options, waitMs: 0 }); } catch (error) {
      if (error.code !== 'locked' || Date.now() >= deadline || ownerState(readClaims(root, name).held) !== 'live') throw error;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
}

/** The latest unfinished claim of <name>, or null. */
export const leaseOwner = (root, name) => readClaims(root, name).held;
export const isLocked = (root, name) => Boolean(leaseOwner(root, name));

/** Every claim log name under locks/. */
function claimNames(root) {
  const dir = path.join(root, 'locks');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((entry) => entry.endsWith('.log')).sort().map((entry) => entry.slice(0, -'.log'.length));
}

/** Every held or invalid claim with its owner state (read-only; used by list). */
export function leases(root) {
  return claimNames(root).map((name) => readClaims(root, name)).filter((log) => log.held || log.invalid).map((log) => ({
    name: log.name, owner: log.held, state: log.invalid ? 'invalid' : ownerState(log.held), invalid: log.invalid, children: log.children,
  }));
}

/**
 * Every create request that still owns its slug, target and branch (read-only), whatever its
 * state: `held` (its claim is unfinished: running or interrupted, before or after recovery is
 * decided), `recovered` (finished by recovery, never completed since). A request leaves this list
 * only when a claim of the same operation is released "done", or (decided by the caller) when its
 * journal shows it ready or later. A "refused" release only drops a request that was never
 * recovered before (a refused resume keeps its reservation). Invalid logs are returned as such.
 */
export function pendingIntents(root) {
  const out = [];
  for (const name of claimNames(root).filter((entry) => entry.startsWith('slug-'))) {
    const log = readClaims(root, name);
    if (log.invalid) { out.push({ name, invalid: log.invalid }); continue; }
    const claims = new Map();
    const pending = new Map();
    for (const record of log.records) {
      if (record.kind === 'claim') {
        claims.set(record.seq, record);
        if (record.intent) {
          const prior = pending.get(record.operation);
          pending.set(record.operation, { name, operation: record.operation, intent: record.intent, claimSeq: record.seq, state: 'held', wasRecovered: prior?.state === 'recovered' || Boolean(prior?.wasRecovered) });
        }
      }
      if (record.kind !== 'finish') continue;
      const claim = claims.get(record.claim.seq);
      const entry = claim ? pending.get(claim.operation) : null;
      if (!entry) continue;
      if (record.by === 'recover') pending.set(claim.operation, { ...entry, state: 'recovered' });
      else if (record.outcome === 'done') pending.delete(claim.operation);
      else if (entry.claimSeq === claim.seq) {
        if (entry.wasRecovered) pending.set(claim.operation, { ...entry, state: 'recovered' });
        else pending.delete(claim.operation);
      }
    }
    out.push(...pending.values());
  }
  return out;
}

/** The latest claim of slug-<slug> for <operation> that carries an intent (held or finished). */
export function claimIntent(root, slug, operation) {
  const log = readClaims(root, `slug-${slug}`);
  if (log.invalid) invalidLog(log);
  return log.records.filter((record) => record.kind === 'claim' && record.operation === operation && record.intent?.slug === slug).at(-1) ?? null;
}

// ---------------------------------------------------------------- object snapshot

const loose = /^[0-9a-f]{2}\/[0-9a-f]{38}$/;
const packed = /^pack\/pack-[0-9a-f]{40}\.(?:pack|idx|rev)$/;
const ignored = /^(?:info\/packs|info\/commit-graph|info\/commit-graphs\/.*|pack\/multi-pack-index.*|pack\/pack-[0-9a-f]{40}\.(?:keep|bitmap|mtimes)|pack\/tmp_.*|tmp_.*|[0-9a-f]{2}\/tmp_.*|incoming-.*)$/;

const objectDir = /^(?:[0-9a-f]{2}|pack|info|info\/commit-graphs)$/;
const layout = (why) => fail('donor-object-layout', `${why}; unsupported object layout, nothing was changed`);

/**
 * Read-only inventory of the donor's object directory, shared by the preflight and the snapshot:
 * only known directories, regular loose/pack files (each pack with its index), owned by the
 * clone's user on the clone's device; anything else is a refusal.
 */
function objectFiles(objects, donor = null) {
  const out = [];
  const walk = (prefix) => {
    for (const entry of readdirSync(path.join(objects, prefix), { withFileTypes: true })) {
      const name = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (/\.promisor$/.test(name)) fail('donor-promisor', `promisor pack ${name}`);
      if (entry.isDirectory() && !loose.test(name) && !packed.test(name)) {
        if (objectDir.test(name)) { walk(name); continue; }
        if (ignored.test(name)) continue; // transient Git temp/quarantine directories, never linked
        layout(`unsupported object directory ${name}`);
      }
      if (loose.test(name) || packed.test(name)) {
        if (!entry.isFile()) layout(`object ${name} is not a regular file`);
        if (donor) {
          const info = lstatSync(path.join(objects, name));
          if (info.dev !== donor.dev || (donor.uid !== null && info.uid !== donor.uid)) layout(`object ${name} is on another device or owned by another user`);
        }
        out.push(name);
      } else if (!ignored.test(name)) layout(`unsupported object layout entry ${name}`);
    }
  };
  walk('');
  const names = new Set(out);
  for (const name of out.filter((item) => packed.test(item))) {
    const stem = name.replace(/\.(?:pack|idx|rev)$/, '');
    if (!names.has(`${stem}.pack`) || !names.has(`${stem}.idx`)) layout(`${name} has no complete .pack/.idx pair`);
  }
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
  const release = acquire(ctx.root, 'store', `snapshot ${base}`, { waitMs: 120_000 });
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
 *
 * The initial checkout is one exclusive Git writer transaction. Git serializes every index writer
 * on `<per-tree admin>/index.lock` (O_CREAT|O_EXCL). After a read-only eligibility proof this tool
 * claims that exact lock itself (never adopting one that exists), re-proves the initial endpoint
 * while holding it, writes the sparse settings, and runs `read-tree -mu` into an operation-private
 * alternate index (`light-index-<operation>`, so the child never opens the held lock). The verified
 * result is published by link(2) to the absent canonical index (EEXIST: nothing is replaced), then
 * the own lock is released. An ordinary `git add`/`git apply --cached` either finished before the
 * claim (its index is seen and refused unchanged) or is refused by Git's own lock check.
 */
export function createWorktree(ctx, op) {
  if (typeof ctx.claim?.child !== 'function') fail('unbound-child', 'internal: mutating Git children must be bound to the operation claim');
  const { target, branch, base, paths } = op;
  if (op.phase === 'reserved') {
    const branchExists = git(['--git-dir', ctx.store, 'show-ref', '--verify', '--quiet', `refs/heads/${branch}`], { allowFail: true }).status === 0;
    if (lstatSync(target, { throwIfNoEntry: false })) {
      // Registration gap: `worktree add` finished but its journal record did not. Adopt only the
      // exact pair this operation creates (pointer-only tree, our branch at the base, back-pointing
      // per-tree admin in the private store with exactly the entries `worktree add --no-checkout`
      // writes); anything else is left untouched and reported, the journal included.
      const unsafe = (why) => fail('resume-unsafe', `${target} exists but is not exactly the registration this operation creates (${why}); nothing was changed. Inspect it: if it is not yours move it away, then resume with --resume ${op.operation}.`);
      if (!branchExists || branchTip(ctx, branch) !== base) unsafe(`branch ${branch} is not at ${base}`);
      if (!sameInventory(inventory(target), new Map([['.git', 'file']]))) unsafe('it contains files');
      let gitdir;
      try {
        verifyOwnedWorktree(ctx, { ...op, gitdir: undefined });
        gitdir = realpathSync(text(git(['rev-parse', '--path-format=absolute', '--git-dir'], { cwd: target })));
      } catch (error) { unsafe(error.message); }
      const a = adminState(ctx, { ...op, gitdir }, null);
      if (a.why) unsafe(a.why);
      if (a.step !== 0 || a.index || a.lock || a.privateIndex || a.privateLock) unsafe('its per-tree admin is not a fresh --no-checkout registration');
      journal(ctx, op, 'registered', { gitdir, adoptedRegistration: true });
    } else {
      if (branchExists) fail('branch-exists', `branch ${branch} already exists in the private store without a workspace; nothing was changed. Inspect it (git --git-dir ${ctx.store} log ${branch}) and choose --branch, or resume after removing it yourself`);
      git(['--git-dir', ctx.store, 'worktree', 'add', '--no-checkout', '-b', branch, target, base], { claim: ctx.claim, region: target });
      hook('worktree-added', { op });
      const first = inventory(target);
      if (!sameInventory(first, new Map([['.git', 'file']]))) fail('eager-checkout', `worktree add wrote ${[...first.keys()].join(', ')}`);
      journal(ctx, op, 'registered', { gitdir: realpathSync(text(git(['rev-parse', '--path-format=absolute', '--git-dir'], { cwd: target }))) });
    }
  }
  if (op.phase !== 'registered') return;
  verifyOwnedWorktree(ctx, op);
  if (text(git(['rev-parse', 'HEAD'], { cwd: target })) !== base) fail('resume-unsafe', 'registered branch advanced; refusing to rewrite it');
  const patterns = sparsePatterns(paths, op.extraFiles ?? []);
  const unsafe = (why) => fail('resume-unsafe', `registered worktree ${target} is neither the initial registration nor exactly the completed selection (${why}); nothing was changed. Inspect it; resume with --resume ${op.operation} once it is either.`);
  const files = indexFiles(op);
  const pointerOnly = (now) => sameInventory(now, new Map([['.git', 'file']]));
  let a = adminState(ctx, op, patterns);
  if (a.why) unsafe(a.why);
  const now = inventory(target);
  if (!pointerOnly(now)) {
    // The checkout ran before its journal record (the process was interrupted in between). Accept
    // only the exact complete result, in one of the states this transaction passes through, and
    // advance by journal alone; any dirty, partial, mixed or foreign state is refused unchanged.
    let why = null;
    if (a.index && !a.lock && !a.privateIndex && !a.privateLock) {
      why = completedReadTree(ctx, op, now, files.index); // published, lock released
      if (why) unsafe(why);
    } else if (a.lock?.own && a.step === 3 && !a.privateLock && (a.index || a.privateIndex)) {
      if (a.index && a.privateIndex && !sameFile(files.index, files.private)) unsafe('both a canonical and a private index exist and differ');
      why = completedReadTree(ctx, op, now, a.index ? files.index : files.private);
      if (why) unsafe(why);
      publishIndex(ctx, op, files, a.lock);
    } else unsafe(a.lock && !a.lock.own ? 'a Git index.lock that this operation did not create is present (another Git command is writing this tree, or was interrupted)'
      : 'its Git index state is not one this operation produces');
    op.initialPatterns = patterns;
    journal(ctx, op, 'materialized', { readTreeReconciled: true });
    return;
  }
  // Pointer-only. Index and working tree are one endpoint: any canonical or private index (an
  // author's staged entry, or a completed checkout whose files were moved away) is refused.
  if (a.index) unsafe('it has a Git index (staged entries, or a completed read-tree whose files are gone)');
  if (a.privateIndex || a.privateLock) unsafe('this operation\'s private index exists although nothing is checked out');
  if (a.lock && !a.lock.own) fail('index-locked', `${files.lock} exists and was not created by this operation: another Git command is writing ${target}'s index, or one was interrupted. Nothing was changed; it is never removed or adopted here. Once no Git process works in ${target}, inspect it, then resume with --resume ${op.operation}.`);
  if (a.lock) {
    // This operation's own lock from an interrupted earlier attempt whose claim was finished by
    // checked recovery (owner and every bound child proven gone): nothing was checked out and no
    // index was published, so the lock guards nothing; remove exactly it and start over.
    releaseIndexLock(files.lock, a.lock.bytes);
    a = adminState(ctx, op, patterns);
    if (a.why || a.lock) unsafe(a.why ?? 'index.lock reappeared');
  }
  // Exclusive Git writer lock, then the same proof again while holding it.
  hook('index-locking', { op, label: 'index-locking', region: target });
  const lockBytes = takeIndexLock(ctx, op, files.lock);
  // Nothing of this operation's checkout exists (an author's canonical index is not ours: this
  // transaction only ever writes the private one before publication).
  const stillNothing = () => pointerOnly(inventory(target))
    && !lstatSync(files.private, { throwIfNoEntry: false }) && !lstatSync(`${files.private}.lock`, { throwIfNoEntry: false });
  const abandon = (error) => {
    // Release exactly our lock (after the child, if any, exited); the author's state stays as is.
    if (stillNothing()) { try { releaseIndexLock(files.lock, lockBytes); } catch { /* reported by the resume */ } }
    throw error;
  };
  try {
    hook('index-locked', { op, label: 'index-locked', region: target });
    verifyOwnedWorktree(ctx, op);
    if (text(git(['rev-parse', 'HEAD'], { cwd: target })) !== base) unsafe('registered branch advanced');
    if (!pointerOnly(inventory(target))) unsafe('files appeared');
    const held = adminState(ctx, op, patterns);
    if (held.why) unsafe(held.why);
    if (held.index) unsafe('a Git index appeared before the exclusive lock was taken (an author staged an entry); it is kept as is');
    if (!held.lock?.own || !held.lock.bytes.equals(lockBytes) || held.privateIndex || held.privateLock) unsafe('the exclusive lock is not this operation\'s');
    if (held.step < 1) git(['config', '--worktree', 'core.sparseCheckout', 'true'], { cwd: target, claim: ctx.claim });
    if (held.step < 2) git(['config', '--worktree', 'core.sparseCheckoutCone', 'false'], { cwd: target, claim: ctx.claim });
    if (held.step < 3) writeTextAtomic(path.join(op.gitdir, 'info', 'sparse-checkout'), patterns);
    const settled = adminState(ctx, op, patterns);
    if (settled.why || settled.step !== 3 || settled.index || !settled.lock?.own) unsafe(settled.why ?? 'sparse settings did not settle');
    if (!pointerOnly(inventory(target))) fail('eager-checkout', 'sparse setup materialized files');
  } catch (error) { abandon(error); }
  op.initialPatterns = patterns;
  const result = git(['read-tree', '-mu', 'HEAD'], { cwd: target, claim: ctx.claim, env: { GIT_INDEX_FILE: files.private }, allowFail: true });
  if (result.status !== 0) {
    const error = new LightError('git-failed', `git read-tree failed (${result.status}): ${result.stderr.toString().trim()}`);
    if (stillNothing()) abandon(error);
    fail('materialize-failed', `${error.message}. Its partial result and this operation's ${files.lock} are kept for inspection; nothing else was changed.`);
  }
  const ready = inventory(target);
  if (!sameInventory(ready, expectedInventory(paths))) {
    const extra = [...ready.keys()].filter((k) => !expectedInventory(paths).has(k));
    fail('selection-mismatch', `materialized set differs from selection; unexpected: ${extra.slice(0, 10).join(', ')}`);
  }
  const why = completedReadTree(ctx, op, ready, files.private);
  if (why) fail('selection-mismatch', `checkout is not the pinned selection (${why}); the private index and lock are kept for inspection`);
  publishIndex(ctx, op, files, { bytes: lockBytes });
  journal(ctx, op, 'materialized');
}

const indexFiles = (op) => ({
  index: path.join(op.gitdir, 'index'),
  lock: path.join(op.gitdir, 'index.lock'),
  private: path.join(op.gitdir, `light-index-${op.operation}`),
});
const sameFile = (a, b) => { const x = statSync(a, { bigint: true }); const y = statSync(b, { bigint: true }); return x.dev === y.dev && x.ino === y.ino; };
const lockText = (operation, token) => `img2threejs-light index lock\noperation ${operation}\nclaim ${token}\n`;

/**
 * Claim `index.lock` exactly as Git does (create-if-absent), but with this operation's identity
 * already inside: a sealed temp beside the claim log is link(2)ed into place, so the lock never
 * exists without its owner. EEXIST (any Git writer, or a leftover) refuses with nothing changed.
 */
function takeIndexLock(ctx, op, lock) {
  const bytes = Buffer.from(lockText(op.operation, ctx.claim.token));
  const temp = path.join(claimLogDir(ctx.claim.claimRoot, ctx.claim.claimName), `.tmp-${randomUUID()}`);
  const fd = openSync(temp, 'wx', 0o600);
  try { writeFileSync(fd, bytes); fsyncSync(fd); } finally { closeSync(fd); }
  try { linkSync(temp, lock); } catch (error) {
    unlinkSync(temp);
    if (error.code === 'EEXIST') fail('index-locked', `${lock} exists: another Git command is writing ${op.target}'s index (or one was interrupted). Nothing was changed; it is never removed or adopted here. Resume with --resume ${op.operation} once it is gone.`);
    throw error;
  }
  unlinkSync(temp);
  fsyncDir(path.dirname(lock));
  return bytes;
}

/** Remove exactly our own lock: a regular single-link file holding exactly our bytes. */
function releaseIndexLock(lock, bytes) {
  const info = lstatSync(lock, { throwIfNoEntry: false });
  if (!info?.isFile() || info.nlink !== 1 || !readFileSync(lock).equals(bytes)) fail('index-lock-foreign', `${lock} is no longer this operation's lock; it is left untouched`);
  unlinkSync(lock);
  fsyncDir(path.dirname(lock));
}

/**
 * Publish the verified private index as the canonical one without replacing anything: link(2)
 * fails with EEXIST if an index exists. Then drop the private name and release our own lock.
 * Every intermediate state is recognized by the registered resume (adminState + completedReadTree).
 */
function publishIndex(ctx, op, files, lock) {
  if (!lstatSync(files.index, { throwIfNoEntry: false })) {
    try { linkSync(files.private, files.index); } catch (error) {
      if (error.code === 'EEXIST') fail('resume-unsafe', `${files.index} appeared while ${files.lock} was held by this operation; nothing was replaced. Inspect it.`);
      throw error;
    }
    fsyncDir(op.gitdir);
  }
  hook('index-linked', { op, label: 'index-linked', region: op.target });
  if (lstatSync(files.private, { throwIfNoEntry: false })) {
    if (!sameFile(files.index, files.private)) fail('resume-unsafe', `${files.index} is not the published private index; nothing was replaced`);
    unlinkSync(files.private);
  }
  releaseIndexLock(files.lock, lock.bytes);
  hook('index-published', { op, label: 'index-published', region: op.target });
}

/** Atomic, fsynced text replace inside a tool-owned directory (created if absent). */
function writeTextAtomic(file, content) {
  mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.${randomUUID()}.tmp`;
  const fd = openSync(temp, 'wx', 0o600);
  try { writeFileSync(fd, content); fsyncSync(fd); } finally { closeSync(fd); }
  renameSync(temp, file);
  fsyncDir(path.dirname(file));
}

// Exact config.worktree bytes per step: absent or empty after `worktree add` (with
// extensions.worktreeConfig Git copies the store's config.worktree minus core.bare, i.e. nothing), then
// what `git config --worktree` writes for this operation's two ordered settings.
const configSteps = ['', '[core]\n\tsparseCheckout = true\n', '[core]\n\tsparseCheckout = true\n\tsparseCheckoutCone = false\n'];

/**
 * Read-only shape proof of a registered tree's per-tree admin directory. Allowed entries are only
 * what this operation's steps write: HEAD (our branch), commondir, gitdir (back-pointer), logs/HEAD,
 * config.worktree with exactly the bytes of step 1 or 2, info/ holding at most sparse-checkout with
 * exactly the literal patterns (step 3), the index, an index.lock (classified own or foreign by its
 * identity bytes) and this operation's private index (+ Git's lock of it). Everything else, every
 * non-regular leaf (link, dir, fifo) and Git's `locked` marker is unexplained and refused. The
 * private store's common info/attributes (never written by this tool) must be absent.
 * Returns { why } or { step, index, lock: { own, bytes } | null, privateIndex, privateLock }.
 */
function adminState(ctx, op, patterns) {
  const admin = op.gitdir;
  const files = indexFiles(op);
  const leaf = (name) => lstatSync(path.join(admin, name), { throwIfNoEntry: false });
  const regular = (name) => { const info = leaf(name); return info ? info.isFile() && info.nlink >= 1 : null; };
  const bytesOf = (name) => readFileSync(path.join(admin, name), 'utf8');
  const allowed = new Set(['HEAD', 'commondir', 'gitdir', 'logs', 'config.worktree', 'info', 'index', 'index.lock',
    path.basename(files.private), `${path.basename(files.private)}.lock`]);
  const names = readdirSync(admin);
  const stray = names.filter((name) => !allowed.has(name));
  if (stray.length) return { why: `per-tree admin has unexplained ${stray.slice(0, 3).join(', ')}` };
  for (const name of names.filter((n) => !['logs', 'info'].includes(n))) {
    if (!regular(name)) return { why: `per-tree admin entry ${name} is not a regular file` };
  }
  if (!names.includes('HEAD') || bytesOf('HEAD') !== `ref: refs/heads/${op.branch}\n`) return { why: 'per-tree HEAD is not this operation\'s branch' };
  if (!names.includes('commondir') || bytesOf('commondir') !== '../..\n') return { why: 'per-tree commondir is not the private store' };
  if (!names.includes('gitdir') || bytesOf('gitdir') !== `${path.join(op.target, '.git')}\n`) return { why: 'per-tree gitdir does not point back here' };
  const logs = leaf('logs');
  if (logs && (!logs.isDirectory() || readdirSync(path.join(admin, 'logs')).some((n) => n !== 'HEAD') || (readdirSync(path.join(admin, 'logs')).length && !regular('logs/HEAD')))) {
    return { why: 'per-tree logs are not only logs/HEAD' };
  }
  let step = 0;
  if (names.includes('config.worktree')) {
    step = configSteps.indexOf(bytesOf('config.worktree'));
    if (step < 0) return { why: 'per-tree config is not exactly this operation\'s sparse settings' };
  }
  const info = leaf('info');
  if (info) {
    if (!info.isDirectory()) return { why: 'per-tree info is not a directory' };
    const inner = readdirSync(path.join(admin, 'info'));
    if (inner.some((n) => n !== 'sparse-checkout')) return { why: `per-tree admin has unexplained info/${inner.find((n) => n !== 'sparse-checkout')}` };
    if (step < 2) return { why: 'sparse patterns exist before this operation\'s sparse settings' };
    if (inner.length) {
      if (!regular('info/sparse-checkout')) return { why: 'per-tree info/sparse-checkout is not a regular file' };
      if (patterns === null || bytesOf('info/sparse-checkout') !== patterns) return { why: 'sparse patterns are not this operation\'s' };
      step = 3;
    }
  }
  const common = lstatSync(path.join(ctx.store, 'info', 'attributes'), { throwIfNoEntry: false });
  if (common) return { why: `the private store has an info/attributes file (${path.join(ctx.store, 'info', 'attributes')}) this tool never writes` };
  let lock = null;
  if (names.includes('index.lock')) {
    const bytes = readFileSync(files.lock);
    const m = /^img2threejs-light index lock\noperation ([0-9a-f-]{36})\nclaim ([0-9a-f-]{36})\n$/.exec(bytes.toString('latin1'));
    // Ours only when it names this operation and a claim this operation really published.
    const own = Boolean(m && m[1] === op.operation && leaf('index.lock').nlink === 1
      && readClaims(ctx.claim.claimRoot, ctx.claim.claimName).records.some((r) => r.kind === 'claim' && r.token === m[2] && r.operation === op.operation));
    lock = { own, bytes };
  }
  return { step, index: names.includes('index'), lock, privateIndex: names.includes(path.basename(files.private)), privateLock: names.includes(`${path.basename(files.private)}.lock`) };
}

/**
 * Exact semantic entry flags from the on-disk index (Documentation/gitformat-index: version 2/3,
 * trailing SHA-1 checksum). Per entry: assume-valid, stage, and the extended skip-worktree and
 * intent-to-add bits, which `ls-files -v` does not distinguish from an ordinary `H` entry. Stat
 * data is ignored (independently written equivalent indexes differ there). Only the TREE cache and
 * EOIE/IEOT offset tables are accepted extensions; split/sparse/untracked/fsmonitor/resolve-undo
 * and unknown ones fail closed. Returns { entries: Map(name -> flags) } or { why }.
 */
function indexFlags(file) {
  let buf;
  try { buf = readFileSync(file); } catch (error) { return { why: `index unreadable (${error.code})` }; }
  if (buf.length < 32 || buf.toString('latin1', 0, 4) !== 'DIRC') return { why: 'index has no DIRC header' };
  const version = buf.readUInt32BE(4);
  if (version !== 2 && version !== 3) return { why: `index version ${version} is not supported` };
  const end = buf.length - 20;
  if (!createHash('sha1').update(buf.subarray(0, end)).digest().equals(buf.subarray(end))) return { why: 'index checksum mismatch' };
  const entries = new Map();
  let off = 12;
  for (let i = 0, count = buf.readUInt32BE(8); i < count; i++) {
    if (off + 62 > end) return { why: 'index entry truncated' };
    const flags = buf.readUInt16BE(off + 60);
    let p = off + 62;
    let ext = 0;
    if (flags & 0x4000) {
      if (version < 3) return { why: 'extended flags in a version 2 index' };
      ext = buf.readUInt16BE(p);
      p += 2;
    }
    const nul = buf.indexOf(0, p);
    if (nul < 0 || nul >= end) return { why: 'index entry name unterminated' };
    const name = buf.toString('utf8', p, nul);
    if (entries.has(name)) return { why: `index lists ${name} twice` };
    entries.set(name, { assumeValid: Boolean(flags & 0x8000), stage: (flags >> 12) & 3, skipWorktree: Boolean(ext & 0x4000), intentToAdd: Boolean(ext & 0x2000), otherExt: ext & ~0x6000 });
    off += ((p - off) + (nul - p) + 8) & ~7;
  }
  while (off < end) {
    if (off + 8 > end) return { why: 'index extension truncated' };
    const sig = buf.toString('latin1', off, off + 4);
    if (!['TREE', 'EOIE', 'IEOT'].includes(sig)) return { why: `index extension ${JSON.stringify(sig)} is not supported` };
    off += 8 + buf.readUInt32BE(off + 4);
  }
  if (off !== end) return { why: 'index extensions overrun' };
  return { entries };
}

/**
 * The bytes `read-tree -u` writes for a pinned blob, for the conversions this tool supports, or an
 * { unsupported } reason. Attributes come from the verified index (= the pinned base) only: system,
 * global config and the user's attributes file are disabled for every Git child, and the private
 * store has no info/attributes (adminState). Supported: no conversion (binary, `-text`, `eol=lf`,
 * or text with the LF default) and an explicit `text eol=crlf` (or `eol=crlf`), which converts each
 * LF not already preceded by CR to CRLF. Everything that depends on content detection or external
 * programs fails closed: text=auto, the legacy crlf attribute, ident, any filter,
 * working-tree-encoding, and autocrlf/core.eol=crlf defaults. Nothing here runs a filter.
 */
const checkoutAttrs = ['text', 'eol', 'crlf', 'ident', 'filter', 'working-tree-encoding'];
function checkoutConversions(target, paths, indexFile) {
  const fields = git(['check-attr', '--cached', '-z', '--stdin', ...checkoutAttrs], { cwd: target, input: paths.join('\0') + '\0', env: { GIT_INDEX_FILE: indexFile } })
    .toString().split('\0');
  const attrs = new Map(paths.map((name) => [name, {}]));
  for (let i = 0; i + 2 < fields.length; i += 3) attrs.get(fields[i])[fields[i + 1]] = fields[i + 2];
  const cfg = (key) => { const r = git(['config', '--get', key], { cwd: target, allowFail: true }); return r.status === 0 ? text(r.stdout).toLowerCase() : null; };
  const autocrlf = cfg('core.autocrlf');
  const autoTrue = autocrlf !== null && !['false', 'no', 'off', '0', 'input'].includes(autocrlf);
  const eolCrlf = cfg('core.eol') === 'crlf';
  const out = new Map();
  for (const [name, a] of attrs) {
    if (checkoutAttrs.some((key) => a[key] === undefined)) { out.set(name, { unsupported: 'attributes unreadable' }); continue; }
    const bad = a.crlf !== 'unspecified' ? `crlf=${a.crlf}` : !['unspecified', 'unset'].includes(a.ident) ? 'ident'
      : !['unspecified', 'unset'].includes(a.filter) ? `filter=${a.filter}` : a['working-tree-encoding'] !== 'unspecified' ? 'working-tree-encoding'
        : !['unspecified', 'set', 'unset'].includes(a.text) ? `text=${a.text}` : !['unspecified', 'lf', 'crlf'].includes(a.eol) ? `eol=${a.eol}` : null;
    if (bad) { out.set(name, { unsupported: bad }); continue; }
    if (a.text === 'unset') out.set(name, { crlf: false });
    else if (a.eol === 'crlf') out.set(name, { crlf: true });
    else if (a.eol === 'lf') out.set(name, { crlf: false });
    else if (a.text === 'set') out.set(name, autoTrue || eolCrlf ? { unsupported: 'text with a CRLF default' } : { crlf: false });
    else out.set(name, autoTrue ? { unsupported: 'core.autocrlf' } : { crlf: false });
  }
  return out;
}

/** Git's text eol=crlf checkout: every LF not already preceded by CR becomes CRLF. */
function toCrlf(blob) {
  const out = [];
  let last = -1;
  for (const byte of blob) { if (byte === 0x0a && last !== 0x0d) out.push(0x0d); out.push(byte); last = byte; }
  return Buffer.from(out);
}

/**
 * Read-only proof that a registered tree with the given index file (canonical or this operation's
 * private one) is exactly what this operation's read-tree produces: admin shape at step 3 (exact
 * sparse settings and literal patterns), index = the whole pinned base (stage 0, OID and mode) with
 * the plain `H` tag and no semantic flag on every selected path and exactly skip-worktree on every
 * other (checked both through `ls-files -v` and the on-disk entry flags, so intent-to-add and
 * assume-unchanged are refused), filesystem inventory = the selection, and every file's bytes and
 * executable bit equal its supported checkout representation. Unsupported conversions fail
 * closed. Never runs `git status` (it may refresh and rewrite the index) or a filter. Returns a
 * reason string when anything differs, or null.
 */
function completedReadTree(ctx, op, now, indexFile) {
  const { target, paths, base } = op;
  if (!sameInventory(now, expectedInventory(paths))) {
    const want = expectedInventory(paths);
    const diff = [...new Set([...now.keys(), ...want.keys()])].filter((k) => now.get(k) !== want.get(k));
    return `inventory differs at ${diff.slice(0, 5).join(', ')}`;
  }
  const s = adminState(ctx, op, sparsePatterns(paths, op.extraFiles ?? []));
  if (s.why) return s.why;
  if (s.step !== 3) return 'per-tree sparse configuration is not the recorded one';
  if (!lstatSync(indexFile, { throwIfNoEntry: false })?.isFile()) return 'it has no Git index';
  const flags = indexFlags(indexFile);
  if (flags.why) return flags.why;
  const pinned = new Map(git(['--git-dir', ctx.store, 'ls-tree', '-r', '-z', '--full-tree', base]).toString().split('\0').filter(Boolean)
    .map((line) => { const tab = line.indexOf('\t'); const [mode, , oid] = line.slice(0, tab).split(' '); return [line.slice(tab + 1), `${mode} ${oid}`]; }));
  const listed = git(['ls-files', '-s', '-v', '-z'], { cwd: target, allowFail: true, env: { GIT_INDEX_FILE: indexFile } });
  if (listed.status !== 0) return 'the Git index is unreadable';
  const selected = new Set(paths);
  const seen = new Set();
  for (const record of listed.stdout.toString().split('\0').filter(Boolean)) {
    const tab = record.indexOf('\t');
    const [tag, mode, oid, stage] = record.slice(0, tab).split(' ');
    const name = record.slice(tab + 1);
    if (seen.has(name) || stage !== '0' || pinned.get(name) !== `${mode} ${oid}`) return `index entry ${name} is not the pinned base`;
    if (tag !== (selected.has(name) ? 'H' : 'S')) return `index entry ${name} has flags ${tag}, not ${selected.has(name) ? 'H' : 'S'}`;
    const f = flags.entries.get(name);
    if (!f || f.stage !== 0 || f.assumeValid || f.intentToAdd || f.otherExt || f.skipWorktree !== !selected.has(name)) {
      return `index entry ${name} carries ${f ? [f.intentToAdd && 'intent-to-add', f.assumeValid && 'assume-unchanged', f.otherExt && 'unknown extended flags', f.skipWorktree === selected.has(name) && 'a wrong skip-worktree bit'].filter(Boolean).join(', ') || 'a non-zero stage' : 'no on-disk entry'}`;
    }
    if (op.expected && selected.has(name) && op.expected[name] !== oid) return `${name} is not the recorded OID`;
    seen.add(name);
  }
  if (seen.size !== pinned.size || flags.entries.size !== pinned.size) return 'index does not list exactly the whole base tree';
  const conversions = checkoutConversions(target, paths, indexFile);
  const unsupported = paths.find((name) => conversions.get(name).unsupported);
  if (unsupported) return `unsupported checkout conversion for ${unsupported} (${conversions.get(unsupported).unsupported})`;
  const plain = paths.filter((name) => !conversions.get(name).crlf);
  const hashed = plain.length ? text(git(['hash-object', '--no-filters', '--stdin-paths'], { cwd: target, input: plain.join('\n') + '\n' })).split('\n') : [];
  const plainHash = new Map(plain.map((name, i) => [name, hashed[i]]));
  for (const name of paths) {
    const [wantMode, wantOid] = pinned.get(name).split(' ');
    const full = path.join(target, name);
    const mode = (lstatSync(full).mode & 0o111) ? '100755' : '100644';
    if (mode !== wantMode) return `${name} has mode ${mode}, not ${wantMode}`;
    const same = conversions.get(name).crlf
      ? readFileSync(full).equals(toCrlf(git(['--git-dir', ctx.store, 'cat-file', 'blob', wantOid])))
      : plainHash.get(name) === wantOid;
    if (!same) return `${name} differs from its pinned checkout content`;
  }
  return null;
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
  if (typeof ctx.claim?.child !== 'function') fail('unbound-child', 'internal: mutating Git children must be bound to the operation claim');
  if (!inside(to, path.join(ctx.root, 'retired')) || path.dirname(to) !== path.join(ctx.root, 'retired')) fail('invalid-path', `retained destination ${to} is not a private retired path`);
  if (lstatSync(to, { throwIfNoEntry: false })) fail('retire-ambiguous', `retained destination ${to} already exists; nothing was moved`);
  git(['--git-dir', ctx.store, 'worktree', 'move', from, to], { claim: ctx.claim, region: `${from} -> ${to}` });
  fsyncDir(path.dirname(to));
}

export function verifyRetained(ctx, op, at) {
  verifyOwnedWorktree(ctx, { ...op, target: at });
  if (!registrations(null, ctx.store).some((item) => (existsSync(item) ? realpathSync(item) : item) === at)) fail('retire-unverified', `${at} is not registered in ${ctx.store}`);
}

export { execFileSync };
