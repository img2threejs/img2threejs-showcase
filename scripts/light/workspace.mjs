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
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, watch, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LightError, describe, fail, here, loadTypeScript, readJson, sha256, sparsePaths, toolRoot,
} from './selection.mjs';
import {
  acquire, branchTip, createWorktree, defaultRoot, dirtyEntries, donorIdentity, ensureStore, git, journal,
  openRoot, readJsonFile, readOp, removeWorktree, resolveBase, treeIO, validateBranch, validateSlug,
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
  if (existsSync(path.join(depsDir, 'ready.json'))) return depsDir;
  const release = acquire(ctx.root, `deps-${key}`, 'npm ci', { waitMs: 600_000 });
  try {
    if (existsSync(path.join(depsDir, 'ready.json'))) return depsDir;
    const temp = path.join(ctx.root, 'deps', `.pending-${key}-${randomUUID()}`);
    mkdirSync(temp);
    writeFileSync(path.join(temp, 'package.json'), JSON.stringify(slim, null, 2) + '\n');
    writeFileSync(path.join(temp, 'package-lock.json'), JSON.stringify(slimLock, null, 2) + '\n');
    log(`light: installing dependencies into ${depsDir} (npm ci --ignore-scripts)`);
    const result = spawnSync('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund', '--workspaces=false'], { cwd: temp, stdio: 'inherit' });
    if (result.status !== 0) fail('install-failed', `npm ci failed in ${temp}; it is retained for inspection`);
    writeFileSync(path.join(temp, 'ready.json'), JSON.stringify({ key, at: new Date().toISOString() }) + '\n');
    renameSync(temp, depsDir);
    return depsDir;
  } finally { release(); }
}

// ---------------------------------------------------------------- context discovery

function donorContext(args) {
  const donor = donorIdentity(process.cwd());
  const ctx = openRoot(args.root ?? process.env.IMG2_LIGHT_ROOT ?? defaultRoot(donor), donor);
  return { donor, ctx };
}

/** Inside a light worktree: find its private store, root and operation record. */
function workspaceContext(args) {
  const top = git(['rev-parse', '--path-format=absolute', '--show-toplevel', '--git-common-dir']).toString().trim().split('\n');
  const [target, common] = top;
  const root = path.dirname(common);
  if (path.basename(common) !== 'store.git' || !existsSync(path.join(root, 'namespace.json'))) {
    fail('not-light-workspace', `${target} is not a light workspace. Create one with: npm run light -- open <id>`);
  }
  const identity = readJsonFile(path.join(root, 'namespace.json'));
  const ctx = { root, store: common, identity };
  const ops = readdirSync(path.join(root, 'ops')).filter((name) => name.endsWith('.json')).map((name) => readJsonFile(path.join(root, 'ops', name)));
  const op = ops.find((item) => item.target === target && item.phase === 'ready');
  if (!op) fail('not-light-workspace', `no ready light operation for ${target}`);
  verifyOwnedWorktree(ctx, op);
  const depsDir = args.deps ? path.resolve(args.deps) : op.depsDir;
  if (!depsDir || !existsSync(path.join(depsDir, 'node_modules'))) fail('prerequisite-deps', 'dependencies are not installed: run `npm run light -- install` in this workspace');
  return { ctx, op, depsDir };
}

// ---------------------------------------------------------------- new / open

function toolFilesMatchBase(io) {
  const framework = readJson('framework.json');
  for (const name of framework.tooling.filter((item) => item.startsWith('scripts/light/'))) {
    const pinned = io.read(name);
    if (!pinned) fail('base-unsupported', `base has no ${name}; use a base that contains the light workspace tooling`);
    const running = readFileSync(path.join(toolRoot, name));
    if (!pinned.equals(running)) fail('bootstrap-mismatch', `running ${name} differs from the pinned base. Run the base's own bootstrap: git show <base>:scripts/light/workspace.mjs (see CONTRIBUTING.md)`);
  }
}

