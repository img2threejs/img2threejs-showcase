// Repair round 2 (review 77d9dbbc): retaining retirement, operation-bound leases and read-only
// preflight. Each test pairs the failing invariant with a positive control. Crash points, barriers
// and late writes are injected only through tests/light/harness.mjs. Synthetic donors only.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { harness, light, lightHooked, lightIn, makeDonor, must, plantClaim, recoverInterrupted, repo, sh, slotOf } from './fixture.mjs';
import * as store from '../../scripts/light/git-store.mjs';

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
    assert.match(light(fx, ['list']).out, /zoom-lens\tretiring\t.*retirement paused .*Continue: npm run light -- remove zoom-lens --resume /);
    // Its leases stay until the checked recovery; the continue command is refused meanwhile.
    const held = light(fx, ['remove', 'zoom-lens', '--resume', op.operation]);
    assert.notEqual(held.status, 0, held.out);
    assert.match(held.out, /locked.*recover slug-zoom-lens --token/);
    assert.equal(readOp(fx, 'zoom-lens').phase, 'retiring');
    assert.deepEqual(recoverInterrupted(fx).sort(), ['gen-zoom-lens', 'serve-zoom-lens', 'slug-zoom-lens']);
    const resumed = light(fx, ['remove', 'zoom-lens', '--resume', op.operation]);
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
  recoverInterrupted(fx);
  const r = light(fx, ['remove', 'zoom-lens', '--resume', op.operation]);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /foreign-workspace|retire-unverified/);
  assert.equal(readOp(fx, 'zoom-lens').phase, 'retiring', 'absence of the original path was treated as completion');
  assert.ok(existsSync(path.join(op.retirement.tree, lens)));
  // Positive control: once the registration is intact again the same command completes.
  writeFileSync(pointer, good);
  assert.equal(light(fx, ['remove', 'zoom-lens', '--resume', op.operation]).status, 0);
});

test('one derived slot: donor and its linked worktree use <home>/.img2threejs-light-<inode>; no sibling root, no custom placement', () => {
  const fx = makeDonor();
  // Legacy sibling of the superseded tool: reported, never used or required to be absent.
  mkdirSync(path.join(fx.parent, 'donor.light'));
  writeFileSync(path.join(fx.parent, 'donor.light/keep.txt'), 'old data');
  const occupied = path.join(fx.parent, 'occupied');
  mkdirSync(occupied);
  const custom = light(fx, ['open', 'zoom-lens', '--no-install', '--path', occupied]);
  assert.equal(custom.status, 64, custom.out);
  assert.ok(!existsSync(fx.root), 'namespace created before the placement refusal');
  const r = light(fx, ['open', 'zoom-lens', '--no-install']);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /donor\.light was made by an older light tool/);
  assert.equal(fx.root, slotOf(fx.home, path.join(fx.donor, '.git')));
  const marker = JSON.parse(readFileSync(path.join(fx.root, 'namespace.json'), 'utf8'));
  assert.equal(marker.schemaVersion, 2);
  assert.equal(marker.donorCommonDir, path.join(fx.donor, '.git'));
  assert.equal(marker.root, fx.root);
  assert.match(marker.birthtimeNs, /^[0-9]+$/);
  assert.match(marker.namespace, /^[0-9a-f-]{36}$/);
  assert.equal(readFileSync(path.join(fx.parent, 'donor.light/keep.txt'), 'utf8'), 'old data');
  assert.deepEqual(must('ls', ['-A', fx.parent]).split('\n').filter(Boolean).sort(), ['donor', 'donor.light', 'home', 'occupied']);
  // A linked worktree of the same clone resolves the same slot.
  const linked = path.join(fx.parent, 'linked');
  must('git', ['worktree', 'add', '-q', '--detach', linked, 'HEAD'], fx.donor);
  const fromLinked = light({ ...fx, cwd: linked }, ['new', 'linked-box', 'Linked', 'object', '--no-install']);
  assert.equal(fromLinked.status, 0, fromLinked.out);
  assert.ok(existsSync(path.join(fx.root, 'trees/linked-box')));
  assert.deepEqual(readdirSync(fx.home), [path.basename(fx.root)]);
});

