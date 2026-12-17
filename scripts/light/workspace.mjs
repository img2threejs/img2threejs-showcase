#!/usr/bin/env node
// Light showcase workspace: one selected demo in a sparse private worktree.
//
//   npm run light -- new <slug> "<Title>" [object|character]   scaffold a new demo
//   npm run light -- open <id>                                 edit one existing demo
//   npm run light -- list | remove <slug>
// Inside a light workspace:
//   npm run light:sync | light:dev | light:build | light:preview | light:export [-- --out <dir>]
//
// Options: --root <dir> --base <ref> --path <dir> --branch <name> --no-install --resume <operationId>
//          --deps <dir> (use an existing node_modules parent instead of the private install) --port <n>
// Built-in modules only until dependencies are installed. Never writes to the donor clone.
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, watch, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LightError, describe, fail, here, loadTypeScript, readJson, sha256, sparsePaths, toolRoot,
} from './selection.mjs';
import {
  acquire, branchTip, canonicalPath, createWorktree, defaultRoot, dirtyEntries, donorIdentity, donorOwnedPaths, ensureStore, git,
  inside, journal, openRoot, readJsonFile, readOp, removeWorktree, resolveBase, resolveRoot, treeIO, validateBranch, validateSlug,
  validateTarget, verifyOwnedWorktree, writeJsonAtomic, gitEnv,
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
export function installDeps(ctx, sourceDir) {
  const pkg = JSON.parse(readFileSync(path.join(sourceDir, 'package.json'), 'utf8'));
  const lock = JSON.parse(readFileSync(path.join(sourceDir, 'package-lock.json'), 'utf8'));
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
    const rc = (name) => { const file = path.join(ctx.root, 'deps', name); if (!existsSync(file)) writeFileSync(file, ''); return file; };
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
  const ops = readdirSync(path.join(root, 'ops')).filter((name) => name.endsWith('.json')).map((name) => readJsonFile(path.join(root, 'ops', name)));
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
  const lock = JSON.parse(git(['--git-dir', ctx.store, 'show', `${op.base}:package-lock.json`]).toString());
  for (const name of selectedClosure()) {
    const want = lock.packages?.[`node_modules/${name}`]?.version;
    if (!want) fail('deps-mismatch', `${name} is not in the pinned lockfile at ${op.base.slice(0, 12)}`);
    let have = null;
    try { have = JSON.parse(readFileSync(path.join(nm, name, 'package.json'), 'utf8')).version; } catch { /* missing */ }
    if (have !== want) fail('deps-mismatch', `${path.join(nm, name)} is ${have ?? 'missing'}, the pinned lockfile requires ${want}; run npm run light -- install (or point --deps at a matching install)`);
  }
  return depsDir;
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

function tryTypeScript(roots) {
  try { return loadTypeScript(roots); } catch (error) {
    if (error instanceof LightError && error.code === 'prerequisite-typescript') return null;
    throw error;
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
    const pinned = table.entries[slug];
    const ts = tryTypeScript([donor.cwd, toolRoot, ...(args.deps ? [path.resolve(args.deps)] : [])]);
    if (ts) {
      descriptor = describe(ts, io, slug);
      descriptorSource = 'ast';
      if (descriptor.status === 'eligible' && pinned?.preinstall) {
        const own = descriptor.runtimeFiles.filter((name) => !framework.host['three:ordinary'].includes(name));
        if (JSON.stringify(own) !== JSON.stringify(pinned.preinstall.runtimeFiles) || JSON.stringify(descriptor.runtimeAssets) !== JSON.stringify(pinned.preinstall.runtimeAssets)) {
          fail('descriptor-mismatch', `${slug}: AST-derived selection differs from the pinned pre-install selection in eligibility.json at ${base.slice(0, 12)}`);
        }
      }
    } else {
      if (!pinned) fail('unknown-id', `no catalog entry or family descriptor named ${slug}`);
      if (pinned.status !== 'eligible') fail(pinned.reasonCode, `${slug} cannot be opened in a light workspace yet (${pinned.kind}: ${pinned.reasonCode}). ${pinned.diagnostic}`);
      if (!pinned.preinstall) fail('prerequisite-typescript', `${slug} has no pinned pre-install selection; install dependencies first (npm ci) and retry`);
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

async function create(kind, args) {
  const [rawSlug, title, subjectClass] = args._.slice(1);
  const slug = validateSlug(rawSlug);
  if (kind === 'new' && subjectClass && !['object', 'character'].includes(subjectClass)) fail('usage', 'subject class must be object or character');
  const donor = donorIdentity(process.cwd());
  // 1. Write-free validation: root, base, branch, target and the pinned selection.
  const resolved = resolveRoot(rootArg(args, donor), donor);
  const base = resolveBase(donor, args.base ?? 'HEAD');
  const branch = validateBranch(null, args.branch ?? `light/${slug}`);
  const fingerprint = sha256(JSON.stringify({ kind, slug, title: title ?? null, subjectClass: subjectClass ?? null, base, branch, path: args.path ?? null }));
  const plan = args.resume ? null : planSelection(kind, slug, donor, base, args);
  const requested = canonicalPath(args.path ?? path.join(resolved.root, 'trees', slug)).canonical;
  // 2. Only now create the namespace (exclusive) and take the reservations.
  const ctx = openRoot(rootArg(args, donor), donor);
  if (args.resume) {
    const prior = readOp(ctx, slug);
    if (!prior || prior.operation !== args.resume) fail('resume-mismatch', `no operation ${args.resume} for ${slug}`);
    if (prior.fingerprint !== fingerprint) fail('resume-mismatch', 'resume inputs differ from the interrupted operation');
  }
  const takeover = Boolean(args.resume);
  const release = acquire(ctx.root, `slug-${slug}`, `${kind} ${slug}`, { takeover });
  const held = [];
  try {
    let op = readOp(ctx, slug);
    const target = args.resume ? op.target : requested;
    // Canonical target and branch reservations: the same keys for default and explicit values,
    // case-folded, taken in a fixed order by every contender and by recovery.
    for (const key of [`target-${sha256(target.toLowerCase()).slice(0, 16)}`, `branch-${sha256(branch.toLowerCase()).slice(0, 16)}`].sort()) {
      held.push(acquire(ctx.root, key, `${kind} ${slug}`, { takeover }));
    }
    if (args.resume) {
      if (!op || op.operation !== args.resume || op.fingerprint !== fingerprint) fail('resume-mismatch', 'operation changed while waiting for its lock');
      if (op.base !== base || op.branch !== branch || op.target !== target) fail('resume-mismatch', 'recorded base/branch/target differ from this invocation');
      if (op.phase === 'ready') { log(`light: ${slug} is already ready at ${op.target}`); return op; }
      if (op.phase !== 'reserved') verifyOwnedWorktree(ctx, op);
      const tip = branchTip(ctx, op.branch);
      if (op.phase !== 'reserved' && tip !== op.base) fail('resume-unsafe', `branch ${op.branch} is at ${tip}, not the recorded base ${op.base}; inspect ${op.target}`);
    } else {
      if (op && op.phase !== 'removed') fail('slug-in-use', `${slug} already has operation ${op.operation} in phase ${op.phase} at ${op.target}. Use --resume ${op.operation} or npm run light -- remove ${slug}.`);
      validateTarget(ctx, donor, target);
      if (branchTip(ctx, branch)) fail('branch-exists', `branch ${branch} already exists in the private store ${ctx.store}; choose --branch or remove its workspace`);
      const store = ensureStore(ctx, donor, base);
      if (branchTip(ctx, branch)) fail('branch-exists', `branch ${branch} already exists in the private store`);
      op = {
        schemaVersion: 2, operation: randomUUID(), kind, slug, id: slug, title: title ?? null, subjectClass: subjectClass ?? 'object',
        base, branch, target, paths: plan.paths, extraFiles: plan.extraFiles, descriptorSource: plan.descriptorSource,
        fingerprint, store: ctx.store, storeStats: store, expected: plan.expected, createdAt: new Date().toISOString(),
      };
      journal(ctx, op, 'reserved');
    }
    createWorktree(ctx, op);
    if (op.phase === 'materialized' && kind === 'new') {
      const before = dirtyEntries(op.target);
      if (before.length) fail('resume-unsafe', `materialized workspace changed before scaffolding: ${before[0]}`);
      const result = spawnSync(process.execPath, ['scripts/new-showcase.mjs', slug, ...(title ? [title] : []), op.subjectClass], { cwd: op.target, env: gitEnv(), encoding: 'utf8' });
      if (result.status !== 0) fail('scaffold-failed', `pinned scaffold failed: ${result.stderr || result.stdout}`);
      journal(ctx, op, 'scaffolded');
    } else if (op.phase === 'materialized') journal(ctx, op, 'scaffolded');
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
      if (args.install) op.depsDir = args.deps ? path.resolve(args.deps) : installDeps(ctx, op.target);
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
  const opsDir = path.join(ctx.root, 'ops');
  const ops = existsSync(opsDir) ? readdirSync(opsDir).filter((name) => name.endsWith('.json')).sort() : [];
  if (!ops.length) log(`light: no workspaces under ${ctx.root}`);
  const q = JSON.stringify;
  for (const name of ops) {
    const op = readJsonFile(path.join(opsDir, name));
    const tip = existsSync(ctx.store) ? branchTip(ctx, op.branch) : null;
    const resume = ['npm run light --', op.kind, op.slug, ...(op.title ? [q(op.title)] : []), ...(op.kind === 'new' ? [op.subjectClass] : []),
      '--root', q(ctx.root), '--base', op.base, ...(op.branch !== `light/${op.slug}` ? ['--branch', q(op.branch)] : []),
      ...(op.target !== path.join(ctx.root, 'trees', op.slug) ? ['--path', q(op.target)] : []), '--resume', op.operation].join(' ');
    const hint = op.phase === 'ready' ? `cd ${q(op.target)}` : op.phase === 'removed' ? `branch kept: git --git-dir ${q(ctx.store)} log ${op.branch}${op.retired ? `; generated data retained at ${op.retired}` : ''}`
      : `interrupted: ${resume}`;
    log(`${op.slug}\t${op.phase}\t${op.target}\tgitdir ${op.gitdir ?? '-'}\t${op.branch}@${tip?.slice(0, 12) ?? '-'}\tbase ${op.base}\t${hint}`);
  }
  return ops.length;
}

async function remove(args) {
  const slug = validateSlug(args._[1]);
  const donor = donorIdentity(process.cwd());
  const resolved = resolveRoot(rootArg(args, donor), donor);
  if (!resolved.exists) fail('unknown-workspace', `no light root at ${resolved.root}`);
  const ctx = { root: resolved.root, store: resolved.store, identity: resolved.identity };
  const release = acquire(ctx.root, `slug-${slug}`, `remove ${slug}`);
  const held = [];
  try {
    const op = readOp(ctx, slug);
    if (!op) fail('unknown-workspace', `no light workspace named ${slug}`);
    if (!['ready', 'removing'].includes(op.phase)) fail('not-ready', `${slug} is in phase ${op.phase}; inspect ${op.target} and resume it (npm run light -- list prints the exact command)`);
    // Generated storage, sync and running servers share these locks with removal.
    held.push(acquire(ctx.root, `gen-${slug}`, `remove ${slug}`));
    held.push(acquire(ctx.root, `serve-${slug}`, `remove ${slug}`, { takeover: true }));
    const { retireGenerated } = await import('./projection.mjs');
    let tip;
    if (existsSync(op.target)) {
      try { tip = removeWorktree(ctx, op, { beforeRemove: () => journal(ctx, op, 'removing') }); } catch (error) {
        // Restored in place: the workspace is usable again.
        if (op.phase === 'removing' && error.code === 'dirty' && existsSync(op.target)) journal(ctx, op, 'ready');
        throw error;
      }
    }
    else if (op.phase === 'removing') tip = branchTip(ctx, op.branch);
    else fail('resume-unsafe', `${op.target} is missing although ${slug} is ready; inspect before removing`);
    const generated = retireGenerated(ctx, op);
    journal(ctx, op, 'removed', { tip, retired: generated.path ?? null });
    log(`light: removed ${op.target}; branch ${op.branch} kept at ${tip}; generated data ${generated.message}`);
    return op;
  } finally { for (const free of held.reverse()) free(); release(); }
}

// ---------------------------------------------------------------- in-workspace commands

/** Sync under the generation lock and return the exact validated generation token's context. */
async function withGeneration(ctx, op, depsDir, tools) {
  const projection = await import('./projection.mjs');
  const synced = projection.sync(ctx, op, tools.ts, depsDir);
  // Hold the returned token: never re-read the shared current pointer.
  const gen = projection.loadGeneration(ctx, op.slug, synced.generation);
  return { synced, gen };
}

function reportSync(synced) {
  if (synced.quarantined) log(`light: existing generation did not match its manifest; quarantined at ${synced.quarantined} and rebuilt`);
  log(`light: generation ${synced.generation} (${Object.keys(synced.manifest.serve).length} served files, ${Object.keys(synced.manifest.assets).length} assets)${synced.dirty.length ? `; dirty: ${synced.dirty.join(', ')}` : ''}`);
}

/**
 * Export destinations are planned before any write: never inside the donor, any of its
 * registered worktrees or admin dirs, this workspace, or the private light root.
 */
export function validateOutput(ctx, op, outArg) {
  const { canonical } = canonicalPath(outArg);
  const donorCommonDir = ctx.identity.donorCommonDir;
  const owned = [ctx.root, op.target];
  if (donorCommonDir && existsSync(donorCommonDir)) {
    const top = path.basename(donorCommonDir) === '.git' ? path.dirname(donorCommonDir) : donorCommonDir;
    owned.push(...donorOwnedPaths({ commonDir: donorCommonDir, mainTop: top }));
  }
  for (const item of owned) {
    if (inside(canonical, item) || inside(item, canonical)) fail('output-overlap', `export destination ${canonical} overlaps owner/tool path ${item}; choose a separate directory`);
  }
  return canonical;
}

async function inWorkspace(command, args) {
  if (command === 'install') {
    const { ctx, op } = workspaceContext(args);
    const release = acquire(ctx.root, `slug-${op.slug}`, `install ${op.slug}`);
    try {
      op.depsDir = args.deps ? path.resolve(args.deps) : installDeps(ctx, op.target);
      writeJsonAtomic(path.join(ctx.root, 'ops', `${op.slug}.json`), op);
    } finally { release(); }
    log(`light: dependencies ready at ${op.depsDir}`);
    return;
  }
  const { ctx, op, depsDir: rawDeps } = workspaceContext(args);
  const depsDir = requireDeps(rawDeps, ctx, op);
  // Plan the export destination before any write (including the generation).
  const outDir = command === 'export' && args.out ? validateOutput(ctx, op, args.out) : null;
  const { loadTools, context } = await import('./vite.mjs');
  const tools = await loadTools(depsDir);
  const { synced, gen: raw } = await withGeneration(ctx, op, depsDir, tools);
  reportSync(synced);
  if (command === 'sync') return;
  const gen = context(raw, tools);
  const { typecheck } = await import('./typecheck.mjs');
  if (command === 'typecheck' || command === 'build') {
    const result = typecheck(gen, path.join(op.target, 'tsconfig.json'));
    log(`light: typecheck ok (${result.project.length} selected files, ${result.declarations} declaration files)`);
    if (command === 'typecheck') return;
  }
  const vite = await import('./vite.mjs');
  if (command === 'build') {
    const manifest = await vite.buildSelected(gen);
    if (manifest.quarantined) log(`light: previous build output did not verify; quarantined at ${manifest.quarantined}`);
    log(`light: built ${gen.out} (${Object.keys(manifest.files).length} files, ${manifest.modules.length} modules, zip ${manifest.zip.sha256.slice(0, 16)} ${manifest.zip.bytes} B)${manifest.reused ? ' (verified existing build reused)' : ''}`);
  } else if (command === 'export') {
    const { exportZip } = await import('./export.mjs');
    const result = await exportZip(gen, outDir ?? path.join(path.dirname(path.dirname(gen.dir)), 'export', gen.generation), { reuseIdentical: !outDir });
    log(`light: exported ${result.file} sha256 ${result.sha256} ${result.bytes} B${result.reused ? ' (identical existing file verified)' : ''}`);
  } else if (command === 'dev' || command === 'preview') {
    const serveLock = acquire(ctx.root, `serve-${op.slug}`, `${command} ${op.slug}`, { takeover: true });
    if (command === 'preview') await vite.buildSelected(gen);
    const port = await vite.freePort(Number(args.port ?? 0));
    let server = command === 'dev' ? await vite.startDev(gen, { port }) : await vite.startPreview(gen, { port });
    if (command === 'dev') {
      // Watch before announcing the URL, so no edit made after the announcement can be missed.
      watchGenerations(op, gen, async (next) => {
        await server.close();
        server = await vite.startDev(next, { port });
        return server;
      }, { ctx, depsDir, tools, context });
    }
    log(`light: ${command} ${server.origin}/demo/${op.id}/  generation ${gen.generation}  (Ctrl+C to stop)`);
    const stop = async () => { try { await server.close(); } finally { serveLock(); process.exit(0); } };
    process.on('SIGINT', stop); process.on('SIGTERM', stop);
  } else fail('usage', `unknown command ${command}`);
}

/**
 * Dev only. A change to any selected input re-runs the full validated sync, which publishes a new
 * immutable generation (graph, manifest and ZIP rebuilt from the same planner). On success the dev
 * server switches to that exact token; on failure the last good generation keeps being served and
 * the error is reported. Nothing is ever written into a served generation.
 */
function watchGenerations(op, initial, swap, { ctx, depsDir, tools, context }) {
  const watched = new Set([...op.paths, ...(op.extraFiles ?? []), ...initial.manifest.descriptor.editableInputs]);
  let current = initial.generation;
  let timer = null; let running = Promise.resolve();
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      running = running.then(async () => {
        try {
          const { synced, gen } = await withGeneration(ctx, op, depsDir, tools);
          if (synced.generation === current) return;
          await swap(context(gen, tools));
          current = synced.generation;
          log(`light: adopted validated generation ${current}; reload the page`);
        } catch (error) {
          console.error(`light: sync failed (${error.code ?? 'error'}): ${error.message}; still serving last good generation ${current}`);
        }
      });
    }, 150);
  };
  watch(op.target, { recursive: true }, (_event, name) => {
    if (!name) return;
    const rel = name.split(path.sep).join('/');
    if (!watched.has(rel) && !rel.startsWith(`src/demos/${op.id}/`) && !rel.startsWith('public/')) return;
    schedule();
  });
  // One reconcile pass after the watcher exists: catches edits between the initial sync and now.
  schedule();
}

export async function main(argv) {
  const args = parseArgs(argv);
  const command = args._[0];
  switch (command) {
    case 'new': return create('new', args);
    case 'open': return create('open', args);
    case 'list': return list(args);
    case 'remove': return remove(args);
    case 'install': case 'sync': case 'dev': case 'build': case 'preview': case 'export': case 'typecheck':
      return inWorkspace(command, args);
    default:
      fail('usage', 'usage: npm run light -- new <slug> "<Title>" [object|character] | open <id> | list | remove <slug> | install | sync | dev | build | preview | export | typecheck');
  }
}

// Compare real paths: a symlinked invocation path (e.g. macOS /var -> /private/var) must still run.
if (process.argv[1] && realpathSync(path.resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url))) {
  main(process.argv.slice(2)).catch((error) => {
    if (error instanceof LightError) {
      console.error(`light: ${error.code}: ${error.message}`);
      process.exit(error.code === 'usage' ? 64 : 1);
    }
    console.error(error);
    process.exit(1);
  });
}

export { here };
