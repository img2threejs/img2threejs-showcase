#!/usr/bin/env node
// Same-commit comparison: ordinary full checkout vs light workspace creation, source-only.
//   node scripts/light/benchmark.mjs --donor <clone> --sha <commit> --runs 5 --out <fresh-dir> [--id zoom-lens]
//        [--max-bytes 20000000] [--final]
// Foundation run only: records wall time, apparent bytes (st_size) and allocated bytes
// (st_blocks*512) per bucket at the end of each phase. It is NOT the final peak/first-write gate:
// Trace2, all-process write events and a measured quota volume are not collected here, so the
// verdict is `foundation-only`, and `--final` refuses (exit 4) until that instrumentation exists.
//
// Boundary (e9273): workspaces now live in the one private root derived from each clone, so the
// earlier per-run `--root` light side cannot run. Until the dedicated benchmark gate measures
// independent clones with their derived roots, every run refuses (exit 4) before writing anything;
// nothing here claims a light size, peak or first-write result.
//
// The full baseline needs a local clone of the donor, which production Git safety refuses
// (protocol.allow=never). Only this benchmark's own disposable baseline setup re-enables the
// `file` transport, per command; production gitEnv() is unchanged.
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonicalPath, donorIdentity, donorOwnedPaths, gitEnv, inside } from './git-store.mjs';
import { toolRoot } from './selection.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const die = (code, message) => { console.error(`benchmark: ${message}`); process.exit(code); };

/** Per-file apparent and allocated bytes; (dev,ino) pairs are counted once. */
export function measure(root, skip = () => false) {
  let files = 0; let dirs = 0; let apparent = 0; let allocated = 0;
  const seen = new Set();
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (skip(full)) continue;
      const info = lstatSync(full);
      if (entry.isDirectory()) { dirs += 1; allocated += info.blocks * 512; walk(full); continue; }
      const key = `${info.dev}:${info.ino}`;
      if (seen.has(key)) continue;
      seen.add(key);
      files += 1; apparent += info.size; allocated += info.blocks * 512;
    }
  };
  walk(root);
  return { files, dirs, apparent, allocated };
}

const benchGitEnv = () => gitEnv({ GIT_ALLOW_PROTOCOL: 'file' });
const benchGit = (args) => ['-c', 'protocol.file.allow=always', ...args];

function run(cmd, args, cwd, env) {
  const start = process.hrtime.bigint();
  const result = spawnSync(cmd, args, { cwd, env, encoding: 'utf8' });
  if (result.status !== 0) die(1, `${cmd} ${args.join(' ')} failed (${result.status}): ${result.stderr}`);
  return { seconds: Number(process.hrtime.bigint() - start) / 1e9, stdout: result.stdout };
}

