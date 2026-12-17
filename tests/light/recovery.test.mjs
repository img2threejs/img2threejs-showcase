// Repair round 3 (review 84788607): exclusive lease transfer and recovery, discoverable intent,
// restore re-entry, and write-free preflight. Each test pairs the failing invariant with a positive
// control. Barriers run in this process (git-store test hooks) or through tests/light/harness.mjs;
// real child processes are killed for the uncatchable-exit case. Synthetic donors only.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { bootstrapUnderHarness, env, harness, light, lightHooked, makeDonor, must, repo, sh } from './fixture.mjs';
import * as store from '../../scripts/light/git-store.mjs';

const opPath = (fx, slug) => path.join(fx.root, 'ops', `${slug}.json`);
const readOp = (fx, slug) => JSON.parse(readFileSync(opPath(fx, slug), 'utf8'));
const lens = 'src/demos/zoom-lens/parts.ts';

/** A private lease root (only locks/) in a fresh temp directory. */
function leaseRoot() {
  const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'light-lease-')));
  mkdirSync(path.join(root, 'locks'), { mode: 0o700 });
  return root;
}
const ownerOf = (root, name) => JSON.parse(readFileSync(path.join(root, 'locks', `${name}.lock`, 'owner.json'), 'utf8'));
const deadPid = () => Number(must(process.execPath, ['-e', 'process.stdout.write(String(process.pid))']));
function plantStale(root, name, operation) {
  const dir = path.join(root, 'locks', `${name}.lock`);
  mkdirSync(dir);
  writeFileSync(path.join(dir, 'owner.json'), JSON.stringify({ token: 'stale-token', pid: deadPid(), start: 'x', startTz: 'UTC', host: os.hostname(), operation, startedAt: 'then' }));
}
function withHook(fn, body) {
  store.testHooks.at = fn;
  try { return body(); } finally { store.testHooks.at = null; }
}

test('lease recovery never displaces a live successor: a recoverer that judged the old owner stale backs off', () => {
  const root = leaseRoot();
  plantStale(root, 'slug-x', 'op-1');
  let successor = null;
  let error = null;
  let entered = false;
  // Barrier: B has judged the dead owner gone; before B transfers, A recovers the lease and holds it.
  withHook((point) => {
    if (point === 'lease-judged' && !entered) { entered = true; successor = store.acquire(root, 'slug-x', 'op-1', { takeover: { operation: 'op-1' } }); }
  }, () => {
    try { store.acquire(root, 'slug-x', 'op-1', { takeover: { operation: 'op-1' } }); } catch (e) { error = e; }
  });
  assert.ok(successor, 'successor did not acquire');
  assert.ok(error, 'the late recoverer acquired a lease held by a live successor');
  assert.equal(error.code, 'locked');
  assert.match(error.message, /its owner is running/);
  assert.equal(ownerOf(root, 'slug-x').token, successor.token, 'the live successor was displaced');
  assert.equal(ownerOf(root, 'slug-x').recoveredFrom.token, 'stale-token');
  // Positive control: the successor releases normally and nothing is left.
  successor();
  assert.deepEqual(readdirSync(path.join(root, 'locks')), []);
});

test('two concurrent recoverers: exactly one transfers, the other is refused while recovery runs', () => {
  const root = leaseRoot();
  plantStale(root, 'store', 'snapshot base');
  let second = null;
  let winner;
  withHook((point) => {
    if (point === 'lease-recovering' && second === null) {
      try { store.acquire(root, 'store', 'snapshot other', { takeover: { any: true } }); second = 'acquired'; } catch (e) { second = e; }
    }
  }, () => { winner = store.acquire(root, 'store', 'snapshot base', { takeover: { any: true } }); });
  assert.ok(second instanceof Error, `the second recoverer was not refused (${second})`);
  assert.match(second.message, /another process is recovering it/);
  assert.equal(ownerOf(root, 'store').token, winner.token);
  winner();
  assert.deepEqual(readdirSync(path.join(root, 'locks')), []);
});