test('a moved clone, a schema-1 root, an unreadable or conflicting slot and a promisor/shallow marker are refused before any write', () => {
  const fx = makeDonor();
  assert.equal(light(fx, ['open', 'zoom-lens', '--no-install']).status, 0);
  // Same-volume rename keeps the inode: the same slot is found and refused on path drift.
  const moved = path.join(fx.parent, 'moved-donor');
  renameSync(fx.donor, moved);
  const before = must('ls', ['-AR', fx.root]);
  const r = light({ ...fx, donor: moved }, ['list']);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /root-moved[\s\S]*move the clone back/);
  assert.equal(must('ls', ['-AR', fx.root]), before, 'slot changed on refusal');
  renameSync(moved, fx.donor);
  assert.equal(light(fx, ['list']).status, 0, 'positive control after moving back');
  // A schema-1 marker is legacy: left untouched.
  const legacy = makeDonor();
  mkdirSync(legacy.root);
  writeFileSync(path.join(legacy.root, 'namespace.json'), JSON.stringify({ schemaVersion: 1 }));
  assert.match(light(legacy, ['open', 'zoom-lens', '--no-install']).out, /legacy-root/);
  assert.deepEqual(readdirSync(legacy.root), ['namespace.json']);
  // Another slot in the home recording this clone's path (a different clone was there) blocks allocation.
  const conflict = makeDonor();
  const stale = path.join(conflict.home, '.img2threejs-light-1');
  mkdirSync(stale);
  writeFileSync(path.join(stale, 'namespace.json'), JSON.stringify({ schemaVersion: 2, donorCommonDir: path.join(conflict.donor, '.git'), inode: '1' }));
  assert.match(light(conflict, ['open', 'zoom-lens', '--no-install']).out, /root-conflict/);
  assert.ok(!existsSync(conflict.root));
  writeFileSync(path.join(stale, 'namespace.json'), '{not json');
  assert.match(light(conflict, ['open', 'zoom-lens', '--no-install']).out, /root-ambiguous/);
  assert.ok(!existsSync(conflict.root));
  // Healthy counterpart: a slot whose name does not match the exact pattern is ignored.
  renameSync(stale, path.join(conflict.home, '.img2threejs-light-1.aside'));
  assert.equal(light(conflict, ['open', 'zoom-lens', '--no-install']).status, 0);
  // Marker-only promisor pack and a shallow file: refused with no slot or journal.
  for (const [name, file] of [['promisor', 'objects/pack/pack-0000000000000000000000000000000000000000.promisor'], ['shallow', 'shallow']]) {
    const bad = makeDonor();
    mkdirSync(path.dirname(path.join(bad.donor, '.git', file)), { recursive: true });
    writeFileSync(path.join(bad.donor, '.git', file), '');
    const refused = light(bad, ['open', 'zoom-lens', '--no-install']);
    assert.notEqual(refused.status, 0, refused.out);
    assert.match(refused.out, name === 'promisor' ? /donor-promisor/ : /donor-shallow/);
    assert.deepEqual(readdirSync(bad.home), [], `${name}: wrote into the home`);
  }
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
  const a = lightHooked(fx, { runAt: { point: 'root-before-publish', args: ['open', 'zoom-lens', '--no-install'], cwd: fx.donor, log } },
    ['new', 'cold-a', 'Cold A', 'object', '--no-install']);
  assert.match(readFileSync(log, 'utf8'), /^status 0/, readFileSync(log, 'utf8'));
  assert.equal(a.status, 0, a.out);
  assert.equal(readOp(fx, 'cold-a').phase, 'ready');
  assert.equal(readOp(fx, 'zoom-lens').phase, 'ready');
  assert.ok(!must('ls', ['-a', fx.home]).includes('.pending-'), 'pending skeleton left behind');
});

test('NUL-safe registrations: a root inside a linked worktree whose path has a newline is refused', () => {
  const fx = makeDonor();
  const linked = path.join(fx.parent, 'link\nwt');
  must('git', ['worktree', 'add', '-q', '--detach', linked, 'HEAD'], fx.donor);
  // The account home inside a linked worktree (NUL-safe registration inventory) is refused.
  const inside = path.join(linked, 'home-inside');
  mkdirSync(inside);
  const r = light({ ...fx, home: inside }, ['open', 'zoom-lens', '--no-install']);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /home-unsupported/);
  assert.deepEqual(readdirSync(inside), []);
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
  recoverInterrupted(fx);
  assert.equal(light(fx, ['open', 'zoom-lens', '--no-install', '--resume', op.operation]).status, 0);
});

