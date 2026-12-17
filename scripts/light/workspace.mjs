#!/usr/bin/env node
// Light showcase workspace: one selected demo in a sparse private worktree.
//
//   npm run light -- new <slug> "<Title>" [object|character]   scaffold a new demo
//   npm run light -- open <id>                                 edit one existing demo
//   npm run light -- list | remove <slug> | restore <slug>
// Inside a light workspace:
//   npm run light:sync | light:dev | light:build | light:preview | light:export [-- --out <dir>]
//
// Options: --base <ref> --branch <name> --no-install --resume <operationId> --port <n>
//          --deps <dir> (use an existing node_modules parent instead of the private install)
// Workspaces always live under one private root derived from the clone:
// <account home>/.img2threejs-light-<inode of the clone's .git>; there is no custom root or path.
// Built-in modules only until dependencies are installed. Never writes to the donor clone.
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LightError, fail, here, readJson, sha256, sparsePaths, toolRoot,
} from './selection.mjs';
import {
  acquire, assertPrivateLayout, assertRetirable, assertSupportedDonor, branchTip, canonicalPath, createWorktree,
  claimIntent, dirtyEntries, pendingIntents, recoverLease, donorIdentity, donorOwnedPaths, ensureStore, git, hook, inside, journal, leaseOwner, leases, moveRetained,
  legacyRoot, openRoot, readJsonFile, readOp, registrations, resolveBase, resolveRoot, verifyDonorBase, retainedTreePath, treeIO, validateBranch, validateSlug,
  validateTarget, verifyOwnedWorktree, verifyRetained, writeJsonAtomic, gitEnv,
} from './git-store.mjs';

const valueFlags = new Set(['--base', '--branch', '--resume', '--deps', '--port', '--out', '--token', '--child-absent']);
const placement = 'workspaces always live under the private root derived from this clone (npm run light -- list prints it); nothing was changed';
export function parseArgs(argv) {
  const args = { _: [], install: true };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--root' || arg === '--path' || arg.startsWith('--root=') || arg.startsWith('--path=')) fail('usage', `${arg.split('=')[0]} is not supported: ${placement}`);
    if (arg === '--no-install') args.install = false;
    else if (arg === '--json') args.json = true;
    else if (valueFlags.has(arg)) {
      if (i + 1 >= argv.length) fail('usage', `${arg} needs a value`);
      if (args[arg.slice(2)] !== undefined) fail('usage', `${arg} given twice`);
      args[arg.slice(2)] = argv[++i];
    } else if (arg.startsWith('--')) fail('usage', `unknown option ${arg}`);
    else args._.push(arg);
  }
  return args;
}

const log = (...parts) => console.log(...parts);

// ---------------------------------------------------------------- dependencies

/** Lockfile-keyed private dependency root shared by light workspaces of one clone. */
export function installDeps(ctx, op) {
  // Manifest and lock come from the immutable pinned base, never from the live worktree.
  const pkg = JSON.parse(git(['--git-dir', ctx.store, 'show', `${op.base}:package.json`]).toString());
  const lock = JSON.parse(git(['--git-dir', ctx.store, 'show', `${op.base}:package-lock.json`]).toString());
  const slim = { name: 'img2threejs-light-deps', private: true, type: 'module', dependencies: pkg.dependencies, devDependencies: pkg.devDependencies };
  const workspaces = new Set(pkg.workspaces ?? []);
  const packages = {};
  for (const [key, value] of Object.entries(lock.packages)) {
    if (key === '') packages[key] = { name: slim.name, dependencies: pkg.dependencies, devDependencies: pkg.devDependencies };
    else if ([...workspaces].some((ws) => key === ws || key.startsWith(`${ws}/`)) || value.link) continue;
    else packages[key] = value;
  }
  const slimLock = { ...lock, name: slim.name, packages };
  const key = sha256(JSON.stringify([slim, slimLock])).slice(0, 16);
  const depsDir = path.join(ctx.root, 'deps', key);
  const ready = () => {
    if (!existsSync(path.join(depsDir, 'ready.json'))) return false;
    // Reuse only the exact keyed store with the same lock: never a foreign or edited package tree.
    if (readJsonFile(path.join(depsDir, 'ready.json')).key !== key || sha256(readFileSync(path.join(depsDir, 'package-lock.json'))) !== sha256(JSON.stringify(slimLock, null, 2) + '\n')) {
      fail('deps-foreign', `${depsDir} does not match its key; it is retained for inspection, not reused`);
    }
    return true;
  };
  if (ready()) return depsDir;
  // Holders only write an unpublished .pending-* directory: a proven-gone holder is recoverable by
  // anyone, and its pending directory is left in place for inspection, never adopted.
  const release = acquire(ctx.root, `deps-${key}`, 'npm ci', { waitMs: 600_000 });
  try {
    if (ready()) return depsDir;
    const temp = path.join(ctx.root, 'deps', `.pending-${key}-${randomUUID()}`);
    mkdirSync(temp);
    writeFileSync(path.join(temp, 'package.json'), JSON.stringify(slim, null, 2) + '\n');
    writeFileSync(path.join(temp, 'package-lock.json'), JSON.stringify(slimLock, null, 2) + '\n');
    log(`light: installing dependencies into ${depsDir} (npm ci --ignore-scripts)`);
    // Private npm environment: no inherited npm config, user/global rc files or shared cache.
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^npm_/i.test(name)));
    // npm refuses one file as both user and global config, so each gets its own empty file.
    const rc = (name) => {
      const file = path.join(ctx.root, 'deps', name);
      const info = lstatSync(file, { throwIfNoEntry: false });
      if (!info) writeFileSync(file, '', { flag: 'wx', mode: 0o600 });
      else if (!info.isFile() || info.size !== 0) fail('deps-foreign', `${file} must be an empty regular file (private npm config); it is retained for inspection`);
      return file;
    };
    Object.assign(env, { npm_config_cache: path.join(ctx.root, 'deps', '.npm-cache'), npm_config_userconfig: rc('.npmrc-user-empty'), npm_config_globalconfig: rc('.npmrc-global-empty') });
    const result = release.child('npm ci', `${temp} (cache ${env.npm_config_cache})`, 'npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund', '--workspaces=false'], { cwd: temp, stdio: 'inherit', env });
    if (result.status !== 0) fail('install-failed', `npm ci failed in ${temp}; it is retained for inspection`);
    writeFileSync(path.join(temp, 'ready.json'), JSON.stringify({ key, at: new Date().toISOString() }) + '\n');
    renameSync(temp, depsDir);
    return depsDir;
  } finally { release(); }
}

// ---------------------------------------------------------------- context discovery

/** The superseded sibling root is reported, never used, migrated or required to be absent. */
function warnLegacy(donor) {
  const old = legacyRoot(donor);
  if (lstatSync(old, { throwIfNoEntry: false })) console.error(`light: note: ${old} was made by an older light tool; this version never reads or changes it. Use that version for it.`);
}

/** Inside a light worktree: find its private store, root and operation record. */
function workspaceContext(args, { phases = ['ready'] } = {}) {
  const top = git(['rev-parse', '--path-format=absolute', '--show-toplevel', '--git-common-dir']).toString().trim().split('\n');
  const [target, common] = top;
  const root = path.dirname(common);
  if (path.basename(common) !== 'store.git' || !existsSync(path.join(root, 'namespace.json'))) {
    fail('not-light-workspace', `${target} is not a light workspace. Create one with: npm run light -- open <id>`);
  }
  assertPrivateLayout(root);
  const identity = readJsonFile(path.join(root, 'namespace.json'));
  // In-tree commands validate the marker of the root they are in; they never re-derive the home.
  if (identity.schemaVersion !== 2 || identity.root !== root) fail('legacy-root', `${root} was not made by this light tool version (schema ${identity.schemaVersion}); it is left untouched. Use the version that made it.`);
  const ctx = { root, store: common, identity };
  const ops = readdirSync(path.join(root, 'ops'), { withFileTypes: true }).filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
    .map((entry) => readJsonFile(path.join(root, 'ops', entry.name)));
  const op = ops.find((item) => item.target === target && phases.includes(item.phase));
  if (!op) fail('not-light-workspace', `no ready light operation for ${target}`);
  verifyOwnedWorktree(ctx, op);
  const depsDir = args.deps ? path.resolve(args.deps) : op.depsDir;
  return { ctx, op, depsDir };
}