test('a lease is recovered only from a provably gone owner: live holder refused, killed holder (SIGKILL) recovered', async () => {
  const root = leaseRoot();
  const script = `const s = await import(${JSON.stringify(path.join(repo, 'scripts/light/git-store.mjs'))});
s.acquire(${JSON.stringify(root)}, 'gen-x', 'op-k'); process.stdout.write('held\\n'); setInterval(() => {}, 1000);`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: ['ignore', 'pipe', 'inherit'] });
  const exited = new Promise((resolve) => child.once('exit', resolve));
  await new Promise((resolve) => child.stdout.once('data', resolve));
  try {
    // Live holder: refused (any-takeover included), nothing changed.
    assert.throws(() => store.acquire(root, 'gen-x', 'op-other', { takeover: { any: true } }), /its owner is running/);
    assert.equal(ownerOf(root, 'gen-x').pid, child.pid);
  } finally {
    // Uncatchable exit (also when an assertion above failed): no exit handler runs, the lease stays.
    child.kill('SIGKILL');
    await exited;
  }
  assert.equal(store.ownerState(ownerOf(root, 'gen-x')), 'gone');
  // Workspace-style lease: a different operation is still refused; shared state is recoverable.
  assert.throws(() => store.acquire(root, 'gen-x', 'op-other', { takeover: { operation: 'op-other' } }), /different operation/);
  const release = store.acquire(root, 'gen-x', 'op-other', { takeover: { any: true } });
  assert.equal(ownerOf(root, 'gen-x').recoveredFrom.pid, child.pid);
  release();
});

test('an unprovable owner is never gone: another host, unreadable start or malformed record', () => {
  const self = store.processInfo(process.pid);
  assert.equal(self.state, 'alive');
  assert.equal(store.ownerState({ pid: process.pid, host: `${os.hostname()}-elsewhere`, start: 'x', startTz: 'UTC' }), 'unknown');
  assert.equal(store.ownerState({ pid: process.pid, host: os.hostname(), start: null, startTz: 'UTC' }), 'live');
  assert.equal(store.ownerState({ pid: process.pid, host: os.hostname(), start: 'Thu Jan  1 00:00:00 1970' }), 'live', 'a start read in another time zone/locale was compared');
  assert.equal(store.ownerState({ pid: 'x', host: os.hostname() }), 'unknown');
  assert.equal(store.ownerState(null), 'unknown');
  // Positive control: the recorded incarnation itself is live; a different start of the same PID is gone.
  assert.equal(store.ownerState({ pid: process.pid, host: os.hostname(), start: self.start, startTz: 'UTC' }), 'live');
  assert.equal(store.ownerState({ pid: process.pid, host: os.hostname(), start: 'Thu Jan  1 00:00:00 1970', startTz: 'UTC' }), 'gone');
});

test('an operation interrupted before its first journal record is listed and resumed from its lease intent', () => {
  const fx = makeDonor();
  const crashed = lightHooked(fx, { exitAt: 'slug-leased' }, ['open', 'zoom-lens', '--no-install']);
  assert.equal(crashed.status, 75, crashed.out);
  assert.ok(!existsSync(opPath(fx, 'zoom-lens')), 'journal written before the barrier');
  const listed = light(fx, ['list']).out;
  const cmd = /interrupted before its journal: npm run light -- (.*)$/m.exec(listed);
  assert.ok(cmd, listed);
  const operation = /--resume (\S+)/.exec(cmd[1])[1];
  // A different request with that operation id is refused.
  const wrong = light(fx, ['open', 'zoom-lens', '--resume', operation]);
  assert.notEqual(wrong.status, 0, wrong.out);
  assert.match(wrong.out, /resume-mismatch/);
  const resumed = light(fx, ['open', 'zoom-lens', '--no-install', '--resume', operation]);
  assert.equal(resumed.status, 0, resumed.out);
  assert.equal(readOp(fx, 'zoom-lens').operation, operation);
  assert.equal(readOp(fx, 'zoom-lens').phase, 'ready');
  assert.deepEqual(readdirSync(path.join(fx.root, 'locks')).filter((name) => name.endsWith('.lock')), []);
});

test('an interrupted shared snapshot is journaled first and resumes by recovering the store lease', () => {
  const fx = makeDonor();
  const crashed = lightHooked(fx, { exitAt: 'store-leased' }, ['open', 'zoom-lens', '--no-install']);
  assert.equal(crashed.status, 75, crashed.out);
  assert.equal(readOp(fx, 'zoom-lens').phase, 'reserved', 'no journal record before the snapshot');
  assert.ok(existsSync(path.join(fx.root, 'locks', 'store.lock')));
  const cmd = /interrupted: npm run light -- (.*)$/m.exec(light(fx, ['list']).out);
  assert.ok(cmd);
  const resumed = light(fx, ['open', 'zoom-lens', '--no-install', '--resume', readOp(fx, 'zoom-lens').operation]);
  assert.equal(resumed.status, 0, resumed.out);
  assert.equal(readOp(fx, 'zoom-lens').phase, 'ready');
});