test('resume re-verifies selected content before ready', () => {
  const fx = makeDonor();
  assert.equal(lightHooked(fx, { exitAfterPhase: 'materialized' }, ['open', 'zoom-lens', '--no-install']).status, 75);
  const op = readOp(fx, 'zoom-lens');
  const file = path.join(op.target, lens);
  const good = readFileSync(file);
  writeFileSync(file, Buffer.concat([good, Buffer.from('\n// changed before ready\n')]));
  recoverInterrupted(fx);
  const r = light(fx, ['open', 'zoom-lens', '--no-install', '--resume', op.operation]);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /resume-unsafe/);
  assert.equal(readOp(fx, 'zoom-lens').phase, 'materialized');
  assert.ok(readFileSync(file, 'utf8').endsWith('// changed before ready\n'), 'user bytes changed');
  writeFileSync(file, good);
  assert.equal(light(fx, ['open', 'zoom-lens', '--no-install', '--resume', op.operation]).status, 0);
});

/** A claim held by a given owner (test tampering: the previous log is moved aside intact). */
const plantLease = (fx, name, owner) => plantClaim(fx, name, { token: '00000000-0000-4000-8000-00000000d1ed', ...owner });
const ownerOf = (fx, name) => store.leaseOwner(fx.root, name);
const deadPid = () => Number(must(process.execPath, ['-e', 'process.stdout.write(String(process.pid))']));

test('leases: a resume never takes over a lease, not even a gone owner of another operation; recovery needs its token', () => {
  const fx = makeDonor();
  assert.equal(lightHooked(fx, { exitAfterPhase: 'registered' }, ['open', 'zoom-lens', '--no-install']).status, 75);
  const op = readOp(fx, 'zoom-lens');
  // The crashed process's own slug lease is replaced by one from another (dead) operation.
  const saved = ownerOf(fx, 'slug-zoom-lens');
  plantLease(fx, 'slug-zoom-lens', { pid: deadPid(), boot: saved.boot, operation: 'another-operation' });
  const r = light(fx, ['open', 'zoom-lens', '--no-install', '--resume', op.operation]);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /locked.*another-operation.*proven gone.*recover slug-zoom-lens --token 00000000-0000-4000-8000-00000000d1ed/);
  assert.equal(ownerOf(fx, 'slug-zoom-lens').operation, 'another-operation', 'foreign lease taken over');
  assert.equal(readOp(fx, 'zoom-lens').phase, 'registered');
  // A recover naming the crashed operation's own token does not clear another holder.
  const wrong = light(fx, ['recover', 'slug-zoom-lens', '--token', saved.token]);
  assert.notEqual(wrong.status, 0, wrong.out);
  assert.match(wrong.out, /recover-refused/);
  assert.equal(ownerOf(fx, 'slug-zoom-lens').operation, 'another-operation');
  // Positive control: the listed checked recovery retains the record, then the resume completes.
  assert.ok(recoverInterrupted(fx).includes('slug-zoom-lens'));
  const kept = store.readClaims(fx.root, 'slug-zoom-lens').records;
  assert.deepEqual([kept[0].operation, kept[0].token, kept[1].by, kept[1].claim.token], ['another-operation', '00000000-0000-4000-8000-00000000d1ed', 'recover', '00000000-0000-4000-8000-00000000d1ed']);
  const resumed = light(fx, ['open', 'zoom-lens', '--no-install', '--resume', op.operation]);
  assert.equal(resumed.status, 0, resumed.out);
});