/** Packages the selected build actually loads: tooling plus the framework's bare imports. */
const selectedClosure = () => ['vite', 'typescript', '@types/three', 'esbuild', 'rollup',
  ...new Set(readJson('framework.json').packageImports.map((spec) => (spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0])))];

/**
 * A dependency store is used only if its node_modules is a real directory (no alias) and every
 * package of the selected closure has exactly the version the pinned base's lockfile records.
 */
function requireDeps(depsDir, ctx, op) {
  // ctx.store may be the donor's common dir during the read-only preflight (no store exists yet).
  if (!depsDir || !existsSync(path.join(depsDir, 'node_modules'))) fail('prerequisite-deps', 'dependencies are not installed: run `npm run light -- install` in this workspace');
  const nm = path.join(depsDir, 'node_modules');
  const real = realpathSync(nm);
  if (real !== path.join(realpathSync(depsDir), 'node_modules')) fail('deps-foreign', `${nm} is an alias of ${real}; refusing to use it`);
  const lockBytes = git(['--git-dir', ctx.store, 'show', `${op.base}:package-lock.json`]);
  const lock = JSON.parse(lockBytes.toString());
  const closure = {};
  for (const name of selectedClosure()) {
    const want = lock.packages?.[`node_modules/${name}`]?.version;
    if (!want) fail('deps-mismatch', `${name} is not in the pinned lockfile at ${op.base.slice(0, 12)}`);
    let have = null;
    try { have = JSON.parse(readFileSync(path.join(nm, name, 'package.json'), 'utf8')).version; } catch { /* missing */ }
    if (have !== want) fail('deps-mismatch', `${path.join(nm, name)} is ${have ?? 'missing'}, the pinned lockfile requires ${want}; run npm run light -- install (or point --deps at a matching install)`);
    closure[name] = have;
  }
  // Bound into every generation token: a different store or lock is a different generation.
  return { dir: depsDir, identity: { nm: real, closure, lock: sha256(lockBytes) } };
}

/** The pinned base's compiler configuration (never the live worktree file). */
export function pinnedTsconfig(ctx, op) {
  const bytes = git(['--git-dir', ctx.store, 'show', `${op.base}:tsconfig.json`]);
  return { config: JSON.parse(bytes.toString()), sha256: sha256(bytes) };
}

// ---------------------------------------------------------------- new / open

function toolFilesMatchBase(io) {
  const framework = readJson('framework.json');
  for (const name of framework.tooling.filter((item) => item.startsWith('scripts/light/'))) {
    const pinned = io.read(name);
    if (!pinned) fail('base-unsupported', `base has no ${name}; use a base that contains the light workspace tooling`);
    const running = readFileSync(path.join(toolRoot, name));
    if (!pinned.equals(running)) fail('bootstrap-mismatch', `running ${name} differs from the pinned base. Run the base's own bootstrap (see CONTRIBUTING.md, "Light workspace from an older checkout")`);
  }
}

const pascalCase = (slug) => slug.split('-').map((part) => part[0].toUpperCase() + part.slice(1)).join('');

/**
 * Read-only selection plan against the pinned tree, read straight from the donor's immutable
 * objects (no store, root or donor writes). Without TypeScript, `open` uses the pinned finite
 * pre-install selection and verifies every byte against its recorded digest.
 */
function planSelection(kind, slug, donor, base, args) {
  const io = treeIO(donor.commonDir, base);
  toolFilesMatchBase(io);
  const framework = readJson('framework.json');
  const table = readJson('eligibility.json');
  const registry = io.read('src/demos/registry.ts');
  if (!registry) fail('catalog-missing', `src/demos/registry.ts is not present at ${base}`);
  let descriptor; let extraFiles = []; let descriptorSource;
  if (kind === 'open') {
    // One pinned descriptor for cold and warm checkouts alike: no parser borrowed from the donor,
    // the tool checkout or an ambient node_modules decides what is selected.
    const pinned = table.entries[slug];
    {
      if (!pinned) fail('unknown-id', `no catalog entry or family descriptor named ${slug}`);
      if (pinned.status !== 'eligible') fail(pinned.reasonCode, `${slug} cannot be opened in a light workspace yet (${pinned.kind}: ${pinned.reasonCode}). ${pinned.diagnostic}`);
      if (!pinned.preinstall) fail('descriptor-unpinned', `${slug} has no pinned selection in eligibility.json; it cannot be opened yet`);
      if (!new RegExp(`\\bid:\\s*'${slug}'`).test(registry.toString('utf8'))) fail('catalog-mismatch', `${slug} is pinned but absent from the catalog at ${base.slice(0, 12)}`);
      for (const name of [...pinned.preinstall.runtimeFiles, ...pinned.preinstall.runtimeAssets]) {
        const bytes = io.read(name);
        if (!bytes || sha256(bytes) !== pinned.preinstall.sha256[name]) {
          fail('descriptor-stale', `${name} at ${base.slice(0, 12)} does not match the pinned pre-install selection; install dependencies (npm ci) so the catalog can be parsed, then retry without --no-install`);
        }
      }
      descriptor = { status: 'eligible', runtimeFiles: [...framework.host['three:ordinary'], ...pinned.preinstall.runtimeFiles].sort(), runtimeAssets: pinned.preinstall.runtimeAssets };
      descriptorSource = 'pinned-preinstall';
    }
    if (descriptor.status !== 'eligible') fail(descriptor.reasonCode, `${slug} cannot be opened in a light workspace yet (${descriptor.kind}: ${descriptor.reasonCode}). ${descriptor.diagnostic}`);
  } else {
    const taken = table.entries[slug]
      || [...registry.toString('utf8').matchAll(/id:\s*'([^']+)'/g)].some((m) => m[1] === slug)
      || git(['--git-dir', donor.commonDir, 'ls-tree', '-r', '-z', '--name-only', base, '--', `src/demos/${slug}`, 'public/references']).toString()
        .split('\0').some((name) => name === `src/demos/${slug}` || name.startsWith(`src/demos/${slug}/`) || name.startsWith(`public/references/${slug}.`));
    if (taken) fail('slug-taken', `${slug} already names a showcase, family or path at ${base.slice(0, 12)}`);
    descriptor = { runtimeFiles: framework.host['three:ordinary'], runtimeAssets: [] };
    descriptorSource = 'scaffold';
    // Exactly the file the pinned scaffold creates: no directory pattern.
    extraFiles = [`src/demos/${slug}/create${pascalCase(slug)}Model.ts`];
  }
  const paths = sparsePaths(descriptor);
  for (const name of paths) if (!io.isFile(name)) fail('base-unsupported', `selected path ${name} is not a regular file at ${base}`);
  return { paths, extraFiles, descriptorSource, expected: Object.fromEntries(paths.map((name) => [name, io.oid(name)])) };
}

const terminal = new Set(['removed', 'retired']);

/**
 * Exact branch, one that differs only by case (refs on case-insensitive volumes alias), or a ref
 * hierarchy conflict (`a/b` cannot coexist with `a` or `a/b/c`). Read-only; repeated under the
 * reservations before any ref is written.
 */
