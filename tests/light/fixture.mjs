// Synthetic, remote-less donor clones built from this checkout's own pinned files plus deliberate
// foreign canaries. No network, credentials or private data.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, lstatSync, statSync, unlinkSync, writeFileSync, realpathSync } from 'node:fs';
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

/**
 * A fresh temp parent with a donor clone, a disposable account home (injected through the test
 * harness; the real home is never used) and the derived, still absent private slot in it.
 */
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
  const home = path.join(parent, 'home');
  mkdirSync(home, { mode: 0o700 });
  return { parent, donor, base, home, root: slotOf(home, path.join(donor, '.git')) };
}

/** The slot the tool derives for a clone: `<home>/.img2threejs-light-<inode of its common dir>`. */
export const slotOf = (home, commonDir) => path.join(home, `.img2threejs-light-${statSync(commonDir, { bigint: true }).ino}`);

/** The CLI under the test-only hook harness (crash points, barriers, injected failures, home). */
export const harness = path.join(repo, 'tests/light/harness.mjs');
/** Clone-side command with the fixture's disposable account home. */
export function light(fx, args, extra = {}) {
  return sh(process.execPath, [harness, JSON.stringify({ home: fx.home }), ...args], fx.cwd ?? fx.donor, extra);
}
export function lightHooked(fx, scenario, args, cwd = fx.cwd ?? fx.donor) {
  return sh(process.execPath, [harness, JSON.stringify({ home: fx.home, ...scenario }), ...args], cwd);
}
/**
 * After a simulated crash: recover every lease `list` proves gone with the exact checked command it
 * prints (last acquired first). Leases are never taken over by a resume, so this is the only way on.
 */
export function recoverInterrupted(fx) {
  const listed = light(fx, ['list']).out;
  const found = [...listed.matchAll(/recover: npm run light -- recover (\S+) --token ([0-9a-f-]+)/g)];
  assert.ok(found.length > 0, `no recoverable lease listed:\n${listed}`);
  for (const [, name, token] of found) {
    const r = light(fx, ['recover', name, '--token', token]);
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, new RegExp(`recovered ${name} from operation`));
  }
  return found.map(([, name]) => name);
}
/** argv for a spawned clone-side command (concurrency tests). */
export const lightArgv = (fx, args, scenario = {}) => [harness, JSON.stringify({ home: fx.home, ...scenario }), ...args];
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

/**
 * The documented bootstrap function, verbatim except its final Node line, which runs the staged
 * tool through the test harness with the fixture's disposable account home (never the real one).
 */
export function bootstrapUnderHarness(fn) {
  const line = 'node "$boot/scripts/light/workspace.mjs" "$@" --base "$sha"';
  assert.equal(fn.split(line).length, 2, 'bootstrap block no longer ends with the expected Node line');
  return fn.replace(line, 'node "$LIGHT_TEST_HARNESS" "{\\"home\\":\\"$LIGHT_TEST_HOME\\",\\"cli\\":\\"$boot/scripts/light/workspace.mjs\\"}" "$@" --base "$sha"');
}

/**
 * Test tampering with a claim log: move the existing log aside intact (never edited) and start a
 * fresh one whose genesis slot is <claim>, sealed in the tool's record format (sequence, key, root
 * namespace, predecessor digest, body checksum) computed independently here.
 */
export function plantClaim(fx, name, claim) {
  const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
  const dir = path.join(fx.root, 'locks', `${name}.log`);
  if (lstatSync(dir, { throwIfNoEntry: false })) cpSync(dir, path.join(fx.parent, `aside-${name}-${readdirSync(fx.parent).length}`), { recursive: true });
  for (const entry of lstatSync(dir, { throwIfNoEntry: false }) ? readdirSync(dir) : []) unlinkSync(path.join(dir, entry));
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const namespace = JSON.parse(readFileSync(path.join(fx.root, 'namespace.json'), 'utf8')).namespace;
  const body = { v: 2, seq: 0, key: name, namespace, prev: 'genesis', kind: 'claim', uid: process.getuid(), startedAt: 'then', ...claim };
  writeFileSync(path.join(dir, '00000000.json'), JSON.stringify({ ...body, sum: sha(Buffer.from(JSON.stringify(body))) }) + '\n', { flag: 'wx' });
  return dir;
}
