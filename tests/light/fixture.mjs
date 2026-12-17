// Synthetic, remote-less donor clones built from this checkout's own pinned files plus deliberate
// foreign canaries. No network, credentials or private data.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, lstatSync, writeFileSync, realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const cli = path.join(repo, 'scripts/light/workspace.mjs');
export const foreignText = 'other-demo-finite-canary-379';
const framework = JSON.parse(readFileSync(path.join(repo, 'scripts/light/framework.json'), 'utf8'));
const lens = readdirSync(path.join(repo, 'src/demos/zoom-lens')).map((name) => `src/demos/zoom-lens/${name}`);

export const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
Object.assign(env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: os.devNull, GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@localhost',
  GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@localhost' });

export function sh(cmd, args, cwd, extra = {}) {
  const result = spawnSync(cmd, args, { cwd, env: { ...env, ...extra }, encoding: 'utf8' });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr, out: `${result.stdout}${result.stderr}` };
}
export function must(cmd, args, cwd, extra) {
  const result = sh(cmd, args, cwd, extra);
  if (result.status !== 0) throw new Error(`${cmd} ${args.join(' ')} -> ${result.status}\n${result.out}`);
  return result.stdout;
}

/** A fresh temp parent with a donor clone and an (absent) light root on the same volume. */
export function makeDonor({ extra = {} } = {}) {
  const parent = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'light-fixture-')));
  const donor = path.join(parent, 'donor');
  mkdirSync(donor);
  const files = [...new Set([...framework.tooling, ...framework.host['three:ordinary'], ...lens,
    'public/references/zoom-lens.webp', 'scripts/source-package/robot-index.template', 'scripts/source-package/robot-example.template'])];
  for (const name of files) {
    mkdirSync(path.dirname(path.join(donor, name)), { recursive: true });
    cpSync(path.join(repo, name), path.join(donor, name));
  }
  const canaries = { 'other.html': `<p>${foreignText}</p>`, 'public/other.txt': foreignText,
    'src/demos/other/probe.ts': `export const marker = '${foreignText}';\n`, 'public/references/other.png': foreignText, ...extra };
  for (const [name, text] of Object.entries(canaries)) {
    mkdirSync(path.dirname(path.join(donor, name)), { recursive: true });
    writeFileSync(path.join(donor, name), text);
  }
  must('git', ['init', '-q', '-b', 'main'], donor);
  must('git', ['add', '-A'], donor);
  must('git', ['commit', '-q', '-m', 'fixture base'], donor);
  const base = must('git', ['rev-parse', 'HEAD'], donor).trim();
  return { parent, donor, base, root: path.join(parent, 'root') };
}

export function light(fx, args, extra = {}) {
  return sh(process.execPath, [cli, ...args, '--root', fx.root], fx.cwd ?? fx.donor, extra);
}
/** The CLI under the test-only hook harness (crash points, barriers, injected failures). */
export const harness = path.join(repo, 'tests/light/harness.mjs');
export function lightHooked(fx, scenario, args, cwd = fx.cwd ?? fx.donor) {
  return sh(process.execPath, [harness, JSON.stringify(scenario), ...args, ...(args.includes('--root') ? [] : ['--root', fx.root])], cwd);
}
export function lightIn(cwd, args, extra = {}) {
  return sh(process.execPath, [cli, ...args], cwd, extra);
}

/** Digest of every non-object entry of a .git directory (config, index, refs, worktrees, hooks...). */
export function adminDigest(gitDir) {
  const hash = createHash('sha256');
  const walk = (rel) => {
    for (const entry of readdirSync(path.join(gitDir, rel), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const name = rel ? `${rel}/${entry.name}` : entry.name;
      if (name === 'objects') { hash.update(`objects:${readdirSync(path.join(gitDir, 'objects')).sort().join(',')}`); continue; }
      const info = lstatSync(path.join(gitDir, name));
      hash.update(`${name}:${info.mode}:${info.mtimeMs}\n`);
      if (entry.isDirectory()) walk(name);
      else if (entry.isFile()) hash.update(readFileSync(path.join(gitDir, name)));
    }
  };
  walk('');
  return hash.digest('hex');
}

export function files(root) {
  const out = [];
  const walk = (rel) => {
    for (const entry of readdirSync(path.join(root, rel), { withFileTypes: true })) {
      const name = rel ? `${rel}/${entry.name}` : entry.name;
      if (name === '.git') continue;
      if (entry.isDirectory()) walk(name); else out.push(name);
    }
  };
  walk('');
  return out.sort();
}