function assertBranchFree(ctx, branch) {
  if (!existsSync(ctx.store)) return;
  const want = `refs/heads/${branch}`.toLowerCase();
  const refs = git(['--git-dir', ctx.store, 'for-each-ref', '--format=%(refname)', 'refs/heads/']).toString().split('\n').filter(Boolean);
  const clash = refs.find((ref) => { const have = ref.toLowerCase(); return have === want || have.startsWith(`${want}/`) || want.startsWith(`${have}/`); });
  if (clash) fail('branch-exists', `branch ${clash.slice('refs/heads/'.length)} already exists in the private store ${ctx.store} and conflicts with ${branch}; choose --branch or restore/inspect its workspace (nothing was changed)`);
}

/** Canonical reservation keys of a target path and a branch (case-folded), in fixed order. */
const reservationKeys = (target, branch) => [`target-${sha256(String(target).toLowerCase()).slice(0, 16)}`, `branch-${sha256(branch.toLowerCase()).slice(0, 16)}`].sort();

/** Index entries of the selection still carry the recorded pinned OIDs; pre-ready trees are pristine. */
function verifyExpected(ctx, op) {
  // Ready identity is the registration and branch (verifyOwnedWorktree): committed, staged and
  // dirty author work is legitimate and stays byte-identical. Only pre-ready trees are pristine.
  if (op.phase === 'ready') return;
  const index = new Map(git(['ls-files', '-s', '-z'], { cwd: op.target }).toString().split('\0').filter(Boolean)
    .map((record) => { const tab = record.indexOf('\t'); return [record.slice(tab + 1), record.slice(0, tab).split(' ')[1]]; }));
  for (const [name, oid] of Object.entries(op.expected ?? {})) {
    if (index.get(name) !== oid) fail('resume-unsafe', `${name} is ${index.get(name) ?? 'missing'} in the index, not the recorded ${oid}; nothing was changed. Inspect ${op.target}.`);
  }
  // Pre-ready: the tree is pristine except exactly the scaffold's own output, byte for byte.
  const allowed = op.kind === 'new' && op.phase === 'scaffolded'
    ? new Set([`?? src/demos/${op.slug}/create${pascalCase(op.slug)}Model.ts`, ' M src/demos/registry.ts']) : new Set();
  const unexpected = dirtyEntries(op.target).filter((line) => !allowed.has(line));
  if (unexpected.length) fail('resume-unsafe', `${op.target} changed while ${op.slug} was ${op.phase} (${JSON.stringify(unexpected[0])}); nothing was changed. Inspect it, then resume with --resume ${op.operation}.`);
  for (const [name, digest] of Object.entries(op.phase === 'scaffolded' ? op.scaffoldDigests ?? {} : {})) {
    const full = path.join(op.target, name);
    const bytes = lstatSync(full, { throwIfNoEntry: false })?.isFile() ? readFileSync(full) : null;
    if (!bytes || sha256(bytes) !== digest) fail('resume-unsafe', `${name} is not the scaffold's recorded output (${digest.slice(0, 12)}); nothing was changed. Inspect ${op.target}, then resume with --resume ${op.operation}.`);
  }
}

/** Keep the record of a finished (retired) operation when its slug is reused: never overwrite it. */
function archiveOp(ctx, op) {
  const dir = path.join(ctx.root, 'ops', 'history');
  const info = lstatSync(dir, { throwIfNoEntry: false });
  if (!info) mkdirSync(dir, { mode: 0o700 });
  else if (!info.isDirectory()) fail('root-unsafe', `${dir} is not a directory`);
  const dest = path.join(dir, `${op.slug}-${op.operation}.json`);
  if (lstatSync(dest, { throwIfNoEntry: false })) fail('root-unsafe', `${dest} already exists`);
  renameSync(path.join(ctx.root, 'ops', `${op.slug}.json`), dest);
}

const resumeCommand = (ctx, op) => {
  const q = JSON.stringify;
  const o = op.options ?? { kind: op.kind, title: op.title, subjectClass: op.kind === 'new' ? op.subjectClass : null, install: true };
  return ['npm run light --', op.kind, op.slug, ...(o.title ? [q(o.title)] : []), ...(o.subjectClass ? [o.subjectClass] : []),
    '--base', op.base, ...(op.branch !== `light/${op.slug}` ? ['--branch', q(op.branch)] : []),
    ...(o.install === false ? ['--no-install'] : []), ...(o.deps ? ['--deps', q(o.deps)] : []), '--resume', op.operation].join(' ');
};