test('restore re-entry re-validates the retained registration before any move; a moved tree is verified, not moved again', () => {
  const fx = makeDonor();
  assert.equal(light(fx, ['open', 'zoom-lens', '--no-install']).status, 0);
  const tree = path.join(fx.root, 'trees/zoom-lens');
  const before = readFileSync(path.join(tree, lens));
  assert.equal(light(fx, ['remove', 'zoom-lens']).status, 0);
  const op = readOp(fx, 'zoom-lens');
  assert.equal(lightHooked(fx, { exitAfterPhase: 'restoring' }, ['restore', 'zoom-lens']).status, 75);
  assert.equal(readOp(fx, 'zoom-lens').phase, 'restoring');
  // The retained registration no longer points back at the retained tree: refuse, move nothing.
  const pointer = path.join(op.gitdir, 'gitdir');
  const good = readFileSync(pointer, 'utf8');
  writeFileSync(pointer, path.join(fx.parent, 'elsewhere/.git\n'));
  const refused = light(fx, ['restore', 'zoom-lens']);
  assert.notEqual(refused.status, 0, refused.out);
  assert.ok(!existsSync(tree), 'the tree was moved on an unverified registration');
  assert.deepEqual(readFileSync(path.join(op.retirement.tree, lens)), before);
  writeFileSync(pointer, good);
  // Interrupted after the move: the next pass verifies the moved tree and does not move it again.
  assert.equal(lightHooked(fx, { exitAt: 'restore-moved' }, ['restore', 'zoom-lens']).status, 75);
  assert.ok(existsSync(path.join(tree, lens)) && !existsSync(op.retirement.tree));
  const done = light(fx, ['restore', 'zoom-lens']);
  assert.equal(done.status, 0, done.out);
  assert.equal(readOp(fx, 'zoom-lens').phase, 'ready');
  assert.deepEqual(readFileSync(path.join(tree, lens)), before);
});

test('restore never moves into an occupied original path, also on re-entry', () => {
  const fx = makeDonor();
  assert.equal(light(fx, ['open', 'zoom-lens', '--no-install']).status, 0);
  assert.equal(light(fx, ['remove', 'zoom-lens']).status, 0);
  const op = readOp(fx, 'zoom-lens');
  assert.equal(lightHooked(fx, { exitAfterPhase: 'restoring' }, ['restore', 'zoom-lens']).status, 75);
  const occupant = path.join(fx.root, 'trees/zoom-lens');
  mkdirSync(occupant);
  writeFileSync(path.join(occupant, 'someone-else.txt'), 'foreign 379');
  const r = light(fx, ['restore', 'zoom-lens']);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /restore-ambiguous/);
  assert.equal(readFileSync(path.join(occupant, 'someone-else.txt'), 'utf8'), 'foreign 379');
  assert.ok(existsSync(path.join(op.retirement.tree, lens)), 'retained tree moved');
  // Positive control: once the occupant is moved away, restore completes.
  renameSync(occupant, path.join(fx.parent, 'occupant-moved'));
  assert.equal(light(fx, ['restore', 'zoom-lens']).status, 0);
});

test('archived history is not advertised as restorable by slug', () => {
  const fx = makeDonor();
  assert.equal(light(fx, ['open', 'zoom-lens', '--no-install']).status, 0);
  assert.equal(light(fx, ['remove', 'zoom-lens']).status, 0);
  assert.equal(light(fx, ['open', 'zoom-lens', '--no-install', '--branch', 'light/zoom-lens-2']).status, 0);
  const listed = light(fx, ['list']).out;
  const archived = listed.split('\n').find((line) => /archived operation/.test(line));
  assert.ok(archived, listed);
  assert.doesNotMatch(archived, /restore zoom-lens/);
  assert.match(archived, /retained at .*Not restorable by slug/);
});

test('preflight: unsupported donor, invalid explicit dependencies and ref hierarchy conflicts create nothing', () => {
  const fx = makeDonor();
  must('git', ['config', 'extensions.partialclone', 'origin'], fx.donor);
  let r = light(fx, ['open', 'zoom-lens', '--no-install']);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /donor-promisor/);
  assert.ok(!existsSync(fx.root), 'namespace created before the donor check');
  must('git', ['config', '--unset', 'extensions.partialclone'], fx.donor);
  const fake = path.join(fx.parent, 'fake-deps');
  mkdirSync(path.join(fake, 'node_modules/three'), { recursive: true });
  writeFileSync(path.join(fake, 'node_modules/three/package.json'), JSON.stringify({ name: 'three', version: '0.0.0-foreign' }));
  r = light(fx, ['open', 'zoom-lens', '--deps', fake]);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /deps-mismatch/);
  assert.ok(!existsSync(fx.root), 'namespace created before the dependency check');
  // Positive control, then a branch whose name conflicts with an existing ref hierarchy.
  assert.equal(light(fx, ['open', 'zoom-lens', '--no-install']).status, 0);
  r = light(fx, ['new', 'other-box', 'Other', 'object', '--no-install', '--branch', 'light/zoom-lens/sub']);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /branch-exists/);
  assert.ok(!existsSync(opPath(fx, 'other-box')), 'journal written for a conflicting branch');
  assert.ok(!existsSync(path.join(fx.root, 'trees/other-box')));
  assert.equal(light(fx, ['new', 'other-box', 'Other', 'object', '--no-install']).status, 0);
});

