// Repair round 2 (review 77d9dbbc): retaining retirement, operation-bound leases and read-only
// preflight. Each test pairs the failing invariant with a positive control. Crash points, barriers
// and late writes are injected only through tests/light/harness.mjs. Synthetic donors only.
import assert from 'node:assert/strict';
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { light, lightHooked, lightIn, makeDonor, must, repo, sh } from './fixture.mjs';

const opPath = (fx, slug) => path.join(fx.root, 'ops', `${slug}.json`);
const readOp = (fx, slug) => JSON.parse(readFileSync(opPath(fx, slug), 'utf8'));
const storeGit = (fx, ...args) => must('git', ['--git-dir', path.join(fx.root, 'store.git'), ...args]).trim();
const registered = (fx) => storeGit(fx, 'worktree', 'list', '--porcelain').split('\n').filter((l) => l.startsWith('worktree ')).map((l) => l.slice(9));
const lens = 'src/demos/zoom-lens/parts.ts';

test('retirement retains the author tree: registered, same branch and bytes, nothing deleted; restore reverses it', () => {
  const fx = makeDonor();
  assert.equal(light(fx, ['open', 'zoom-lens', '--no-install']).status, 0);
  const tree = path.join(fx.root, 'trees/zoom-lens');
  const before = readFileSync(path.join(tree, lens));
  const op = readOp(fx, 'zoom-lens');
  const r = light(fx, ['remove', 'zoom-lens']);
  assert.equal(r.status, 0, r.out);
  assert.ok(!existsSync(tree), 'original path still present');
  const retained = path.join(fx.root, 'retired', `zoom-lens-tree-${op.operation}`);
  assert.deepEqual(readFileSync(path.join(retained, lens)), before, 'author tree not retained byte-for-byte');
  assert.ok(registered(fx).includes(retained), 'retained tree is not a registered worktree');
  assert.equal(must('git', ['symbolic-ref', 'HEAD'], retained).trim(), 'refs/heads/light/zoom-lens');
  const after = readOp(fx, 'zoom-lens');
  assert.equal(after.phase, 'retired');
  assert.equal(after.retirement.tree, retained);
  assert.match(light(fx, ['list']).out, /zoom-lens\tretired\t.*retained at .*Restore: npm run light -- restore zoom-lens/);
  // Positive control: the explicit reverse path restores a usable workspace.
  const back = light(fx, ['restore', 'zoom-lens']);
  assert.equal(back.status, 0, back.out);
  assert.deepEqual(readFileSync(path.join(tree, lens)), before);
  assert.equal(readOp(fx, 'zoom-lens').phase, 'ready');
  assert.ok(registered(fx).includes(tree) && !existsSync(retained));
});

test('a late write through a handle opened before the move lands in the retained tree and is kept', () => {
  const fx = makeDonor();
  assert.equal(light(fx, ['open', 'zoom-lens', '--no-install']).status, 0);
  const op = readOp(fx, 'zoom-lens');
  const r = lightHooked(fx, { holdOpen: [lens], lateWrite: '\n// late write via old handle 379\n' }, ['remove', 'zoom-lens']);
  assert.equal(r.status, 0, r.out);
  const retained = path.join(fx.root, 'retired', `zoom-lens-tree-${op.operation}`);
  assert.ok(readFileSync(path.join(retained, lens), 'utf8').endsWith('// late write via old handle 379\n'), 'late bytes lost');
  assert.match(r.out, /changed during retirement are retained/);
  assert.equal(readOp(fx, 'zoom-lens').retirement.lateEntries, 1);
});