async function create(kind, args) {
  const [rawSlug, title, subjectClass] = args._.slice(1);
  const slug = validateSlug(rawSlug);
  if (kind === 'new' && subjectClass && !['object', 'character'].includes(subjectClass)) fail('usage', 'subject class must be object or character');
  const donor = donorIdentity(process.cwd());
  // 1. Complete read-only preflight: donor support, root, private layout, root device, base, branch,
  //    target, explicit dependency root, selection and any existing operation. Nothing is created
  //    unless every check that can be known before writing passes.
  assertSupportedDonor(donor);
  const resolved = resolveRoot(donor);
  if (resolved.exists) assertPrivateLayout(resolved.root);
  warnLegacy(donor);
  const pre = { root: resolved.root, store: resolved.store, identity: resolved.identity };
  const base = resolveBase(donor, args.base ?? 'HEAD');
  const branch = validateBranch(null, args.branch ?? `light/${slug}`);
  const requested = canonicalPath(path.join(resolved.root, 'trees', slug)).canonical;
  // Full normalized options: a resume must repeat exactly the same request, install choice included.
  const options = {
    kind, slug, title: title ?? null, subjectClass: kind === 'new' ? (subjectClass ?? 'object') : null, base, branch,
    install: args.install, deps: args.deps ? canonicalPath(args.deps).canonical : null,
  };
  const fingerprint = sha256(JSON.stringify(options));
  // An explicit dependency root is validated against the pinned lockfile read from the donor's
  // immutable objects (no store exists yet), before anything is created.
  if (args.install && options.deps) requireDeps(options.deps, { store: donor.commonDir }, { base });
  const prior = resolved.exists ? readOp(pre, slug) : null;
  // A resume continues either the journaled operation, or one interrupted before its first journal
  // record: then only its slug lease, carrying the same operation and request fingerprint, exists.
  let resumeFrom = null;
  if (args.resume) {
    if (prior?.operation === args.resume) {
      if (prior.fingerprint !== fingerprint) fail('resume-mismatch', 'resume inputs differ from the interrupted operation (npm run light -- list prints the exact command)');
      resumeFrom = 'journal';
    } else {
      const intent = resolved.exists ? claimIntent(resolved.root, slug, args.resume) : null;
      if (intent?.operation !== args.resume) fail('resume-mismatch', `no operation ${args.resume} for ${slug}`);
      if (intent.intent?.fingerprint !== fingerprint) fail('resume-mismatch', 'resume inputs differ from the interrupted operation (npm run light -- list prints the exact command)');
      if (prior && !terminal.has(prior.phase)) fail('resume-mismatch', `${slug} is journaled for operation ${prior.operation}, not ${args.resume}`);
      resumeFrom = 'intent';
    }
  }
  const plan = resumeFrom === 'journal' ? null : planSelection(kind, slug, donor, base, args);
  if (resumeFrom !== 'journal') {
    if (prior && !terminal.has(prior.phase)) fail('slug-in-use', `${slug} already has operation ${prior.operation} in phase ${prior.phase} at ${prior.target}. Use --resume ${prior.operation}, npm run light -- remove ${slug}, or npm run light -- list.`);
    if (resolved.exists) assertNoPendingIntent(pre, slug, branch, args.resume ?? null);
    validateTarget(pre, donor, requested);
    assertBranchFree(pre, branch);
    // Every object the base needs, proven present in the donor itself before any write.
    verifyDonorBase(donor, base);
  }
  const operation = args.resume ?? randomUUID();
  // 2. Only now publish the namespace and take the operation-bound reservations. The slug lease
  //    carries the request (intent), so an interruption before the first journal record is listed.
  const ctx = openRoot(donor);
  // Short per-root admission guard: checking every pending request and publishing this one's intent
  // is one step, so two distinct slugs can never both be admitted for conflicting branches.
  const admit = acquire(ctx.root, 'admit', operation, { waitMs: 30_000 });
  let release;
  try {
    assertNoPendingIntent(ctx, slug, branch, operation);
    if (resumeFrom !== 'journal') assertBranchFree(ctx, branch);
    release = acquire(ctx.root, `slug-${slug}`, operation, { intent: { slug, fingerprint, options } });
  } catch (error) { admit('refused'); throw error; }
  admit();
  const held = [];
  let outcome = 'refused';
  ctx.claim = release;
  try {
    hook('slug-leased', { slug, operation });
    let op = readOp(ctx, slug);
    const target = resumeFrom === 'journal' ? op?.target : requested;
    // Canonical target and branch reservations: the same keys for default and explicit values,
    // case-folded, taken in a fixed order by every contender and by recovery.
    for (const key of reservationKeys(target, branch)) held.push(acquire(ctx.root, key, operation));
    if (resumeFrom === 'journal') {
      if (!op || op.operation !== args.resume || op.fingerprint !== fingerprint) fail('resume-mismatch', 'operation changed while waiting for its lock');
      if (op.base !== base || op.branch !== branch || op.target !== target) fail('resume-mismatch', 'recorded base/branch/target differ from this invocation');
      if (op.phase === 'ready') {
        verifyOwnedWorktree(ctx, op);
        verifyExpected(ctx, op);
        log(`light: ${slug} is already ready at ${op.target}`);
        outcome = 'done';
        return op;
      }
      if (!['reserved', 'registered', 'materialized', 'scaffolded'].includes(op.phase)) fail('resume-mismatch', `${slug} is in phase ${op.phase}; npm run light -- list prints its recovery`);
      if (op.phase === 'reserved') {
        // Nothing was registered yet: the absent target is validated again before anything is
        // created there, and the store snapshot (idempotent) is completed.
        if (!lstatSync(op.target, { throwIfNoEntry: false })) validateTarget(ctx, donor, op.target);
        op.storeStats = ensureStore(ctx, donor, base);
      } else {
        verifyOwnedWorktree(ctx, op);
        const tip = branchTip(ctx, op.branch);
        if (tip !== op.base) fail('resume-unsafe', `branch ${op.branch} is at ${tip}, not the recorded base ${op.base}; inspect ${op.target}`);
      }
      if (['materialized', 'scaffolded'].includes(op.phase)) verifyExpected(ctx, op);
    } else {
      // Re-check everything under the reservations (another creator may have won meanwhile).
      if (op && !terminal.has(op.phase)) fail('slug-in-use', `${slug} already has operation ${op.operation} in phase ${op.phase} at ${op.target}. Use --resume ${op.operation} or npm run light -- remove ${slug}.`);
      assertNoPendingIntent(ctx, slug, branch, operation);
      validateTarget(ctx, donor, target);
      assertBranchFree(ctx, branch);
      if (op) archiveOp(ctx, op);
      // Journal before the (possibly long) snapshot: from here on list prints the resume command.
      op = {
        schemaVersion: 3, operation, kind, slug, id: slug, title: title ?? null, subjectClass: options.subjectClass ?? 'object', options,
        base, branch, target, paths: plan.paths, extraFiles: plan.extraFiles, descriptorSource: plan.descriptorSource,
        fingerprint, store: ctx.store, expected: plan.expected, createdAt: new Date().toISOString(),
      };
      journal(ctx, op, 'reserved');
      op.storeStats = ensureStore(ctx, donor, base);
      assertBranchFree(ctx, branch);
      assertNoPendingIntent(ctx, slug, branch, operation);
    }
    createWorktree(ctx, op);
    if (op.phase === 'materialized') {
      verifyExpected(ctx, op);
      const scaffoldDigests = {};
      if (kind === 'new') {
        const result = release.child('scaffold', op.target, process.execPath, ['scripts/new-showcase.mjs', slug, ...(title ? [title] : []), op.subjectClass], { cwd: op.target, env: gitEnv(), encoding: 'utf8' });
        if (result.status !== 0) fail('scaffold-failed', `pinned scaffold failed: ${result.stderr || result.stdout}`);
        // The exact scaffold output is pinned now: a resume verifies these bytes, not status spelling.
        for (const name of [`src/demos/${slug}/create${pascalCase(slug)}Model.ts`, 'src/demos/registry.ts']) {
          const full = path.join(op.target, name);
          if (!lstatSync(full, { throwIfNoEntry: false })?.isFile()) fail('scaffold-unexpected', `scaffold did not write ${name}`);
          scaffoldDigests[name] = sha256(readFileSync(full));
        }
      }
      journal(ctx, op, 'scaffolded', { scaffoldDigests });
    }
    if (op.phase === 'scaffolded') {
      if (kind === 'new') {
        verifyExpected(ctx, op);
        const changed = dirtyEntries(op.target).sort();
        const expected = [`?? src/demos/${slug}/create${pascalCase(slug)}Model.ts`, ' M src/demos/registry.ts'].sort();
        if (JSON.stringify(changed) !== JSON.stringify(expected)) fail('scaffold-unexpected', `scaffold changed ${JSON.stringify(changed)}, expected ${JSON.stringify(expected)}`);
        // Authoring convenience, only after the exact first materialization was verified: the new
        // demo folder had no tracked path at the base, so this pattern selects nothing existing.
        const sparseFile = path.join(op.gitdir, 'info', 'sparse-checkout');
        const pattern = `/src/demos/${slug}/`;
        if (!readFileSync(sparseFile, 'utf8').split('\n').includes(pattern)) {
          const before = git(['ls-files', '-v', '-z'], { cwd: op.target });
          writeFileSync(sparseFile, `${readFileSync(sparseFile, 'utf8')}${pattern}\n`);
          if (!git(['ls-files', '-v', '-z'], { cwd: op.target }).equals(before)) fail('selection-mismatch', `${pattern} changed the materialized selection`);
        }
      }
      if (args.install) op.depsDir = args.deps ? requireDeps(options.deps, ctx, op).dir : installDeps(ctx, op);
      // Ready only after the exact registration, branch and selected content verify again.
      verifyOwnedWorktree(ctx, op);
      verifyExpected(ctx, op);
      journal(ctx, op, 'ready');
    }
    log(`light: ${kind === 'new' ? 'scaffolded' : 'opened'} ${slug}`);
    log(`  workspace  ${op.target}`);
    log(`  branch     ${op.branch} (private store ${ctx.store})`);
    log(`  base       ${op.base}`);
    log(`  files      ${op.paths.length} selected tracked files${kind === 'new' ? ` + new ${op.extraFiles.join(', ')}` : ''}`);
    log(`  next       cd ${JSON.stringify(op.target)} && ${op.depsDir ? '' : 'npm run light -- install && '}npm run light:dev`);
    outcome = 'done';
    return op;
  } finally { for (const free of held.reverse()) free(outcome); release(outcome); }
}