async function create(kind, args) {
  const [rawSlug, title, subjectClass] = args._.slice(1);
  const slug = validateSlug(rawSlug);
  if (kind === 'new' && subjectClass && !['object', 'character'].includes(subjectClass)) fail('usage', 'subject class must be object or character');
  const { donor, ctx } = donorContext(args);
  const base = resolveBase(donor, args.base ?? 'HEAD');
  const branch = validateBranch(ctx, args.branch ?? `light/${slug}`);
  const fingerprint = sha256(JSON.stringify({ kind, slug, title: title ?? null, subjectClass: subjectClass ?? null, base, branch, path: args.path ?? null }));
  if (args.resume) {
    const prior = readOp(ctx, slug);
    if (!prior || prior.operation !== args.resume) fail('resume-mismatch', `no operation ${args.resume} for ${slug}`);
    if (prior.fingerprint !== fingerprint) fail('resume-mismatch', 'resume inputs differ from the interrupted operation');
  }
  const takeover = Boolean(args.resume);
  const release = acquire(ctx.root, `slug-${slug}`, `${kind} ${slug}`, { takeover });
  let releaseBranch = () => {};
  try {
    if (args.branch) releaseBranch = acquire(ctx.root, `branch-${sha256(branch).slice(0, 16)}`, `${kind} ${slug}`, { takeover });
    let op = readOp(ctx, slug);
    if (args.resume) {
      if (!op || op.operation !== args.resume || op.fingerprint !== fingerprint) fail('resume-mismatch', 'operation changed while waiting for its lock');
      if (op.phase === 'ready') { log(`light: ${slug} is already ready at ${op.target}`); return op; }
    } else {
      if (op && op.phase !== 'removed') fail('slug-in-use', `${slug} already has operation ${op.operation} in phase ${op.phase} at ${op.target}. Use --resume ${op.operation} or npm run light -- remove ${slug}.`);
      const store = ensureStore(ctx, donor, base);
      const io = treeIO(ctx.store, base);
      toolFilesMatchBase(io);
      const ts = loadTypeScript([donor.cwd, toolRoot, ...(args.deps ? [path.resolve(args.deps)] : [])]);
      let descriptor; let extraDirs = [];
      if (kind === 'open') {
        descriptor = describe(ts, io, slug);
        if (descriptor.status !== 'eligible') fail(descriptor.reasonCode, `${slug} cannot be opened in a light workspace yet (${descriptor.kind}: ${descriptor.reasonCode}). ${descriptor.diagnostic}`);
      } else {
        const table = readJson('eligibility.json');
        if (table.entries[slug] || io.isFile(`src/demos/${slug}`) || [...io.read('src/demos/registry.ts').toString().matchAll(/id:\s*'([^']+)'/g)].some((m) => m[1] === slug)) {
          fail('slug-taken', `${slug} already names a showcase or family at ${base.slice(0, 12)}`);
        }
        const framework = readJson('framework.json');
        descriptor = { runtimeFiles: framework.host['three:ordinary'], runtimeAssets: [] };
        extraDirs = [`src/demos/${slug}`];
      }
      const target = validateTarget(ctx, donor, path.resolve(args.path ?? path.join(ctx.root, 'trees', slug)));
      const paths = sparsePaths(descriptor);
      for (const name of paths) if (!io.isFile(name)) fail('base-unsupported', `selected path ${name} is not a regular file at ${base}`);
      op = {
        schemaVersion: 1, operation: randomUUID(), kind, slug, id: slug, title: title ?? null, subjectClass: subjectClass ?? 'object',
        base, branch, target, paths, extraDirs, fingerprint, store: ctx.store, storeStats: store,
        expected: Object.fromEntries(paths.map((name) => [name, io.oid(name)])), createdAt: new Date().toISOString(),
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
        const pascal = slug.split('-').map((part) => part[0].toUpperCase() + part.slice(1)).join('');
        const changed = dirtyEntries(op.target).sort();
        const expected = [`?? src/demos/${slug}/create${pascal}Model.ts`, ' M src/demos/registry.ts'].sort();
        const ok = JSON.stringify(changed) === JSON.stringify(expected);
        if (!ok) fail('scaffold-unexpected', `scaffold changed ${JSON.stringify(changed)}, expected ${JSON.stringify(expected)}`);
      }
      if (args.install) op.depsDir = args.deps ? path.resolve(args.deps) : installDeps(ctx, op.target);
      journal(ctx, op, 'ready');
    }
    log(`light: ${kind === 'new' ? 'scaffolded' : 'opened'} ${slug}`);
    log(`  workspace  ${op.target}`);
    log(`  branch     ${op.branch} (private store ${ctx.store})`);
    log(`  base       ${op.base}`);
    log(`  files      ${op.paths.length} selected tracked files${kind === 'new' ? ` + new src/demos/${slug}/` : ''}`);
    log(`  next       cd ${op.target} && ${op.depsDir ? '' : 'npm run light -- install && '}npm run light:dev`);
    return op;
  } finally { releaseBranch(); release(); }
}

function list(args) {
  const { ctx } = donorContext(args);
  const ops = readdirSync(path.join(ctx.root, 'ops')).filter((name) => name.endsWith('.json')).sort();
  if (!ops.length) log(`light: no workspaces under ${ctx.root}`);
  for (const name of ops) {
    const op = readJsonFile(path.join(ctx.root, 'ops', name));
    const tip = branchTip(ctx, op.branch);
    const hint = op.phase === 'ready' ? `cd ${op.target}` : op.phase === 'removed' ? `branch kept: git --git-dir ${ctx.store} log ${op.branch}`
      : `interrupted: npm run light -- ${op.kind} ${op.slug}${op.title ? ` "${op.title}"` : ''}${op.kind === 'new' ? ` ${op.subjectClass}` : ''} --resume ${op.operation}`;
    log(`${op.slug}\t${op.phase}\t${op.target}\t${op.branch}@${tip?.slice(0, 12) ?? '-'}\tbase ${op.base.slice(0, 12)}\t${hint}`);
  }
  return ops.length;
}