for (const [label, scenario] of [['after the retiring journal', { exitAfterPhase: 'retiring' }], ['after the move', { exitAt: 'retire-after-move' }]]) {
  test(`an interrupted retirement (${label}) is listed and resumes to a verified retained registration`, () => {
    const fx = makeDonor();
    assert.equal(light(fx, ['open', 'zoom-lens', '--no-install']).status, 0);
    const tree = path.join(fx.root, 'trees/zoom-lens');
    const before = readFileSync(path.join(tree, lens));
    const crashed = lightHooked(fx, scenario, ['remove', 'zoom-lens']);
    assert.equal(crashed.status, 75, crashed.out);
    const op = readOp(fx, 'zoom-lens');
    assert.equal(op.phase, 'retiring');
    const where = existsSync(tree) ? tree : op.retirement.tree;
    assert.deepEqual(readFileSync(path.join(where, lens)), before, 'bytes lost by the interruption');
    assert.match(light(fx, ['list']).out, /zoom-lens\tretiring\t.*retirement paused .*Continue: npm run light -- remove zoom-lens/);
    const resumed = light(fx, ['remove', 'zoom-lens']);
    assert.equal(resumed.status, 0, resumed.out);
    assert.equal(readOp(fx, 'zoom-lens').phase, 'retired');
    assert.ok(registered(fx).includes(op.retirement.tree));
    assert.deepEqual(readFileSync(path.join(op.retirement.tree, lens)), before);
  });
}

test('a retirement whose retained registration does not verify is never marked complete', () => {
  const fx = makeDonor();
  assert.equal(light(fx, ['open', 'zoom-lens', '--no-install']).status, 0);
  assert.equal(lightHooked(fx, { exitAt: 'retire-after-move' }, ['remove', 'zoom-lens']).status, 75);
  const op = readOp(fx, 'zoom-lens');
  // Break the back-pointer of the retained tree (the original path is absent).
  const pointer = path.join(op.gitdir, 'gitdir');
  const good = readFileSync(pointer, 'utf8');
  writeFileSync(pointer, path.join(fx.parent, 'elsewhere/.git\n'));
  const r = light(fx, ['remove', 'zoom-lens']);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /foreign-workspace|retire-unverified/);
  assert.equal(readOp(fx, 'zoom-lens').phase, 'retiring', 'absence of the original path was treated as completion');
  assert.ok(existsSync(path.join(op.retirement.tree, lens)));
  // Positive control: once the registration is intact again the same command completes.
  writeFileSync(pointer, good);
  assert.equal(light(fx, ['remove', 'zoom-lens']).status, 0);
});

test('custom path preflight is read-only: an occupied target creates no namespace', () => {
  const fx = makeDonor();
  const occupied = path.join(fx.parent, 'occupied');
  mkdirSync(occupied);
  const r = light(fx, ['open', 'zoom-lens', '--no-install', '--path', occupied]);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /target-exists/);
  assert.ok(!existsSync(fx.root), 'namespace created before the target preflight');
  // Positive control: a free custom target works and creates the namespace.
  assert.equal(light(fx, ['open', 'zoom-lens', '--no-install', '--path', path.join(fx.parent, 'free')]).status, 0);
});

test('an unsafe existing private directory (symlink) is refused before use', () => {
  const fx = makeDonor();
  assert.equal(light(fx, ['open', 'zoom-lens', '--no-install']).status, 0);
  const elsewhere = path.join(fx.parent, 'elsewhere-gen');
  mkdirSync(elsewhere);
  renameSync(path.join(fx.root, 'gen'), path.join(fx.parent, 'moved-gen'));
  symlinkSync(elsewhere, path.join(fx.root, 'gen'));
  const r = light(fx, ['new', 'fresh-one', 'Fresh', 'object', '--no-install']);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /root-unsafe/);
  assert.ok(!existsSync(opPath(fx, 'fresh-one')));
  // Positive control: the real directory back in place is accepted.
  sh_mv(path.join(fx.root, 'gen'), path.join(fx.parent, 'old-link'));
  renameSync(path.join(fx.parent, 'moved-gen'), path.join(fx.root, 'gen'));
  assert.equal(light(fx, ['new', 'fresh-one', 'Fresh', 'object', '--no-install']).status, 0);
});
function sh_mv(from, to) { renameSync(from, to); }