function list(args) {
  const donor = donorIdentity(process.cwd());
  assertSupportedDonor(donor);
  const resolved = resolveRoot(donor); // write-free
  warnLegacy(donor);
  if (!resolved.exists) { log(`light: no light root at ${resolved.root} (nothing created)`); return 0; }
  const ctx = { root: resolved.root, store: resolved.store, identity: resolved.identity };
  const records = [];
  for (const dir of [path.join(ctx.root, 'ops'), path.join(ctx.root, 'ops', 'history')]) {
    if (!existsSync(dir)) continue;
    for (const entry of readdirSync(dir, { withFileTypes: true }).filter((item) => item.isFile() && item.name.endsWith('.json')).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      records.push({ ...readJsonFile(path.join(dir, entry.name)), archived: dir.endsWith('history') });
    }
  }
  // Last acquired first: the order in which interrupted claims are recovered.
  const held = leases(ctx.root).sort((a, b) => String(b.owner?.startedAt ?? '').localeCompare(String(a.owner?.startedAt ?? '')));
  if (!records.length && !held.length) log(`light: no workspaces under ${ctx.root}`);
  const q = JSON.stringify;
  for (const op of records) {
    const tip = existsSync(ctx.store) ? branchTip(ctx, op.branch) : null;
    const r = op.retirement;
    let hint;
    // An archived record belongs to an earlier operation whose slug was reused: restore <slug>
    // addresses only the current record, so no slug command is printed for it.
    if (op.archived) hint = `archived operation (slug reused)${r?.tree ? `; its workspace is retained at ${q(r.tree)} (registered worktree, branch ${op.branch})` : ''}; inspect: git --git-dir ${q(ctx.store)} worktree list. Not restorable by slug; nothing was deleted.`;
    else if (op.phase === 'ready') hint = `cd ${q(op.target)}`;
    else if (op.phase === 'retiring') {
      const where = lstatSync(r.tree, { throwIfNoEntry: false }) ? `tree already retained at ${r.tree}` : `tree still at ${r.from}, destination ${r.tree} recorded`;
      hint = `retirement paused (${where}; nothing deleted). Continue: npm run light -- remove ${op.slug} --resume ${op.operation}`;
    } else if (op.phase === 'retired') {
      hint = `workspace retained at ${q(r.tree)} (registered on ${op.branch}); generated data ${r.generated && existsSync(r.generated) ? `retained at ${q(r.generated)}` : 'absent'}. Restore: npm run light -- restore ${op.slug}`;
    } else if (op.phase === 'restoring') hint = `restore paused; continue: npm run light -- restore ${op.slug} --resume ${op.operation}`;
    else if (op.phase === 'removed') hint = `branch kept: git --git-dir ${q(ctx.store)} log ${op.branch}${op.retired ? `; generated data retained at ${op.retired}` : ''}`;
    else hint = `interrupted: ${resumeCommand(ctx, op)}`;
    log(`${op.slug}\t${op.phase}\t${op.target}\tgitdir ${op.gitdir ?? '-'}\t${op.branch}@${tip?.slice(0, 12) ?? '-'}\tbase ${op.base}\toperation ${op.operation}\t${hint}`);
  }
  // Leases: who holds what, and whether the owner is provably gone. A slug lease whose operation
  // never reached its journal carries the request, so its exact resume command is printed.
  for (const lease of held) {
    const o = lease.owner;
    const journaled = records.some((op) => !op.archived && op.operation === o?.operation);
    const logPath = path.join(ctx.root, 'locks', `${lease.name}.log`);
    if (lease.state === 'invalid') { log(`lease\t${lease.name}\tinvalid\t${lease.invalid}\tconflicted claim log; never repaired or taken over. Inspect ${logPath}`); continue; }
    const kids = lease.children.length ? ` (${lease.children.length} unfinished child: ${lease.children.map((c) => `${c.child.label} ${c.child.id} on ${c.child.region}`).join('; ')})` : '';
    let hint = lease.state === 'gone' ? `owner proven gone${kids}; recover: npm run light -- recover ${lease.name} --token ${o.token}`
      : lease.state === 'live' ? `owner running${kids}` : `owner cannot be proven gone; never taken over. Inspect ${logPath}`;
    if (o?.intent?.options && !journaled && lease.state !== 'live') hint += `; then interrupted before its journal: ${resumeCommand(ctx, { ...o.intent.options, kind: o.intent.options.kind, options: o.intent.options, operation: o.operation, target: path.join(ctx.root, 'trees', o.intent.slug) })}`;
    log(`lease\t${lease.name}\t${lease.state}\toperation ${o?.operation ?? '-'}\tpid ${o?.pid ?? '-'} boot ${o?.boot ?? '-'} since ${o?.startedAt ?? '-'}\t${hint}`);
  }
  // Recovered but never completed: the slug, target and branch stay reserved for that operation.
  for (const pending of pendingIntents(ctx.root)) {
    if (pending.invalid || pending.state !== 'recovered' || journalReconciled(ctx, pending)) continue;
    const o = pending.intent.options ?? {};
    log(`intent\t${pending.intent.slug}\tunresolved\toperation ${pending.operation}\tclaim recovered; reserved until completed: ${resumeCommand(ctx, { ...o, kind: o.kind, options: o, operation: pending.operation, target: path.join(ctx.root, 'trees', pending.intent.slug) })}`);
  }
  return records.length;
}

/**
 * Explicit, checked recovery of one interrupted claim (run from the clone): the token printed by
 * `list` must still be the latest claim, its owner and every unfinished child it launched proven
 * gone. The finish is appended (nothing is deleted) and bound to the operation's journal as it is
 * now; then the interrupted operation is re-entered with its printed command.
 */
function recover(args) {
  const name = args._[1];
  if (!name || !/^[a-z0-9-]+$/.test(name) || !args.token) fail('usage', 'usage: npm run light -- recover <claim> --token <token> [--child-absent <id>]   (npm run light -- list prints the exact command)');
  const donor = donorIdentity(process.cwd());
  const ctx = existingRoot(args, donor);
  const owner = leaseOwner(ctx.root, name);
  const slug = owner?.intent?.slug ?? (name.startsWith('slug-') ? name.slice(5) : null);
  const op = slug ? readOp(ctx, slug) : null;
  const journalFile = slug ? path.join(ctx.root, 'ops', `${slug}.json`) : null;
  const journalBytes = () => (journalFile && lstatSync(journalFile, { throwIfNoEntry: false }) ? readFileSync(journalFile) : null);
  const seenBytes = journalBytes();
  const evidence = op && owner && op.operation === owner.operation
    ? { journal: journalFile, phase: op.phase, sha256: sha256(seenBytes) }
    : { journal: null, absent: seenBytes === null };
  // The journal must be byte-identical when the finish is linked (no concurrent phase change).
  const recheck = () => {
    const now = journalBytes();
    if ((now === null) !== (seenBytes === null) || (now && sha256(now) !== sha256(seenBytes))) fail('recover-refused', `${journalFile} changed while recovering ${name}; nothing was changed`);
  };
  const done = recoverLease(ctx.root, name, args.token, { childAbsent: args['child-absent'] ? [args['child-absent']] : [], evidence, recheck });
  const next = done.intent?.options
    ? resumeCommand(ctx, { ...done.intent.options, kind: done.intent.options.kind, options: done.intent.options, operation: done.operation, target: path.join(ctx.root, 'trees', done.intent.slug) })
    : 'the command npm run light -- list prints';
  const kids = done.children.length ? `; ${done.children.length} interrupted child process(es) proven gone` : '';
  log(`light: recovered ${name} from operation ${done.operation} (pid ${done.pid}); claim ${done.retained} finished by ${done.finish} (kept; nothing deleted)${kids}. Re-enter the operation with: ${next}`);
  if (done.intent) log(`light: ${done.intent.slug} stays reserved for operation ${done.operation} until that command completes`);
}

/**
 * A create request keeps its slug, target and branch from the moment its intent is published until
 * it is completed (a claim of that operation released "done") or its journal shows it ready or
 * later: while its claim is held (running or interrupted), after checked recovery, and while its
 * current journal is pre-ready. Another operation is refused for the same slug, or for a branch that
 * is equal after case folding or is a ref-hierarchy ancestor/descendant of it (Git cannot hold
 * both). An invalid slug log blocks. Read-only; repeated under the admission guard.
 */
