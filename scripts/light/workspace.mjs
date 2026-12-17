#!/usr/bin/env node
// Light showcase workspace: one selected demo in a sparse private worktree.
//
//   npm run light -- new <slug> "<Title>" [object|character]   scaffold a new demo
//   npm run light -- open <id>                                 edit one existing demo
//   npm run light -- list | remove <slug> | restore <slug>
// Inside a light workspace:
//   npm run light:sync | light:dev | light:build | light:preview | light:export [-- --out <dir>]
//
// Options: --root <dir> --base <ref> --path <dir> --branch <name> --no-install --resume <operationId>
//          --deps <dir> (use an existing node_modules parent instead of the private install) --port <n>
// Built-in modules only until dependencies are installed. Never writes to the donor clone.
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, watch, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LightError, fail, here, readJson, sha256, sparsePaths, toolRoot,
} from './selection.mjs';
import {
  acquire, assertPrivateLayout, assertRetirable, branchTip, canonicalPath, createWorktree, defaultRoot, dirtyEntries, donorIdentity,
  donorOwnedPaths, ensureStore, git, hook, inside, journal, moveRetained, openRoot, readJsonFile, readOp, registrations, resolveBase,
  resolveRoot, retainedTreePath, treeIO, validateBranch, validateSlug, validateTarget, verifyOwnedWorktree, verifyRetained,
  writeJsonAtomic, gitEnv,
} from './git-store.mjs';

const valueFlags = new Set(['--root', '--base', '--path', '--branch', '--resume', '--deps', '--port', '--out']);
export function parseArgs(argv) {
  const args = { _: [], install: true };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--no-install') args.install = false;
    else if (arg === '--json') args.json = true;
    else if (valueFlags.has(arg)) {
      if (i + 1 >= argv.length) fail('usage', `${arg} needs a value`);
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
    const result = spawnSync('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund', '--workspaces=false'], { cwd: temp, stdio: 'inherit', env });
    if (result.status !== 0) fail('install-failed', `npm ci failed in ${temp}; it is retained for inspection`);
    writeFileSync(path.join(temp, 'ready.json'), JSON.stringify({ key, at: new Date().toISOString() }) + '\n');
    renameSync(temp, depsDir);
    return depsDir;
  } finally { release(); }
}

// ---------------------------------------------------------------- context discovery

const rootArg = (args, donor) => args.root ?? process.env.IMG2_LIGHT_ROOT ?? defaultRoot(donor);

/** Inside a light worktree: find its private store, root and operation record. */
function workspaceContext(args, { phases = ['ready'] } = {}) {
  const top = git(['rev-parse', '--path-format=absolute', '--show-toplevel', '--git-common-dir']).toString().trim().split('\n');
  const [target, common] = top;
  const root = path.dirname(common);
  if (path.basename(common) !== 'store.git' || !existsSync(path.join(root, 'namespace.json'))) {
    fail('not-light-workspace', `${target} is not a light workspace. Create one with: npm run light -- open <id>`);
  }
  const identity = readJsonFile(path.join(root, 'namespace.json'));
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

/** Exact branch or one that differs only by case (refs on case-insensitive volumes alias). */
function assertBranchFree(ctx, branch) {
  if (!existsSync(ctx.store)) return;
  const want = `refs/heads/${branch}`.toLowerCase();
  const refs = git(['--git-dir', ctx.store, 'for-each-ref', '--format=%(refname)', 'refs/heads/']).toString().split('\n').filter(Boolean);
  const clash = refs.find((ref) => ref.toLowerCase() === want);
  if (clash) fail('branch-exists', `branch ${clash.slice('refs/heads/'.length)} already exists in the private store ${ctx.store}; choose --branch or restore/inspect its workspace (nothing was changed)`);
}

/** Index entries of the selection still carry the recorded pinned OIDs; pre-ready trees are pristine. */
function verifyExpected(ctx, op) {
  const index = new Map(git(['ls-files', '-s', '-z'], { cwd: op.target }).toString().split('\0').filter(Boolean)
    .map((record) => { const tab = record.indexOf('\t'); return [record.slice(tab + 1), record.slice(0, tab).split(' ')[1]]; }));
  for (const [name, oid] of Object.entries(op.expected ?? {})) {
    if (index.get(name) !== oid) fail('resume-unsafe', `${name} is ${index.get(name) ?? 'missing'} in the index, not the recorded ${oid}; nothing was changed. Inspect ${op.target}.`);
  }
  if (op.phase === 'ready') return;
  const allowed = op.kind === 'new' && op.phase === 'scaffolded'
    ? new Set([`?? src/demos/${op.slug}/create${pascalCase(op.slug)}Model.ts`, ' M src/demos/registry.ts']) : new Set();
  const unexpected = dirtyEntries(op.target).filter((line) => !allowed.has(line));
  if (unexpected.length) fail('resume-unsafe', `${op.target} changed while ${op.slug} was ${op.phase} (${JSON.stringify(unexpected[0])}); nothing was changed. Inspect it, then resume with --resume ${op.operation}.`);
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
    '--root', q(ctx.root), '--base', op.base, ...(op.branch !== `light/${op.slug}` ? ['--branch', q(op.branch)] : []),
    ...(o.path ? ['--path', q(o.path)] : op.target !== path.join(ctx.root, 'trees', op.slug) ? ['--path', q(op.target)] : []),
    ...(o.install === false ? ['--no-install'] : []), ...(o.deps ? ['--deps', q(o.deps)] : []), '--resume', op.operation].join(' ');
};