test('cold distinct creators: a creator that loses the namespace publication adopts the winner', () => {
  const fx = makeDonor();
  const log = path.join(fx.parent, 'winner.log');
  // Barrier: while A has assembled (not yet published) its root, B creates and publishes one.
  const a = lightHooked(fx, { runAt: { point: 'root-before-publish', args: ['open', 'zoom-lens', '--no-install', '--root', fx.root], cwd: fx.donor, log } },
    ['new', 'cold-a', 'Cold A', 'object', '--no-install']);
  assert.match(readFileSync(log, 'utf8'), /^status 0/, readFileSync(log, 'utf8'));
  assert.equal(a.status, 0, a.out);
  assert.equal(readOp(fx, 'cold-a').phase, 'ready');
  assert.equal(readOp(fx, 'zoom-lens').phase, 'ready');
  assert.ok(!must('ls', ['-a', fx.parent]).includes('.pending-'), 'pending skeleton left behind');
});

test('NUL-safe registrations: a root inside a linked worktree whose path has a newline is refused', () => {
  const fx = makeDonor();
  const linked = path.join(fx.parent, 'link\nwt');
  must('git', ['worktree', 'add', '-q', '--detach', linked, 'HEAD'], fx.donor);
  const inside = path.join(linked, 'light-root');
  const r = light({ ...fx, root: inside }, ['open', 'zoom-lens', '--no-install']);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /root-overlap/);
  assert.ok(!existsSync(inside));
});

test('resume requires the full normalized request (install choice included)', () => {
  const fx = makeDonor();
  assert.equal(lightHooked(fx, { exitAfterPhase: 'materialized' }, ['open', 'zoom-lens', '--no-install']).status, 75);
  const op = readOp(fx, 'zoom-lens');
  const r = light(fx, ['open', 'zoom-lens', '--deps', repo, '--resume', op.operation]);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /resume-mismatch/);
  assert.equal(readOp(fx, 'zoom-lens').phase, 'materialized');
  // Positive control: the exact printed resume command completes.
  const cmd = /interrupted: npm run light -- (.*)$/m.exec(light(fx, ['list']).out)[1];
  assert.match(cmd, /--no-install/);
  assert.equal(light(fx, ['open', 'zoom-lens', '--no-install', '--resume', op.operation]).status, 0);
});

test('resume re-verifies selected content before ready', () => {
  const fx = makeDonor();
  assert.equal(lightHooked(fx, { exitAfterPhase: 'materialized' }, ['open', 'zoom-lens', '--no-install']).status, 75);
  const op = readOp(fx, 'zoom-lens');
  const file = path.join(op.target, lens);
  const good = readFileSync(file);
  writeFileSync(file, Buffer.concat([good, Buffer.from('\n// changed before ready\n')]));
  const r = light(fx, ['open', 'zoom-lens', '--no-install', '--resume', op.operation]);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /resume-unsafe/);
  assert.equal(readOp(fx, 'zoom-lens').phase, 'materialized');
  assert.ok(readFileSync(file, 'utf8').endsWith('// changed before ready\n'), 'user bytes changed');
  writeFileSync(file, good);
  assert.equal(light(fx, ['open', 'zoom-lens', '--no-install', '--resume', op.operation]).status, 0);
});

/** A lease left by a process that no longer exists (a finished child's PID), for a given operation. */
function plantLease(fx, name, owner) {
  const dir = path.join(fx.root, 'locks', `${name}.lock`);
  mkdirSync(dir);
  writeFileSync(path.join(dir, 'owner.json'), JSON.stringify({ token: 'planted', host: os.hostname(), startedAt: 'then', ...owner }));
  return dir;
}
const deadPid = () => Number(must(process.execPath, ['-e', 'process.stdout.write(String(process.pid))']));

test('leases: no takeover for a different operation, even when its owner is gone', () => {
  const fx = makeDonor();
  assert.equal(lightHooked(fx, { exitAfterPhase: 'registered' }, ['open', 'zoom-lens', '--no-install']).status, 75);
  const op = readOp(fx, 'zoom-lens');
  // The crashed process's own slug lease is replaced by one from another (dead) operation.
  const dir = path.join(fx.root, 'locks', 'slug-zoom-lens.lock');
  renameSync(dir, path.join(fx.parent, 'saved-lease'));
  plantLease(fx, 'slug-zoom-lens', { pid: deadPid(), start: 'Thu Jan  1 00:00:00 1970', operation: 'another-operation' });
  const r = light(fx, ['open', 'zoom-lens', '--no-install', '--resume', op.operation]);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /locked.*different operation/);
  assert.equal(JSON.parse(readFileSync(path.join(dir, 'owner.json'), 'utf8')).operation, 'another-operation', 'foreign lease taken over');
  assert.equal(readOp(fx, 'zoom-lens').phase, 'registered');
});