async function remove(args) {
  const slug = validateSlug(args._[1]);
  const { ctx } = donorContext(args);
  const release = acquire(ctx.root, `slug-${slug}`, `remove ${slug}`);
  try {
    const op = readOp(ctx, slug);
    if (!op) fail('unknown-workspace', `no light workspace named ${slug}`);
    if (op.phase !== 'ready') fail('not-ready', `${slug} is in phase ${op.phase}; inspect ${op.target} and resume or remove it by hand`);
    const tip = removeWorktree(ctx, op);
    const { removeGenerated } = await import('./projection.mjs');
    const generated = removeGenerated(ctx, op);
    journal(ctx, op, 'removed', { tip });
    log(`light: removed ${op.target}; branch ${op.branch} kept at ${tip}; generated data ${generated}`);
    return op;
  } finally { release(); }
}

// ---------------------------------------------------------------- in-workspace commands

async function withGeneration(args, { fresh = true } = {}) {
  const { ctx, op, depsDir } = workspaceContext(args);
  const { loadTools, context } = await import('./vite.mjs');
  const tools = await loadTools(depsDir);
  const projection = await import('./projection.mjs');
  let synced = null;
  if (fresh) synced = projection.sync(ctx, op, tools.ts, depsDir);
  const gen = projection.currentGeneration(ctx, op.slug);
  return { ctx, op, tools, gen: context(gen, tools), synced };
}

async function inWorkspace(command, args) {
  if (command === 'install') {
    const { ctx: c0 } = (() => {
      const top = git(['rev-parse', '--path-format=absolute', '--show-toplevel', '--git-common-dir']).toString().trim().split('\n');
      return { ctx: { root: path.dirname(top[1]), store: top[1], target: top[0] } };
    })();
    const ops = readdirSync(path.join(c0.root, 'ops')).map((name) => readJsonFile(path.join(c0.root, 'ops', name)));
    const op = ops.find((item) => item.target === c0.target && item.phase === 'ready');
    if (!op) fail('not-light-workspace', 'run this inside a ready light workspace');
    const ctx = { root: c0.root, store: c0.store, identity: readJsonFile(path.join(c0.root, 'namespace.json')) };
    op.depsDir = args.deps ? path.resolve(args.deps) : installDeps(ctx, op.target);
    writeJsonAtomic(path.join(ctx.root, 'ops', `${op.slug}.json`), op);
    log(`light: dependencies ready at ${op.depsDir}`);
    return;
  }
  const { gen, op, synced } = await withGeneration(args);
  if (synced) log(`light: generation ${synced.generation} (${Object.keys(synced.manifest.serve).length} served files, ${Object.keys(synced.manifest.assets).length} assets)${synced.dirty.length ? `; dirty: ${synced.dirty.join(', ')}` : ''}`);
  if (command === 'sync') return;
  const { typecheck } = await import('./typecheck.mjs');
  if (command === 'typecheck' || command === 'build') {
    const result = typecheck(gen, path.join(op.target, 'tsconfig.json'));
    log(`light: typecheck ok (${result.project.length} selected files, ${result.declarations} declaration files)`);
    if (command === 'typecheck') return;
  }
  const vite = await import('./vite.mjs');
  if (command === 'build') {
    const manifest = await vite.buildSelected(gen);
    log(`light: built ${gen.out} (${Object.keys(manifest.files).length} files, ${manifest.modules.length} modules, zip ${manifest.zip.sha256.slice(0, 16)} ${manifest.zip.bytes} B)`);
  } else if (command === 'export') {
    const { exportZip } = await import('./export.mjs');
    const result = await exportZip(gen, path.resolve(args.out ?? path.join(path.dirname(path.dirname(gen.dir)), 'export', gen.generation)));
    log(`light: exported ${result.file} sha256 ${result.sha256} ${result.bytes} B`);
  } else if (command === 'dev' || command === 'preview') {
    if (command === 'preview') await vite.buildSelected(gen);
    const server = command === 'dev' ? await vite.startDev(gen, { port: Number(args.port ?? 0) }) : await vite.startPreview(gen, { port: Number(args.port ?? 0) });
    log(`light: ${command} ${server.origin}/demo/${op.id}/  (Ctrl+C to stop)`);
    if (command === 'dev') watchAndSync(op, gen);
    const stop = async () => { await server.close(); process.exit(0); };
    process.on('SIGINT', stop); process.on('SIGTERM', stop);
  } else fail('usage', `unknown command ${command}`);
}

/** Dev only: edits to selected files are copied into the live serve root after the same validation. */
function watchAndSync(op, gen) {
  const selected = new Set(gen.manifest.descriptor.editableInputs);
  let timer = null;
  watch(op.target, { recursive: true }, (_event, name) => {
    if (!name || !selected.has(name.split(path.sep).join('/'))) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      try {
        const bytes = readFileSync(path.join(op.target, name));
        writeFileSync(path.join(gen.root, name), bytes);
        log(`light: synced ${name} into the dev generation`);
      } catch (error) { console.error(`light: sync of ${name} failed: ${error.message}; the previous content is still served`); }
    }, 50);
  });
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

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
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