async function create(kind, args) {
  const [rawSlug, title, subjectClass] = args._.slice(1);
  const slug = validateSlug(rawSlug);
  if (kind === 'new' && subjectClass && !['object', 'character'].includes(subjectClass)) fail('usage', 'subject class must be object or character');
  const donor = donorIdentity(process.cwd());
  // 1. Complete read-only preflight: root, private layout, base, branch, target, selection and any
  //    existing operation. Nothing is created unless every check passes.
  const resolved = resolveRoot(rootArg(args, donor), donor);
  if (resolved.exists) assertPrivateLayout(resolved.root);
  const pre = { root: resolved.root, store: resolved.store, identity: resolved.identity };
  const base = resolveBase(donor, args.base ?? 'HEAD');
  const branch = validateBranch(null, args.branch ?? `light/${slug}`);
  const requested = canonicalPath(args.path ?? path.join(resolved.root, 'trees', slug)).canonical;
  // Full normalized options: a resume must repeat exactly the same request, install choice included.
  const options = {
    kind, slug, title: title ?? null, subjectClass: kind === 'new' ? (subjectClass ?? 'object') : null, base, branch,
    path: args.path ? requested : null, install: args.install, deps: args.deps ? canonicalPath(args.deps).canonical : null,
  };
  const fingerprint = sha256(JSON.stringify(options));
  if (args.resume) {
    const prior = resolved.exists ? readOp(pre, slug) : null;
    if (!prior || prior.operation !== args.resume) fail('resume-mismatch', `no operation ${args.resume} for ${slug}`);
    if (prior.fingerprint !== fingerprint) fail('resume-mismatch', 'resume inputs differ from the interrupted operation (npm run light -- list prints the exact command)');
  }
  const plan = args.resume ? null : planSelection(kind, slug, donor, base, args);
  if (!args.resume) {
    const prior = resolved.exists ? readOp(pre, slug) : null;
    if (prior && !terminal.has(prior.phase)) fail('slug-in-use', `${slug} already has operation ${prior.operation} in phase ${prior.phase} at ${prior.target}. Use --resume ${prior.operation}, npm run light -- remove ${slug}, or npm run light -- list.`);
    validateTarget(pre, donor, requested);
    assertBranchFree(pre, branch);
  }
  const operation = args.resume ?? randomUUID();
  // 2. Only now publish the namespace and take the operation-bound reservations.
  const ctx = openRoot(rootArg(args, donor), donor);
  const takeover = args.resume ? { operation } : null;
  const release = acquire(ctx.root, `slug-${slug}`, operation, { takeover });
  const held = [];
  try {
    let op = readOp(ctx, slug);
    const target = args.resume ? op?.target : requested;
    // Canonical target and branch reservations: the same keys for default and explicit values,
    // case-folded, taken in a fixed order by every contender and by recovery.
    for (const key of [`target-${sha256(String(target).toLowerCase()).slice(0, 16)}`, `branch-${sha256(branch.toLowerCase()).slice(0, 16)}`].sort()) {
      held.push(acquire(ctx.root, key, operation, { takeover }));
    }
    if (args.resume) {
      if (!op || op.operation !== args.resume || op.fingerprint !== fingerprint) fail('resume-mismatch', 'operation changed while waiting for its lock');
      if (op.base !== base || op.branch !== branch || op.target !== target) fail('resume-mismatch', 'recorded base/branch/target differ from this invocation');
      if (op.phase === 'ready') {
        verifyOwnedWorktree(ctx, op);
        log(`light: ${slug} is already ready at ${op.target}`);
        return op;
      }
      if (!['reserved', 'registered', 'materialized', 'scaffolded'].includes(op.phase)) fail('resume-mismatch', `${slug} is in phase ${op.phase}; npm run light -- list prints its recovery`);
      if (op.phase !== 'reserved') {
        verifyOwnedWorktree(ctx, op);
        const tip = branchTip(ctx, op.branch);
        if (tip !== op.base) fail('resume-unsafe', `branch ${op.branch} is at ${tip}, not the recorded base ${op.base}; inspect ${op.target}`);
      }
      if (['materialized', 'scaffolded'].includes(op.phase)) verifyExpected(ctx, op);
    } else {
      // Re-check everything under the reservations (another creator may have won meanwhile).
      if (op && !terminal.has(op.phase)) fail('slug-in-use', `${slug} already has operation ${op.operation} in phase ${op.phase} at ${op.target}. Use --resume ${op.operation} or npm run light -- remove ${slug}.`);
      validateTarget(ctx, donor, target);
      assertBranchFree(ctx, branch);
      const store = ensureStore(ctx, donor, base);
      assertBranchFree(ctx, branch);
      if (op) archiveOp(ctx, op);
      op = {
        schemaVersion: 3, operation, kind, slug, id: slug, title: title ?? null, subjectClass: options.subjectClass ?? 'object', options,
        base, branch, target, paths: plan.paths, extraFiles: plan.extraFiles, descriptorSource: plan.descriptorSource,
        fingerprint, store: ctx.store, storeStats: store, expected: plan.expected, createdAt: new Date().toISOString(),
      };
      journal(ctx, op, 'reserved');
    }
    createWorktree(ctx, op);
    if (op.phase === 'materialized') {
      verifyExpected(ctx, op);
      if (kind === 'new') {
        const result = spawnSync(process.execPath, ['scripts/new-showcase.mjs', slug, ...(title ? [title] : []), op.subjectClass], { cwd: op.target, env: gitEnv(), encoding: 'utf8' });
        if (result.status !== 0) fail('scaffold-failed', `pinned scaffold failed: ${result.stderr || result.stdout}`);
      }
      journal(ctx, op, 'scaffolded');
    }
    if (op.phase === 'scaffolded') {
      if (kind === 'new') {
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
    return op;
  } finally { for (const free of held.reverse()) free(); release(); }
}

function list(args) {
  const donor = donorIdentity(process.cwd());
  const resolved = resolveRoot(rootArg(args, donor), donor); // write-free
  if (!resolved.exists) { log(`light: no light root at ${resolved.root} (nothing created)`); return 0; }
  const ctx = { root: resolved.root, store: resolved.store, identity: resolved.identity };
  const records = [];
  for (const dir of [path.join(ctx.root, 'ops'), path.join(ctx.root, 'ops', 'history')]) {
    if (!existsSync(dir)) continue;
    for (const entry of readdirSync(dir, { withFileTypes: true }).filter((item) => item.isFile() && item.name.endsWith('.json')).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      records.push(readJsonFile(path.join(dir, entry.name)));
    }
  }
  if (!records.length) log(`light: no workspaces under ${ctx.root}`);
  const q = JSON.stringify;
  for (const op of records) {
    const tip = existsSync(ctx.store) ? branchTip(ctx, op.branch) : null;
    const r = op.retirement;
    let hint;
    if (op.phase === 'ready') hint = `cd ${q(op.target)}`;
    else if (op.phase === 'retiring') {
      const where = lstatSync(r.tree, { throwIfNoEntry: false }) ? `tree already retained at ${r.tree}` : `tree still at ${r.from}, destination ${r.tree} recorded`;
      hint = `retirement paused (${where}; nothing deleted). Continue: npm run light -- remove ${op.slug} --root ${q(ctx.root)}`;
    } else if (op.phase === 'retired') {
      hint = `workspace retained at ${q(r.tree)} (registered on ${op.branch}); generated data ${r.generated && existsSync(r.generated) ? `retained at ${q(r.generated)}` : 'absent'}. Restore: npm run light -- restore ${op.slug} --root ${q(ctx.root)}`;
    } else if (op.phase === 'restoring') hint = `restore paused; continue: npm run light -- restore ${op.slug} --root ${q(ctx.root)}`;
    else if (op.phase === 'removed') hint = `branch kept: git --git-dir ${q(ctx.store)} log ${op.branch}${op.retired ? `; generated data retained at ${op.retired}` : ''}`;
    else hint = `interrupted: ${resumeCommand(ctx, op)}`;
    log(`${op.slug}\t${op.phase}\t${op.target}\tgitdir ${op.gitdir ?? '-'}\t${op.branch}@${tip?.slice(0, 12) ?? '-'}\tbase ${op.base}\toperation ${op.operation}\t${hint}`);
  }
  return records.length;
}

/** Existing root for a lifecycle command on one slug (never creates anything). */
function existingRoot(args, donor) {
  const resolved = resolveRoot(rootArg(args, donor), donor);
  if (!resolved.exists) fail('unknown-workspace', `no light root at ${resolved.root}`);
  assertPrivateLayout(resolved.root);
  return { root: resolved.root, store: resolved.store, identity: resolved.identity };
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
  // A lease left by a process proven gone may be recovered for the same operation only.
  const takeover = { operation: first.operation };
  const release = acquire(ctx.root, `slug-${slug}`, first.operation, { takeover });
  const held = [];
  try {
    const op = readOp(ctx, slug);
    if (!op || op.operation !== first.operation) fail('operation-changed', `${slug} changed while waiting; nothing was changed`);
    if (op.phase === 'retired') fail('already-retired', `${slug} is already retired; its workspace is retained at ${op.retirement.tree}. Restore it with npm run light -- restore ${slug}.`);
    if (!['ready', 'retiring'].includes(op.phase)) fail('not-ready', `${slug} is in phase ${op.phase}; inspect ${op.target} and resume it (npm run light -- list prints the exact command)`);
    // Generated storage, sync, builds and running servers hold these leases while they work.
    held.push(acquire(ctx.root, `gen-${slug}`, op.operation, { takeover }));
    held.push(acquire(ctx.root, `serve-${slug}`, op.operation, { takeover }));
    hook('retire-leased', { op });
    if (op.phase === 'ready') {
      assertRetirable(ctx, op);
      const plan = {
        from: op.target, tree: retainedTreePath(ctx, op), generated: path.join(ctx.root, 'retired', `${slug}-gen-${op.operation}-${randomUUID().slice(0, 8)}`),
        gitdir: op.gitdir, branch: op.branch, tip: branchTip(ctx, op.branch), startedAt: new Date().toISOString(),
        recovery: `npm run light -- restore ${slug} --root ${JSON.stringify(ctx.root)}`,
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

/** Reverse of retirement: move the retained registered tree back to its original path. */
async function restore(args) {
  const slug = validateSlug(args._[1]);
  const donor = donorIdentity(process.cwd());
  const ctx = existingRoot(args, donor);
  const first = readOp(ctx, slug);
  if (!first) fail('unknown-workspace', `no light workspace named ${slug}`);
  const takeover = { operation: first.operation };
  const release = acquire(ctx.root, `slug-${slug}`, first.operation, { takeover });
  try {
    const op = readOp(ctx, slug);
    if (!op || op.operation !== first.operation) fail('operation-changed', `${slug} changed while waiting; nothing was changed`);
    if (!['retired', 'restoring'].includes(op.phase)) fail('not-retired', `${slug} is in phase ${op.phase}; only a retired workspace can be restored`);
    const { from, tree, generated } = op.retirement;
    if (op.phase === 'retired') {
      verifyRetained(ctx, op, tree);
      validateTarget(ctx, donor, from);
      journal(ctx, op, 'restoring');
    }
    const fromThere = Boolean(lstatSync(from, { throwIfNoEntry: false }));
    const treeThere = Boolean(lstatSync(tree, { throwIfNoEntry: false }));
    if (treeThere && !fromThere) git(['--git-dir', ctx.store, 'worktree', 'move', tree, from]);
    else if (!(fromThere && !treeThere)) fail('restore-ambiguous', `${slug}: ${fromThere ? 'both' : 'neither'} ${from} and ${tree} exist; nothing was changed`);
    verifyOwnedWorktree(ctx, { ...op, target: from });
    journal(ctx, op, 'ready', { target: from, retirement: null, restoredFrom: tree });
    log(`light: restored ${slug} at ${from} (branch ${op.branch} at ${branchTip(ctx, op.branch)})${generated ? `; generated data stays retained at ${generated}` : ''}`);
    return op;
  } finally { release(); }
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
async function prepare(ctx, op, deps, tools, { live = [] } = {}) {
  const projection = await import('./projection.mjs');
  const tsconfig = pinnedTsconfig(ctx, op);
  const synced = projection.sync(ctx, op, tools.ts, deps, { identity: { tsconfig: tsconfig.sha256 }, live });
  // Hold the returned token: never re-read the shared current pointer.
  const raw = projection.loadGeneration(ctx, op.slug, synced.generation);
  const { context } = await import('./vite.mjs');
  return { synced, gen: context(raw, tools), tsconfig, publish: () => projection.publishCurrent(ctx, op.slug, synced.generation) };
}

function reportSync(synced) {
  if (synced.quarantined) log(`light: existing generation did not match its manifest; quarantined at ${synced.quarantined} and rebuilt`);
  log(`light: generation ${synced.generation} (${Object.keys(synced.manifest.serve).length} served files, ${Object.keys(synced.manifest.assets).length} assets)${synced.dirty.length ? `; dirty: ${synced.dirty.join(', ')}` : ''}`);
}

/**
 * Export destinations are planned before any write: never inside the donor, any of its
 * registered worktrees or admin dirs, any registration of the private store, this workspace,
 * or the private light root. Unresolvable ownership is a refusal.
 */
export function validateOutput(ctx, op, outArg) {
  const { canonical } = canonicalPath(outArg);
  const donorCommonDir = ctx.identity.donorCommonDir;
  if (!donorCommonDir || !existsSync(donorCommonDir)) fail('output-ownership', `cannot inventory the donor clone (${donorCommonDir}); refusing to write ${canonical}`);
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
  const deps = requireDeps(rawDeps, ctx, seen);
  // Plan the export destination before any write (including the generation).
  const outDir = command === 'export' && args.out ? validateOutput(ctx, seen, args.out) : null;
  const vite = await import('./vite.mjs');
  const tools = await vite.loadTools(deps.dir);
  if (command === 'dev') return serveDev(ctx, seen, deps, tools, args);
  const { typecheck } = await import('./typecheck.mjs');
  let lease = acquire(ctx.root, `gen-${seen.slug}`, seen.operation, { waitMs: 600_000, releaseOnExit: true });
  try {
    const op = currentOp(ctx, seen);
    const { synced, gen, tsconfig, publish } = await prepare(ctx, op, deps, tools);
    reportSync(synced);
    if (command === 'sync') { publish(); return; }
    if (['typecheck', 'build', 'preview'].includes(command)) {
      const result = typecheck(gen, tsconfig.config);
      log(`light: typecheck ok (${result.project.length} selected files, ${result.declarations} declaration files)`);
      if (command === 'typecheck') return;
    }
    if (command === 'build' || command === 'preview') {
      const manifest = await vite.buildSelected(gen);
      if (manifest.quarantined) log(`light: previous build output did not verify; quarantined at ${manifest.quarantined}`);
      log(`light: built ${gen.out} (${Object.keys(manifest.files).length} files, ${manifest.modules.length} modules, zip ${manifest.zip.sha256.slice(0, 16)} ${manifest.zip.bytes} B)${manifest.reused ? ' (verified existing build reused)' : ''}`);
      if (command === 'build') { publish(); return; }
      const serveLease = acquire(ctx.root, `serve-${op.slug}`, op.operation, { takeover: { operation: op.operation }, releaseOnExit: true });
      let server;
      try { server = await vite.startPreview(gen, { port: await vite.freePort(Number(args.port ?? 0)) }); } catch (error) { serveLease(); throw error; }
      publish();
      lease(); lease = null; // the serve lease keeps removal away while the immutable build is served
      log(`light: preview ${server.origin}/demo/${op.id}/  generation ${gen.generation}  (Ctrl+C to stop)`);
      const stop = async () => { try { await server.close(); } finally { serveLease(); process.exit(0); } };
      process.on('SIGINT', stop); process.on('SIGTERM', stop);
      return;
    }
    if (command === 'export') {
      const { exportZip } = await import('./export.mjs');
      const result = await exportZip(gen, outDir ?? path.join(path.dirname(path.dirname(gen.dir)), 'export', gen.generation), { reuseIdentical: !outDir });
      publish();
      log(`light: exported ${result.file} sha256 ${result.sha256} ${result.bytes} B${result.reused ? ' (identical existing file verified)' : ''}`);
      return;
    }
    fail('usage', `unknown command ${command}`);
  } finally { if (lease) lease(); }
}

/**
 * Dev serving transaction. One stable public loopback listener (the front) forwards to the live
 * backend. For every change: under the gen lease re-read the operation and materialize a candidate
 * generation; then gate it (pinned-config typecheck, a fresh backend that prewarms the verified
 * optimizer graph and listens on its own loopback port, the exact route, every selected module
 * compiled, the generation's ZIP). Only then switch the front, publish current.json and close the
 * old backend. Any failure closes the candidate and keeps the old backend, pointer and ZIP live.
 */
async function serveDev(ctx, seen, deps, tools, args) {
  const vite = await import('./vite.mjs');
  const { typecheck } = await import('./typecheck.mjs');
  const serveLease = acquire(ctx.root, `serve-${seen.slug}`, seen.operation, { takeover: { operation: seen.operation }, releaseOnExit: true });
  let front;
  let live = null;
  const candidate = async () => {
    const lease = acquire(ctx.root, `gen-${seen.slug}`, seen.operation, { waitMs: 600_000, releaseOnExit: true });
    let prepared;
    try {
      currentOp(ctx, seen);
      prepared = await prepare(ctx, readOp(ctx, seen.slug), deps, tools, { live: live ? [live.generation] : [] });
    } finally { lease(); }
    if (live && prepared.synced.generation === live.generation) return null;
    typecheck(prepared.gen, prepared.tsconfig.config);
    hook('dev-candidate', { generation: prepared.synced.generation, live: live?.generation ?? null });
    const backend = await vite.startDev(prepared.gen, { port: 0, clientPort: front.port });
    try { await vite.probe(backend, prepared.gen); } catch (error) { await backend.close(); throw error; }
    return { generation: prepared.synced.generation, gen: prepared.gen, backend, publish: prepared.publish };
  };
  const adopt = (next) => {
    front.switchTo(next.backend);
    const previous = live;
    live = next;
    const lease = acquire(ctx.root, `gen-${seen.slug}`, seen.operation, { waitMs: 600_000, releaseOnExit: true });
    try { next.publish(); } finally { lease(); }
    return previous ? previous.backend.close() : undefined;
  };
  try {
    front = await vite.startFront(Number(args.port ?? 0));
    const first = await candidate();
    await adopt(first);
  } catch (error) {
    if (front) await front.close();
    serveLease();
    throw error;
  }
  const watched = new Set();
  const refreshWatch = () => {
    // Watch exactly what the adopted generation was derived from (selection can change with edits).
    watched.clear();
    const d = live.gen.manifest.descriptor;
    for (const name of [...seen.paths, ...(seen.extraFiles ?? []), ...(d.runtimeFiles ?? []), ...(d.runtimeAssets ?? []), ...(d.editableInputs ?? [])]) watched.add(name);
  };
  refreshWatch();
  let timer = null; let running = Promise.resolve();
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      running = running.then(async () => {
        try {
          const next = await candidate();
          if (!next) return;
          await adopt(next);
          refreshWatch();
          log(`light: adopted validated generation ${next.generation}; reload the page`);
        } catch (error) {
          console.error(`light: candidate rejected (${error.code ?? 'error'}): ${error.message}; still serving last good generation ${live.generation}`);
        }
      });
    }, 150);
  };
  // Watch before announcing the URL, so no edit made after the announcement can be missed.
  watch(seen.target, { recursive: true }, (_event, name) => {
    if (!name) return;
    const rel = name.split(path.sep).join('/');
    if (!watched.has(rel) && !rel.startsWith(`src/demos/${seen.id}/`) && !rel.startsWith('public/')) return;
    schedule();
  });
  // One reconcile pass after the watcher exists: catches edits between the initial sync and now.
  schedule();
  log(`light: dev ${front.origin}/demo/${seen.id}/  generation ${live.generation}  (Ctrl+C to stop)`);
  const stop = async () => {
    try { await live.backend.close(); await front.close(); } finally { serveLease(); process.exit(0); }
  };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
}

export async function main(argv) {
  const args = parseArgs(argv);
  const command = args._[0];
  switch (command) {
    case 'new': return create('new', args);
    case 'open': return create('open', args);
    case 'list': return list(args);
    case 'remove': return remove(args);
    case 'restore': return restore(args);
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