test('leases: a running PID (reused or not) is never proven gone; another boot is, and only then recovers', () => {
  const fx = makeDonor();
  assert.equal(lightHooked(fx, { exitAfterPhase: 'registered' }, ['open', 'zoom-lens', '--no-install']).status, 75);
  const op = readOp(fx, 'zoom-lens');
  const owner = ownerOf(fx, 'slug-zoom-lens');
  assert.match(owner.boot, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  // Live (or reused) PID on this boot: this test process -> refused, recovery refused, nothing changed.
  const { kind, v, seq, key, namespace, prev, sum, slot, slotDigest, ...fields } = owner;
  plantLease(fx, 'slug-zoom-lens', { ...fields, pid: process.pid });
  const live = light(fx, ['open', 'zoom-lens', '--no-install', '--resume', op.operation]);
  assert.notEqual(live.status, 0, live.out);
  assert.match(live.out, /cannot be proven to have exited/);
  const refused = light(fx, ['recover', 'slug-zoom-lens', '--token', owner.token]);
  assert.notEqual(refused.status, 0, refused.out);
  assert.match(refused.out, /recover-refused.*running/);
  assert.equal(ownerOf(fx, 'slug-zoom-lens').pid, process.pid);
  // No boot recorded (or an invalid one): never gone, whatever the PID.
  plantLease(fx, 'slug-zoom-lens', { ...fields, pid: deadPid(), boot: undefined });
  assert.match(light(fx, ['recover', 'slug-zoom-lens', '--token', owner.token]).out, /recover-refused.*not provably gone/);
  // Another boot: proven gone even though the PID now runs here; the checked recovery then resumes.
  const other = `${owner.boot[0] === '0' ? '1' : '0'}${owner.boot.slice(1)}`;
  plantLease(fx, 'slug-zoom-lens', { ...fields, pid: process.pid, boot: other });
  assert.ok(recoverInterrupted(fx).includes('slug-zoom-lens'));
  const resumed = light(fx, ['open', 'zoom-lens', '--no-install', '--resume', op.operation]);
  assert.equal(resumed.status, 0, resumed.out);
  assert.equal(ownerOf(fx, 'slug-zoom-lens'), null, 'lease not released');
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

test('S3 kill during a bound Git child: the parent gone is not enough; once the exact child is gone, checked recovery and the exact resume keep staged bytes, registration and branch', async () => {
  const fx = makeDonor();
  const ready = path.join(fx.parent, 'child.ready');
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const parent = spawn(process.execPath, [harness, JSON.stringify({ home: fx.home, holdChild: { label: 'git worktree add', ready } }), 'open', 'zoom-lens', '--no-install'], { cwd: fx.donor, stdio: 'ignore' });
  let parentExited = false;
  const exited = new Promise((resolve) => parent.once('exit', (code) => { parentExited = true; resolve(code); }));
  while (!existsSync(ready) && !parentExited) await sleep(50);
  assert.ok(existsSync(ready), 'the worktree add child was not launched through the claim-bound launcher');
  parent.kill('SIGKILL');
  await exited;
  const op = readOp(fx, 'zoom-lens');
  assert.equal(op.phase, 'reserved');
  const held = ownerOf(fx, 'slug-zoom-lens');
  assert.equal(held.operation, op.operation);
  const [start] = store.readClaims(fx.root, 'slug-zoom-lens').children;
  assert.deepEqual([start.child.label, start.child.region, start.operation], ['git worktree add', op.target, op.operation]);
  const childPid = Number(readFileSync(start.child.pidFile, 'utf8'));
  try {
    assert.match(light(fx, ['list']).out, /^lease\tslug-zoom-lens\tgone\t.*unfinished child: git worktree add/m);
    const r = light(fx, ['recover', 'slug-zoom-lens', '--token', held.token]);
    assert.notEqual(r.status, 0, r.out);
    assert.match(r.out, /recover-refused.*child git worktree add .*still running/);
    assert.equal(ownerOf(fx, 'slug-zoom-lens').token, held.token, 'refused recovery changed the claim');
    assert.match(light(fx, ['open', 'zoom-lens', '--no-install', '--resume', op.operation]).out, /locked/);
  } finally { process.kill(childPid, 'SIGKILL'); }
  while (store.ownerState({ pid: childPid, boot: held.boot }) !== 'gone') await sleep(20);
  recoverInterrupted(fx);
  const finish = store.readClaims(fx.root, 'slug-zoom-lens').records.at(-1);
  assert.deepEqual([finish.by, finish.evidence.phase, finish.proof.children.map((c) => c.pid)], ['recover', 'reserved', [childPid]]);
  const resumed = light(fx, ['open', 'zoom-lens', '--no-install', '--resume', op.operation]);
  assert.equal(resumed.status, 0, resumed.out);
  const done = readOp(fx, 'zoom-lens');
  assert.equal(done.phase, 'ready');
  assert.ok(registered(fx).includes(done.target));
  assert.equal(storeGit(fx, 'rev-parse', `refs/heads/${done.branch}`), done.base);
  // A legitimate staged edit survives a ready re-entry byte for byte.
  const file = path.join(done.target, lens);
  writeFileSync(file, `${readFileSync(file, 'utf8')}// staged by the author\n`);
  must('git', ['add', lens], done.target);
  const staged = readFileSync(file);
  const again = light(fx, ['open', 'zoom-lens', '--no-install', '--resume', op.operation]);
  assert.equal(again.status, 0, again.out);
  assert.match(again.out, /already ready/);
  assert.deepEqual(readFileSync(file), staged);
  assert.match(must('git', ['diff', '--cached', '--name-only'], done.target), /zoom-lens\/parts\.ts/);
  assert.equal(storeGit(fx, 'rev-parse', `refs/heads/${done.branch}`), done.base);
  assert.deepEqual(store.leases(fx.root), []);
});
