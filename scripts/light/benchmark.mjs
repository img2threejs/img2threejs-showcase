#!/usr/bin/env node
// Same-commit comparison: ordinary full checkout vs light workspace creation, source-only.
//   node scripts/light/benchmark.mjs --donor <clone> --sha <commit> --runs 5 --out <dir> [--id zoom-lens]
// Records wall time, apparent bytes (st_size) and allocated bytes (st_blocks*512) per bucket.
import { spawnSync } from 'node:child_process';
import { lstatSync, mkdirSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gitEnv } from './git-store.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const donor = path.resolve(arg('--donor', process.cwd()));
const sha = arg('--sha');
const runs = Number(arg('--runs', '3'));
const out = path.resolve(arg('--out'));
const id = arg('--id', 'zoom-lens');
if (!sha || !out) throw new Error('--sha and --out are required');
if (existsSync(out)) throw new Error(`${out} exists; choose a fresh directory`);
mkdirSync(out, { recursive: true });

export function measure(root, skip = () => false) {
  let files = 0; let apparent = 0; let allocated = 0;
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (skip(full)) continue;
      const info = lstatSync(full);
      if (entry.isDirectory()) walk(full);
      else { files += 1; apparent += info.size; allocated += info.blocks * 512; }
    }
  };
  walk(root);
  return { files, apparent, allocated };
}

const run = (cmd, args, cwd, env = gitEnv()) => {
  const start = process.hrtime.bigint();
  const result = spawnSync(cmd, args, { cwd, env, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`${cmd} ${args.join(' ')}: ${result.stderr}`);
  return Number(process.hrtime.bigint() - start) / 1e9;
};

const results = [];
for (let i = 0; i < runs; i++) {
  const order = i % 2 === 0 ? ['full', 'light'] : ['light', 'full'];
  for (const mode of order) {
    const dir = path.join(out, `${mode}-${i}`);
    if (mode === 'full') {
      const seconds = run('git', ['clone', '--quiet', '--no-checkout', '--shared', donor, dir], out)
        + run('git', ['-c', 'advice.detachedHead=false', 'checkout', '--quiet', sha], dir);
      const source = measure(dir, (p) => p === path.join(dir, '.git'));
      results.push({ run: i, mode, seconds, source });
    } else {
      const root = path.join(dir, 'root');
      mkdirSync(dir);
      const seconds = run(process.execPath, [path.join(here, 'workspace.mjs'), 'open', id, '--no-install', '--root', root, '--base', sha], donor, process.env);
      const tree = path.join(root, 'trees', id);
      const source = measure(tree, (p) => p === path.join(tree, '.git'));
      const admin = measure(path.join(root, 'store.git'), (p) => p === path.join(root, 'store.git', 'objects'));
      results.push({ run: i, mode, seconds, source, privateAdmin: admin, framework: source });
    }
  }
}
const summary = { sha, id, runs, thresholdFrameworkBytes: 20_000_000, results };
writeFileSync(path.join(out, 'benchmark.json'), JSON.stringify(summary, null, 2) + '\n');
for (const r of results) console.log(`${r.mode}\trun ${r.run}\t${r.seconds.toFixed(3)} s\t${r.source.files} files\t${r.source.apparent} B apparent\t${r.source.allocated} B allocated`);
const worst = Math.max(...results.filter((r) => r.mode === 'light').map((r) => r.source.allocated));
console.log(`light framework+selected peak allocated ${worst} B (< 20,000,000: ${worst < 20_000_000})`);