test('leases: a reused PID does not strand recovery; a live owner is never taken over', () => {
  const fx = makeDonor();
  assert.equal(lightHooked(fx, { exitAfterPhase: 'registered' }, ['open', 'zoom-lens', '--no-install']).status, 75);
  const op = readOp(fx, 'zoom-lens');
  const dir = path.join(fx.root, 'locks', 'slug-zoom-lens.lock');
  const owner = JSON.parse(readFileSync(path.join(dir, 'owner.json'), 'utf8'));
  // Live owner: this test process (PID alive, same start time) -> refused, nothing changed.
  const self = must('ps', ['-o', 'lstart=', '-p', String(process.pid)], undefined, { TZ: 'UTC', LC_ALL: 'C' }).trim();
  writeFileSync(path.join(dir, 'owner.json'), JSON.stringify({ ...owner, pid: process.pid, start: self, startTz: 'UTC' }));
  const live = light(fx, ['open', 'zoom-lens', '--no-install', '--resume', op.operation]);
  assert.notEqual(live.status, 0, live.out);
  assert.match(live.out, /cannot be proven to have exited/);
  // Reused PID: the PID is alive but belongs to a different incarnation -> proven gone, resumes.
  writeFileSync(path.join(dir, 'owner.json'), JSON.stringify({ ...owner, pid: process.pid, start: 'Thu Jan  1 00:00:00 1970', startTz: 'UTC' }));
  const resumed = light(fx, ['open', 'zoom-lens', '--no-install', '--resume', op.operation]);
  assert.equal(resumed.status, 0, resumed.out);
  assert.ok(!existsSync(dir), 'lease not released');
});

test('install is serialized with retirement and re-reads the record under its lease', () => {
  const fx = makeDonor();
  assert.equal(light(fx, ['open', 'zoom-lens', '--no-install']).status, 0);
  const tree = path.join(fx.root, 'trees/zoom-lens');
  const log = path.join(fx.parent, 'install.log');
  // Barrier: an install arrives while the retirement holds its leases and the record still says ready.
  const r = lightHooked(fx, { runAt: { point: 'retire-leased', args: ['install', '--deps', repo], cwd: tree, log } }, ['remove', 'zoom-lens']);
  assert.equal(r.status, 0, r.out);
  const installed = readFileSync(log, 'utf8');
  assert.match(installed, /^status 1/, installed);
  assert.match(installed, /locked/);
  const op = readOp(fx, 'zoom-lens');
  assert.equal(op.phase, 'retired', 'a stale install resurrected the retired operation');
  assert.equal(op.depsDir, undefined);
  // Positive control: after restore the same install succeeds and is recorded.
  assert.equal(light(fx, ['restore', 'zoom-lens']).status, 0);
  const ok = lightIn(tree, ['install', '--deps', repo]);
  assert.equal(ok.status, 0, ok.out);
  assert.equal(readOp(fx, 'zoom-lens').depsDir, repo);
});

test('benchmark evidence is written only to an owned external path', () => {
  const fx = makeDonor();
  const bench = path.join(repo, 'scripts/light/benchmark.mjs');
  for (const out of [path.join(fx.donor, 'bench-out'), path.join(repo, '.light-bench-out')]) {
    const r = sh(process.execPath, [bench, '--donor', fx.donor, '--sha', fx.base, '--runs', '1', '--out', out], fx.donor);
    assert.equal(r.status, 64, r.out);
    assert.match(r.out, /overlaps/);
    assert.ok(!existsSync(out), `${out} was created`);
  }
});