function assertNoPendingIntent(ctx, slug, branch, own = null) {
  const fold = (value) => `refs/heads/${String(value ?? '').normalize('NFC').toLowerCase()}`;
  const clash = (other) => { const a = fold(other); const b = fold(branch); return a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`); };
  const refuse = (who, theirSlug, theirBranch, cmd) => fail('intent-unresolved', `${theirSlug} (branch ${theirBranch}) is reserved by ${who}; it conflicts with ${slug} (branch ${branch}) and nothing was changed.${cmd ? ` Continue it with: ${cmd}` : ''}`);
  for (const pending of pendingIntents(ctx.root)) {
    if (pending.invalid) fail('claim-log-invalid', `${pending.name}: claim log is invalid (${pending.invalid}); nothing was changed. Inspect ${path.join(ctx.root, 'locks', `${pending.name}.log`)}`);
    if (pending.operation === own || journalReconciled(ctx, pending)) continue;
    const o = pending.intent.options ?? {};
    if (pending.intent.slug !== slug && !clash(o.branch)) continue;
    const cmd = resumeCommand(ctx, { ...o, kind: o.kind, options: o, operation: pending.operation, target: path.join(ctx.root, 'trees', pending.intent.slug) });
    const who = pending.state === 'recovered' ? `interrupted operation ${pending.operation}, whose claim was recovered but which was never completed`
      : `operation ${pending.operation}, whose claim is still held (running, or interrupted and not yet recovered: npm run light -- list)`;
    refuse(who, pending.intent.slug, o.branch, cmd);
  }
  const ops = path.join(ctx.root, 'ops');
  for (const entry of existsSync(ops) ? readdirSync(ops, { withFileTypes: true }) : []) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
    let op;
    try { op = readJsonFile(path.join(ops, entry.name)); } catch { fail('journal-unreadable', `${path.join(ops, entry.name)} is unreadable; nothing was changed. Inspect it.`); }
    if (op.operation === own || !['reserved', 'registered', 'materialized', 'scaffolded'].includes(op.phase)) continue;
    if (op.slug !== slug && !clash(op.branch)) continue;
    refuse(`journaled operation ${op.operation} in phase ${op.phase}`, op.slug, op.branch, resumeCommand(ctx, op));
  }
}

/** A recovered intent is reconciled when the journal (current or archived) shows its operation ready or later. */
function journalReconciled(ctx, pending) {
  const done = new Set(['ready', 'retiring', 'retired', 'restoring', 'removed']);
  const files = [path.join(ctx.root, 'ops', `${pending.intent.slug}.json`)];
  const history = path.join(ctx.root, 'ops', 'history');
  if (existsSync(history)) files.push(...readdirSync(history).filter((entry) => entry.endsWith('.json')).map((entry) => path.join(history, entry)));
  return files.some((file) => {
    try { const op = readJsonFile(file); return op.operation === pending.operation && done.has(op.phase); } catch { return false; }
  });
}

/** Existing root for a lifecycle command on one slug (never creates anything). */
function existingRoot(args, donor) {
  assertSupportedDonor(donor);
  const resolved = resolveRoot(donor);
  if (!resolved.exists) fail('unknown-workspace', `no light root at ${resolved.root}`);
  assertPrivateLayout(resolved.root);
  return { root: resolved.root, store: resolved.store, identity: resolved.identity };
}

/**
 * An interrupted retirement/restore is continued only by naming its exact operation
 * (--resume <operation>, as list prints it); a fresh remove/restore needs none, and a --resume that
 * names any other operation is refused. Checked before any claim or journal write.
 */
function assertLifecycleResume(op, args, interrupted, command) {
  if (op.phase === interrupted && args.resume !== op.operation) {
    fail('resume-mismatch', `${op.slug} has an interrupted ${command} of operation ${op.operation}${args.resume ? `, not ${args.resume}` : ''}; nothing was changed. Continue it with: npm run light -- ${command} ${op.slug} --resume ${op.operation}`);
  }
  if (args.resume !== undefined && args.resume !== op.operation) fail('resume-mismatch', `${op.slug} is operation ${op.operation}, not ${args.resume}; nothing was changed`);
}

/**
 * Retire a workspace without deleting anything. Preflight (ownership, NUL-safe status, exact
 * filesystem tree) is read-only; the unique retained destination, branch and tip are journaled
 * before the move; the move keeps the registration; completion requires the retained registration
 * to verify. An interrupted retirement is listed and resumed by running remove again.
 */
async function remove(args) {
  const slug = validateSlug(args._[1]);
  const donor = donorIdentity(process.cwd());
  const ctx = existingRoot(args, donor);
  const first = readOp(ctx, slug);
  if (!first) fail('unknown-workspace', `no light workspace named ${slug}`);
  assertLifecycleResume(first, args, 'retiring', 'remove');
  // A lease left by a process proven gone may be recovered for the same operation only.
  const release = acquire(ctx.root, `slug-${slug}`, first.operation);
  ctx.claim = release;
  const held = [];
  try {
    const op = readOp(ctx, slug);
    if (!op || op.operation !== first.operation || op.phase !== first.phase) fail('operation-changed', `${slug} changed while waiting; nothing was changed`);
    if (op.phase === 'retired') fail('already-retired', `${slug} is already retired; its workspace is retained at ${op.retirement.tree}. Restore it with npm run light -- restore ${slug}.`);
    if (!['ready', 'retiring'].includes(op.phase)) fail('not-ready', `${slug} is in phase ${op.phase}; inspect ${op.target} and resume it (npm run light -- list prints the exact command)`);
    // Generated storage, sync, builds and running servers hold these leases while they work.
    held.push(acquire(ctx.root, `gen-${slug}`, op.operation));
    held.push(acquire(ctx.root, `serve-${slug}`, op.operation));
    hook('retire-leased', { op });
    if (op.phase === 'ready') {
      assertRetirable(ctx, op);
      const plan = {
        from: op.target, tree: retainedTreePath(ctx, op), generated: path.join(ctx.root, 'retired', `${slug}-gen-${op.operation}-${randomUUID().slice(0, 8)}`),
        gitdir: op.gitdir, branch: op.branch, tip: branchTip(ctx, op.branch), startedAt: new Date().toISOString(),
        recovery: `npm run light -- restore ${slug}`,
      };
      if (lstatSync(plan.tree, { throwIfNoEntry: false }) || lstatSync(plan.generated, { throwIfNoEntry: false })) fail('retire-ambiguous', `retained destination for ${slug} already exists; nothing was changed`);
      journal(ctx, op, 'retiring', { retirement: plan });
    }
    const plan = op.retirement;
    const fromThere = Boolean(lstatSync(plan.from, { throwIfNoEntry: false }));
    const toThere = Boolean(lstatSync(plan.tree, { throwIfNoEntry: false }));
    if (fromThere && !toThere) {
      try { assertRetirable(ctx, op, plan.from); } catch (error) {
        // Not moved: the workspace is untouched and usable; the retirement is abandoned.
        if (['dirty', 'unknown-files'].includes(error.code)) journal(ctx, op, 'ready', { retirement: null });
        throw error;
      }
      hook('retire-before-move', { op, from: plan.from, to: plan.tree });
      moveRetained(ctx, op, plan.from, plan.tree);
      hook('retire-after-move', { op, from: plan.from, to: plan.tree });
    } else if (!(toThere && !fromThere)) {
      fail('retire-ambiguous', `${slug}: ${fromThere ? 'both' : 'neither'} ${plan.from} and ${plan.tree} exist; nothing was changed. Inspect them (git --git-dir ${ctx.store} worktree list); the journal at ${path.join(ctx.root, 'ops', `${slug}.json`)} is kept.`);
    }
    // Never infer completion from absence: the retained registration must verify.
    verifyRetained(ctx, op, plan.tree);
    if (lstatSync(plan.from, { throwIfNoEntry: false })) fail('retire-unverified', `${plan.from} reappeared during retirement; nothing was deleted`);
    const late = dirtyEntries(plan.tree);
    const { retireGenerated } = await import('./projection.mjs');
    const generated = retireGenerated(ctx, op, plan.generated);
    const tip = branchTip(ctx, op.branch);
    journal(ctx, op, 'retired', { retirement: { ...plan, generated: generated.path, lateEntries: late.length, retiredAt: new Date().toISOString() }, tip });
    log(`light: retired ${slug}; nothing was deleted`);
    log(`  workspace  retained at ${plan.tree} (registered worktree, branch ${op.branch} at ${tip})${late.length ? `; ${late.length} entries changed during retirement are retained there` : ''}`);
    log(`  generated data ${generated.message}`);
    log(`  restore    ${plan.recovery}`);
    return op;
  } finally { for (const free of held.reverse()) free(); release(); }
}

/**
 * Reverse of retirement: move the retained registered tree back to its original path. Every pass —
 * first run or re-entry after an interruption — holds the slug lease and the original path's
 * canonical target reservation (the same key creators take), and inspects both endpoints before
 * any mutation: the retained registration (per-tree gitdir, back-pointer, branch, registered) and
 * the destination (absent, real parent, no overlap). A pass that finds the tree already moved
 * verifies it in place and never moves it again; any other combination changes nothing.
 */
async function restore(args) {
  const slug = validateSlug(args._[1]);
  const donor = donorIdentity(process.cwd());
  const ctx = existingRoot(args, donor);
  const first = readOp(ctx, slug);
  if (!first) fail('unknown-workspace', `no light workspace named ${slug}`);
  assertLifecycleResume(first, args, 'restoring', 'restore');
  const release = acquire(ctx.root, `slug-${slug}`, first.operation);
  ctx.claim = release;
  const held = [];
  try {
    const op = readOp(ctx, slug);
    if (!op || op.operation !== first.operation || op.phase !== first.phase) fail('operation-changed', `${slug} changed while waiting; nothing was changed`);
    if (!['retired', 'restoring'].includes(op.phase)) fail('not-retired', `${slug} is in phase ${op.phase}; only a retired workspace can be restored`);
    const { from, tree, generated } = op.retirement;
    held.push(acquire(ctx.root, reservationKeys(from, op.branch).find((key) => key.startsWith('target-')), op.operation));
    hook('restore-leased', { op });
    const fromThere = Boolean(lstatSync(from, { throwIfNoEntry: false }));
    const treeThere = Boolean(lstatSync(tree, { throwIfNoEntry: false }));
    if (treeThere && !fromThere) {
      verifyRetained(ctx, op, tree);
      validateTarget(ctx, donor, from);
      if (op.phase === 'retired') journal(ctx, op, 'restoring');
      hook('restore-before-move', { op });
      git(['--git-dir', ctx.store, 'worktree', 'move', tree, from], { claim: ctx.claim, region: `${tree} -> ${from}` });
      hook('restore-moved', { op });
    } else if (fromThere && !treeThere && op.phase === 'restoring') {
      // Moved by an interrupted pass: verify the moved state below, never move it again.
    } else {
      const seen = fromThere && treeThere ? `both ${from} and ${tree} exist` : fromThere ? `${from} is occupied and ${tree} is absent` : `neither ${from} nor ${tree} exists`;
      fail('restore-ambiguous', `${slug} (${op.phase}): ${seen}; nothing was changed. Inspect them (git --git-dir ${ctx.store} worktree list); the journal at ${path.join(ctx.root, 'ops', `${slug}.json`)} is kept.`);
    }
    verifyRetained(ctx, op, from);
    journal(ctx, op, 'ready', { target: from, retirement: null, restoredFrom: tree });
    log(`light: restored ${slug} at ${from} (branch ${op.branch} at ${branchTip(ctx, op.branch)})${generated ? `; generated data stays retained at ${generated}` : ''}`);
    return op;
  } finally { for (const free of held.reverse()) free(); release(); }
}

// ---------------------------------------------------------------- in-workspace commands

/** Re-read the operation under a lease: same operation id, target and phase, exact registration. */
function currentOp(ctx, seen) {
  const op = readOp(ctx, seen.slug);
  if (!op || op.operation !== seen.operation || op.target !== seen.target || op.phase !== 'ready') {
    fail('operation-changed', `${seen.slug} changed while waiting (now ${op ? `operation ${op.operation} in phase ${op.phase}` : 'absent'}); nothing was written`);
  }
  verifyOwnedWorktree(ctx, op);
  return op;
}

/** Candidate generation for one command; the caller holds the gen lease. Nothing is published. */
async function prepare(ctx, op, deps, tools) {
  const projection = await import('./projection.mjs');
  const tsconfig = pinnedTsconfig(ctx, op);
  const synced = projection.sync(ctx, op, tools.ts, deps, { identity: { tsconfig: tsconfig.sha256 } });
  // Hold the returned token: never re-read the shared current pointer.
  const raw = projection.loadGeneration(ctx, op.slug, synced.generation);
  const { context } = await import('./vite.mjs');
  return { synced, gen: context(raw, tools), tsconfig };
}

function reportSync(synced) {
  if (synced.quarantined) log(`light: existing generation did not match its manifest; quarantined at ${synced.quarantined} and rebuilt`);
  log(`light: generation ${synced.generation} (${Object.keys(synced.manifest.serve).length} served files, ${Object.keys(synced.manifest.assets).length} assets)${synced.dirty.length ? `; dirty: ${synced.dirty.join(', ')}` : ''}`);
}

/**
 * Export destinations are planned before any write and checked again at the write: never inside
 * the donor, any of its registered worktrees or admin dirs, any registration of the private store,
 * this workspace, or the private light root. The donor must still be the recorded clone (same
 * device and inode); unresolvable ownership is a refusal.
 */
export function validateOutput(ctx, op, outArg) {
  const { canonical } = canonicalPath(outArg);
  const donorCommonDir = ctx.identity.donorCommonDir;
  const info = donorCommonDir ? statSync(donorCommonDir, { throwIfNoEntry: false }) : null;
  if (!info) fail('output-ownership', `cannot inventory the donor clone (${donorCommonDir}); refusing to write ${canonical}`);
  if (info.dev !== ctx.identity.dev || info.ino !== ctx.identity.ino) fail('output-ownership', `${donorCommonDir} is no longer the recorded clone (device/inode changed); refusing to write ${canonical}`);
  const top = path.basename(donorCommonDir) === '.git' ? path.dirname(donorCommonDir) : donorCommonDir;
  const owned = [ctx.root, op.target, ...donorOwnedPaths({ commonDir: donorCommonDir, mainTop: top }), ...registrations(null, ctx.store)];
  for (const item of owned) {
    if (inside(canonical, item) || inside(item, canonical)) fail('output-overlap', `export destination ${canonical} overlaps owner/tool path ${item}; choose a separate directory`);
  }
  return canonical;
}

async function inWorkspace(command, args) {
  const { ctx, op: seen, depsDir: rawDeps } = workspaceContext(args);
  if (command === 'install') {
    // Serialized with create/remove/restore on the slug lease; the record is re-read under it, so a
    // delayed install can never resurrect a retired operation or overwrite a newer record.
    const release = acquire(ctx.root, `slug-${seen.slug}`, seen.operation);
    try {
      const op = currentOp(ctx, seen);
      op.depsDir = args.deps ? requireDeps(canonicalPath(args.deps).canonical, ctx, op).dir : installDeps(ctx, op);
      currentOp(ctx, seen);
      writeJsonAtomic(path.join(ctx.root, 'ops', `${op.slug}.json`), op);
      log(`light: dependencies ready at ${op.depsDir}`);
    } finally { release(); }
    return;
  }
  const port = command === 'dev' || command === 'preview' ? parsePort(args.port) : null;
  const deps = requireDeps(rawDeps, ctx, seen);
  // Plan the export destination before any write (including the generation).
  const outDir = command === 'export' && args.out ? validateOutput(ctx, seen, args.out) : null;
  const vite = await import('./vite.mjs');
  const tools = await vite.loadTools(deps.dir);
  if (command === 'dev' || command === 'preview') return serve(command, ctx, seen, deps, tools, port);
  const { typecheck } = await import('./typecheck.mjs');
  // Generation holders only write unpublished temporary paths: a proven-gone holder is recoverable.
  const lease = acquire(ctx.root, `gen-${seen.slug}`, seen.operation, { waitMs: 600_000, releaseOnExit: true });
  try {
    const op = currentOp(ctx, seen);
    const { synced, gen, tsconfig } = await prepare(ctx, op, deps, tools);
    reportSync(synced);
    if (command === 'sync') return;
    if (command === 'typecheck' || command === 'build') {
      const result = typecheck(gen, tsconfig.config);
      log(`light: typecheck ok (${result.project.length} selected files, ${result.declarations} declaration files)`);
      if (command === 'typecheck') return;
      const manifest = await vite.buildSelected(gen);
      if (manifest.quarantined) log(`light: previous build output did not verify; quarantined at ${manifest.quarantined}`);
      log(`light: built ${gen.out} generation ${gen.generation} (${Object.keys(manifest.files).length} files, ${manifest.modules.length} modules, zip ${manifest.zip.sha256} ${manifest.zip.bytes} B)${manifest.reused ? ' (verified existing build reused)' : ''}`);
      return;
    }
    if (command === 'export') {
      const { exportZip } = await import('./export.mjs');
      // The destination is checked again at the write (it may have changed since planning).
      const target = outDir ? validateOutput(ctx, op, outDir) : path.join(path.dirname(path.dirname(gen.dir)), 'export', gen.generation);
      // ... and once more after the archive is assembled, immediately before the exclusive write.
      const result = await exportZip(gen, target, { reuseIdentical: !outDir, recheck: outDir ? () => validateOutput(ctx, op, outDir) : null });
      log(`light: exported ${result.file} generation ${gen.generation} sha256 ${result.sha256} ${result.bytes} B${result.reused ? ' (identical existing file verified)' : ''}`);
      return;
    }
    fail('usage', `unknown command ${command}`);
  } finally { lease(); }
}

/** `--port` is 0 (OS-assigned) or one exact port; the listener never retries another. */
function parsePort(value) {
  if (value === undefined) return 0;
  if (!/^(?:0|[1-9][0-9]{0,4})$/.test(String(value)) || Number(value) > 65535) fail('usage', `--port must be 0 or a port number, not ${JSON.stringify(value)}`);
  return Number(value);
}

/**
 * Dev and preview: one immutable snapshot per run. Under the serve reservation (tried once) and
 * the slug's generation guard, plan generation G from the current author bytes; dev typechecks and
 * builds (or reuses a verified build of) G, preview only accepts an existing verified build of G.
 * Every emitted response is read once, verified and sealed in memory, then the generation guard
 * is released. The listener answers 503 until its self-check passes; only then is the receipt
 * printed. It never reads the disk again, so later syncs/builds/exports cannot change it. After
 * edits: stop it, start it again (a new run id), reload.
 */
async function serve(role, ctx, seen, deps, tools, port) {
  const vite = await import('./vite.mjs');
  const { sealResponses, serveSnapshot } = await import('./static.mjs');
  const timings = {};
  const lap = (name, since) => { timings[name] = Date.now() - since; return Date.now(); };
  const release = acquire(ctx.root, `serve-${seen.slug}`, seen.operation, { releaseOnExit: true });
  let server = null;
  let sealed;
  try {
    const lease = acquire(ctx.root, `gen-${seen.slug}`, seen.operation, { waitMs: 600_000 });
    try {
      let t = Date.now();
      const op = currentOp(ctx, seen);
      const { synced, gen, tsconfig } = await prepare(ctx, op, deps, tools);
      reportSync(synced);
      t = lap('sync', t);
      if (role === 'dev') {
        const { typecheck } = await import('./typecheck.mjs');
        typecheck(gen, tsconfig.config);
        t = lap('typecheck', t);
        const manifest = await vite.buildSelected(gen);
        if (manifest.quarantined) log(`light: previous build output did not verify; quarantined at ${manifest.quarantined}`);
        t = lap('build', t);
      }
      const problem = existsSync(gen.out) ? await vite.verifyBuild(gen) : 'not built';
      if (problem) {
        fail(role === 'dev' ? 'build-invalid' : 'preview-unbuilt', role === 'dev'
          ? `the build of generation ${gen.generation} does not verify (${problem}); nothing is served`
          : `the current files are generation ${gen.generation}, which has no verified build (${problem}). Run npm run light:build, then npm run light:preview`);
      }
      sealed = sealResponses(gen);
      lap('verify', t);
      hook('serve-sealed', { generation: gen.generation, out: gen.out });
    } finally { lease(); }
    const t = Date.now();
    server = await serveSnapshot({ id: seen.id, role, sealed, port });
    lap('listen+self-check', t);
  } catch (error) {
    if (server) await server.close();
    release();
    throw error;
  }
  let stopping = false;
  const stop = (signal) => {
    if (stopping) return;
    stopping = true;
    server.close().finally(() => {
      try { release(); } finally { process.exit(0); }
    });
  };
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => stop(signal));
  const rss = Math.round(process.memoryUsage().rss / 1048576);
  // Informational timings first; the receipt line is the last thing printed at readiness.
  log(`light: ready (${Object.entries(timings).map(([k, v]) => `${k} ${v} ms`).join(', ')}; rss ${rss} MB; ${sealed.map.size} routes in memory)`);
  log(`light: ${role} ${server.origin}/demo/${seen.id}/ generation ${sealed.generation} run ${server.run} zip ${sealed.zipSha256} — snapshot only; after edits stop with Ctrl+C, rerun npm run light:${role === 'dev' ? 'dev' : 'build && npm run light:preview'} and reload the printed URL`);
}

export async function main(argv) {
  if (process.env.IMG2_LIGHT_ROOT !== undefined) fail('usage', `IMG2_LIGHT_ROOT is not supported: ${placement}`);
  const args = parseArgs(argv);
  const command = args._[0];
  switch (command) {
    case 'new': return create('new', args);
    case 'open': return create('open', args);
    case 'list': return list(args);
    case 'remove': return remove(args);
    case 'restore': return restore(args);
    case 'recover': return recover(args);
    case 'install': case 'sync': case 'dev': case 'build': case 'preview': case 'export': case 'typecheck':
      return inWorkspace(command, args);
    default:
      fail('usage', 'usage: npm run light -- new <slug> "<Title>" [object|character] | open <id> | list | remove <slug> | restore <slug> | install | sync | dev | build | preview | export | typecheck');
  }
}

// Compare real paths: a symlinked invocation path (e.g. macOS /var -> /private/var) must still run.
/** CLI entry with the user-facing error contract (also used by the test harness). */
export function run(argv) {
  return main(argv).catch((error) => {
    if (error instanceof LightError) {
      console.error(`light: ${error.code}: ${error.message}`);
      process.exit(error.code === 'usage' ? 64 : 1);
    }
    console.error(error);
    process.exit(1);
  });
}

if (process.argv[1] && realpathSync(path.resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url))) run(process.argv.slice(2));

export { here };