test('namespace publication never replaces a directory that appeared meanwhile', () => {
  const fx = makeDonor();
  // Barrier: after our root is assembled, a foreign (empty) directory appears at the root path.
  const r = lightHooked(fx, { mkdirAt: { point: 'root-before-publish', path: fx.root } }, ['open', 'zoom-lens', '--no-install']);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /root-foreign/);
  assert.deepEqual(readdirSync(fx.root), [], 'the foreign directory was replaced or written into');
  assert.ok(!readdirSync(fx.parent).some((name) => name.includes('.pending-')), 'pending skeleton left behind');
});

test('a resume verifies the scaffold output bytes, not just its status', () => {
  const fx = makeDonor();
  assert.equal(lightHooked(fx, { exitAfterPhase: 'scaffolded' }, ['new', 'pin-box', 'Pin Box', 'object', '--no-install']).status, 75);
  const op = readOp(fx, 'pin-box');
  const model = path.join(op.target, 'src/demos/pin-box/createPinBoxModel.ts');
  const good = readFileSync(model);
  writeFileSync(model, Buffer.concat([good, Buffer.from('\n// replaced before ready 379\n')]));
  const r = light(fx, ['new', 'pin-box', 'Pin Box', 'object', '--no-install', '--resume', op.operation]);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /resume-unsafe/);
  assert.equal(readOp(fx, 'pin-box').phase, 'scaffolded');
  assert.ok(readFileSync(model, 'utf8').endsWith('// replaced before ready 379\n'), 'author bytes changed');
  writeFileSync(model, good);
  assert.equal(light(fx, ['new', 'pin-box', 'Pin Box', 'object', '--no-install', '--resume', op.operation]).status, 0);
});

test('older-checkout bootstrap: refuses a partial/promisor clone before any object read; runs offline otherwise', () => {
  const fx = makeDonor();
  const doc = readFileSync(path.join(repo, 'CONTRIBUTING.md'), 'utf8');
  // The documented block, indented under its list item, up to the usage example.
  const block = /<!-- light-bootstrap:start -->\n( *)```bash\n([\s\S]*?)\n *light_boot <commit/.exec(doc);
  const fn = bootstrapUnderHarness(block[2].split('\n').map((line) => line.slice(block[1].length)).join('\n'));
  const run = (...args) => spawnSync('bash', ['-c', `${fn}\nlight_boot "$@"`, 'light_boot', ...args], { cwd: fx.donor, env: { ...env, LIGHT_TEST_HARNESS: harness, LIGHT_TEST_HOME: fx.home }, encoding: 'utf8' });
  must('git', ['config', 'remote.origin.promisor', 'true'], fx.donor);
  let r = run(fx.base, 'list');
  assert.notEqual(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stderr, /partial\/promisor clone/);
  must('git', ['config', '--unset', 'remote.origin.promisor'], fx.donor);
  r = run(fx.base, 'list');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /no light root/);
  assert.ok(!existsSync(fx.root));
});

test('evidence output for browser runs is created exclusively outside the light root and workspace', () => {
  const fx = makeDonor();
  assert.equal(light(fx, ['open', 'zoom-lens', '--no-install']).status, 0);
  const tree = path.join(fx.root, 'trees/zoom-lens');
  const browser = path.join(repo, 'tests/light/browser.mjs');
  const existing = path.join(fx.parent, 'already-there');
  mkdirSync(existing);
  for (const out of [existing, path.join(fx.root, 'evidence'), path.join(fx.donor, 'evidence')]) {
    const r = sh(process.execPath, [browser, '--workspace', tree, '--out', out, '--cloak', 'data:text/javascript,export const launch = 1;'], fx.parent);
    assert.notEqual(r.status, 0, `${out}: ${r.out}`);
    assert.match(r.out, /overlaps|EEXIST/);
  }
  assert.deepEqual(readdirSync(existing), []);
  assert.ok(!existsSync(path.join(fx.root, 'evidence')) && !existsSync(path.join(fx.donor, 'evidence')));
  assert.ok(!lstatSync(path.join(fx.parent, 'fresh-evidence'), { throwIfNoEntry: false }));
});