function main() {
  const donor = path.resolve(arg('--donor', process.cwd()));
  const sha = arg('--sha');
  const runs = Number(arg('--runs', '3'));
  const outArg = arg('--out');
  const id = arg('--id', 'zoom-lens');
  const maxBytes = Number(arg('--max-bytes', '20000000'));
  if (!sha || !outArg) die(64, '--sha and --out are required');
  if (!/^[0-9a-f]{40}$/.test(sha)) die(2, `--sha must be a full commit id, got ${sha}`);
  if (!(runs >= 1) || !(maxBytes > 0)) die(64, '--runs and --max-bytes must be positive');
  const out = canonicalPath(outArg).canonical;
  if (lstatSync(out, { throwIfNoEntry: false })) die(64, `${out} exists; choose a fresh directory`);
  if (!lstatSync(path.dirname(out), { throwIfNoEntry: false })?.isDirectory()) die(64, `parent of ${out} does not exist`);
  // Evidence goes only to an owned external path: never inside the donor, its registered
  // worktrees/admin dirs, or the tool checkout.
  for (const owned of [...donorOwnedPaths(donorIdentity(donor)), toolRoot]) {
    if (inside(out, owned) || inside(owned, out)) die(64, `--out ${out} overlaps ${owned}; choose a directory outside the clone and its worktrees`);
  }
  // Exact SHA must exist in the donor as a commit; no fetch.
  const resolved = spawnSync('git', ['rev-parse', '--verify', '--quiet', `${sha}^{commit}`], { cwd: donor, env: gitEnv(), encoding: 'utf8' });
  if (resolved.status !== 0 || resolved.stdout.trim() !== sha) die(2, `sha mismatch: ${sha} is not a commit in ${donor}`);
  if (process.argv.includes('--final')) die(4, 'missing instrumentation: Trace2, all-process first-write events and a quota-volume high-water mark are not collected by this foundation benchmark; the final peak gate stays unverified');
  die(4, 'light side deferred: workspaces live in the one private root derived from each clone, so per-run light roots are unavailable until the dedicated benchmark gate; nothing was written');
  // Exclusive: never writes into a directory that appeared since the check (even an empty one).
  try { mkdirSync(out, { mode: 0o700 }); } catch (error) { die(64, `${out} could not be created exclusively (${error.code}); choose a fresh directory`); }

  const results = [];
  for (let i = 0; i < runs; i++) {
    const order = i % 2 === 0 ? ['full', 'light'] : ['light', 'full'];
    for (const mode of order) {
      const dir = path.join(out, `${mode}-${i}`);
      if (mode === 'full') {
        // Disposable baseline: no --shared/alternates, so it does not depend on donor object lifetime.
        const clone = run('git', benchGit(['clone', '--quiet', '--no-checkout', '--no-local', donor, dir]), out, benchGitEnv());
        const checkout = run('git', ['-c', 'advice.detachedHead=false', 'checkout', '--quiet', sha], dir, benchGitEnv());
        const head = run('git', ['rev-parse', 'HEAD'], dir, benchGitEnv()).stdout.trim();
        if (head !== sha) die(2, `full baseline checked out ${head}, not ${sha}`);
        results.push({ run: i, mode, phases: { acquisitionSeconds: clone.seconds, materializeSeconds: checkout.seconds },
          source: measure(dir, (p) => p === path.join(dir, '.git')), admin: measure(path.join(dir, '.git'), (p) => p === path.join(dir, '.git', 'objects')),
          objects: measure(path.join(dir, '.git', 'objects')) });
      } else {
        const root = path.join(dir, 'root');
        mkdirSync(dir);
        const opened = run(process.execPath, [path.join(here, 'workspace.mjs'), 'open', id, '--no-install', '--root', root, '--base', sha], donor, process.env);
        const op = JSON.parse(readFileSync(path.join(root, 'ops', `${id}.json`), 'utf8'));
        if (op.base !== sha || op.phase !== 'ready') die(2, `light run recorded base ${op.base} phase ${op.phase}, expected ${sha} ready`);
        const tree = path.join(root, 'trees', id);
        const store = path.join(root, 'store.git');
        const framework = new Set(JSON.parse(readFileSync(path.join(here, 'framework.json'), 'utf8')).tooling.concat(JSON.parse(readFileSync(path.join(here, 'framework.json'), 'utf8')).host['three:ordinary']));
        results.push({ run: i, mode, phases: { openSeconds: opened.seconds },
          source: measure(tree, (p) => p === path.join(tree, '.git')),
          framework: measure(tree, (p) => p === path.join(tree, '.git') || (lstatSync(p).isFile() && !framework.has(path.relative(tree, p).split(path.sep).join('/')))),
          perTreeAdmin: measure(op.gitdir),
          storeAdmin: measure(store, (p) => p === path.join(store, 'objects') || p === path.join(store, 'worktrees')),
          linkedObjects: { ...measure(path.join(store, 'objects')), note: 'hardlinks of donor objects: shared inodes, no new data allocation' } });
      }
    }
  }
  const light = results.filter((r) => r.mode === 'light');
  const worstFinal = Math.max(...light.map((r) => r.source.allocated));
  const summary = {
    sha, id, runs, maxBytes, verdict: 'foundation-only',
    instrumentation: { trace2: false, allProcessWrites: false, quotaHighWater: false },
    note: 'final-state sizes per phase only; not a peak, first-write or mutation result',
    worstFinalLightSourceAllocated: worstFinal, results,
  };
  writeFileSync(path.join(out, 'benchmark.json'), JSON.stringify(summary, null, 2) + '\n');
  for (const r of results) console.log(`${r.mode}\trun ${r.run}\t${JSON.stringify(r.phases)}\t${r.source.files} files\t${r.source.apparent} B apparent\t${r.source.allocated} B allocated`);
  console.log(`light selected source final allocated (worst) ${worstFinal} B; bound ${maxBytes} B; verdict foundation-only`);
  if (worstFinal >= maxBytes) die(3, `bound exceeded: ${worstFinal} >= ${maxBytes}`);
}

// Compare real paths: a symlinked invocation path (e.g. macOS /var -> /private/var) must still run.
if (process.argv[1] && realpathSync(path.resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url))) main();
