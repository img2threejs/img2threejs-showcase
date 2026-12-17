// e9273 repair 1 (review 2ee6b822): the four reproduced foundation defects, each with a positive
// control. Synthetic, remote-less donors and disposable injected homes only; no owner paths.
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { files, light, lightHooked, makeDonor, must, recoverInterrupted, sh } from './fixture.mjs';
import * as store from '../../scripts/light/git-store.mjs';

const opPath = (fx, slug) => path.join(fx.root, 'ops', `${slug}.json`);
const readOp = (fx, slug) => JSON.parse(readFileSync(opPath(fx, slug), 'utf8'));
const slots = (fx) => readdirSync(fx.home).filter((name) => store.slotPattern.test(name)).sort();
const storeGit = (fx) => path.join(fx.root, 'store.git');
const hasRef = (fx, branch) => existsSync(storeGit(fx))
  && sh('git', ['--git-dir', storeGit(fx), 'show-ref', '--verify', '--quiet', `refs/heads/${branch}`]).status === 0;

// ---------------------------------------------------------------- P1 private donor

test('e9273 P1 a private light tree never donates a second slot; an ordinary linked worktree shares the clone slot', () => {
  const fx = makeDonor();
  const outer = light(fx, ['open', 'zoom-lens', '--no-install']);
  assert.equal(outer.status, 0, outer.out);
  assert.deepEqual(slots(fx), [path.basename(fx.root)]);
  const inside = { ...fx, cwd: path.join(fx.root, 'trees', 'zoom-lens') };
  const listed = light(inside, ['list']);
  assert.notEqual(listed.status, 0, listed.out);
  assert.match(listed.out, /donor-private/);
  assert.ok(listed.out.includes(path.join(fx.donor, '.git')), `list must name the owning clone:\n${listed.out}`);
  for (const args of [['new', 'nested-box', 'Nested Box', 'object', '--no-install'], ['open', 'zoom-lens', '--no-install']]) {
    const r = light(inside, args);
    assert.notEqual(r.status, 0, r.out);
    assert.match(r.out, /donor-private/);
  }
  assert.deepEqual(slots(fx), [path.basename(fx.root)], 'a nested slot was allocated');
  assert.ok(!existsSync(opPath(fx, 'nested-box')));
  // Control: an ordinary linked worktree of the clone resolves the same, single slot.
  const linked = path.join(fx.parent, 'linked');
  must('git', ['worktree', 'add', '-q', '--detach', linked, 'HEAD'], fx.donor);
  const viaLinked = { ...fx, cwd: linked };
  const list2 = light(viaLinked, ['list']);
  assert.equal(list2.status, 0, list2.out);
  assert.match(list2.out, /zoom-lens\tready/);
  const made = light(viaLinked, ['new', 'other-box', 'Other Box', 'object', '--no-install']);
  assert.equal(made.status, 0, made.out);
  assert.equal(readOp(fx, 'other-box').phase, 'ready');
  assert.deepEqual(slots(fx), [path.basename(fx.root)]);
});

// ---------------------------------------------------------------- P1 pending branch

const pendingCases = [
  ['same branch', 'feat/x', 'feat/x'],
  ['case-folded branch', 'feat/x', 'Feat/X'],
  ['descendant ref', 'feat/x', 'feat/x/y'],
  ['ancestor ref', 'feat/x/y', 'feat/x'],
];
for (const [label, branchA, branchB] of pendingCases) {
  test(`e9273 P1 pending branch (${label}): a distinct slug cannot take it before or after recovery; the owner resumes`, () => {
    const fx = makeDonor();
    const crashed = lightHooked(fx, { exitAt: 'slug-leased' }, ['new', 'alpha', 'Alpha', 'object', '--no-install', '--branch', branchA]);
    assert.equal(crashed.status, 75, crashed.out);
    const loserLeavesNothing = (when) => {
      const r = light(fx, ['new', 'beta', 'Beta', 'object', '--no-install', '--branch', branchB]);
      assert.notEqual(r.status, 0, `${when}: ${r.out}`);
      assert.match(r.out, /intent-unresolved/, when);
      assert.ok(!existsSync(opPath(fx, 'beta')), `${when}: loser journaled`);
      assert.ok(!existsSync(path.join(fx.root, 'trees', 'beta')), `${when}: loser left a path`);
      assert.ok(!hasRef(fx, branchB), `${when}: loser created its branch`);
      assert.ok(!store.readClaims(fx.root, 'slug-beta').records.length, `${when}: loser published a slug intent`);
      return r;
    };
    loserLeavesNothing('before recovery');
    recoverInterrupted(fx);
    const after = loserLeavesNothing('after recovery');
    const operation = /--resume (\S+)/.exec(after.out)[1];
    const resumed = light(fx, ['new', 'alpha', 'Alpha', 'object', '--no-install', '--branch', branchA, '--base', fx.base, '--resume', operation]);
    assert.equal(resumed.status, 0, resumed.out);
    assert.equal(readOp(fx, 'alpha').phase, 'ready');
    assert.ok(hasRef(fx, branchA));
    // Once A is complete, its existing ref (never overwritten) still refuses B.
    const later = light(fx, ['new', 'beta', 'Beta', 'object', '--no-install', '--branch', branchB]);
    assert.notEqual(later.status, 0, later.out);
    assert.match(later.out, /branch-exists/);
  });
}

test('e9273 P1 pending branch: a live holder (true barrier) keeps a conflicting distinct slug out; control: unrelated branch succeeds', () => {
  const fx = makeDonor();
  const log = path.join(fx.parent, 'barrier.log');
  const a = lightHooked(fx, { runAt: { point: 'slug-leased', args: ['new', 'beta', 'Beta', 'object', '--no-install', '--branch', 'feat/x/y'], cwd: fx.donor, log } },
    ['new', 'alpha', 'Alpha', 'object', '--no-install', '--branch', 'feat/x']);
  assert.equal(a.status, 0, a.out);
  const seen = readFileSync(log, 'utf8');
  assert.match(seen, /^status 1\n/, seen);
  assert.match(seen, /intent-unresolved/);
  assert.ok(!existsSync(opPath(fx, 'beta')));
  assert.ok(!hasRef(fx, 'feat/x/y'));
  const control = light(fx, ['new', 'gamma', 'Gamma', 'object', '--no-install', '--branch', 'feat/z']);
  assert.equal(control.status, 0, control.out);
});

// ---------------------------------------------------------------- P1 read-tree re-entry

function killedAfterReadTree() {
  const fx = makeDonor();
  const killed = lightHooked(fx, { killAt: { point: 'child-exited', label: 'git read-tree' } }, ['open', 'zoom-lens', '--no-install']);
  assert.equal(killed.status, null, killed.out);
  const op = readOp(fx, 'zoom-lens');
  assert.equal(op.phase, 'registered', 'the kill must land between read-tree and its journal record');
  const tree = path.join(fx.root, 'trees', 'zoom-lens');
  assert.deepEqual(files(tree), [...op.paths].sort(), 'read-tree had completed the selection');
  return { fx, op, tree };
}
const readTrees = (fx) => store.readClaims(fx.root, 'slug-zoom-lens').records.filter((r) => r.kind === 'child-start' && r.child.label.startsWith('git read-tree')).length;

test('e9273 P1 SIGKILL after a completed read-tree: the verified complete tree advances by journal only', () => {
  const { fx, op, tree } = killedAfterReadTree();
  const before = Object.fromEntries(op.paths.map((name) => [name, readFileSync(path.join(tree, name))]));
  recoverInterrupted(fx);
  const resumed = light(fx, ['open', 'zoom-lens', '--no-install', '--resume', op.operation]);
  assert.equal(resumed.status, 0, resumed.out);
  const now = readOp(fx, 'zoom-lens');
  assert.equal(now.phase, 'ready');
  assert.ok(now.history.includes('materialized'));
  assert.equal(now.readTreeReconciled, true);
  assert.equal(readTrees(fx), 1, 'read-tree was repeated');
  for (const [name, bytes] of Object.entries(before)) assert.ok(readFileSync(path.join(tree, name)).equals(bytes), name);
  assert.deepEqual(sh('git', ['status', '--porcelain'], tree).stdout, '');
});

for (const [label, spoil] of [
  ['dirty selected file', (tree, op) => appendFileSync(path.join(tree, op.paths[0]), '\n// user edit\n')],
  ['unknown file', (tree) => writeFileSync(path.join(tree, 'notes-379.txt'), 'mine')],
  ['missing selected file', (tree, op) => sh('rm', [path.join(tree, op.paths.at(-1))])],
]) {
  test(`e9273 P1 SIGKILL after read-tree, then ${label}: resume refuses and changes nothing`, () => {
    const { fx, op, tree } = killedAfterReadTree();
    spoil(tree, op);
    const snapshot = Object.fromEntries(files(tree).map((name) => [name, readFileSync(path.join(tree, name))]));
    recoverInterrupted(fx);
    const r = light(fx, ['open', 'zoom-lens', '--no-install', '--resume', op.operation]);
    assert.notEqual(r.status, 0, r.out);
    assert.match(r.out, /resume-unsafe/);
    assert.equal(readOp(fx, 'zoom-lens').phase, 'registered');
    assert.deepEqual(files(tree), Object.keys(snapshot).sort());
    for (const [name, bytes] of Object.entries(snapshot)) assert.ok(readFileSync(path.join(tree, name)).equals(bytes), name);
    assert.equal(readTrees(fx), 1);
  });
}

// ---------------------------------------------------------------- P1 donor layout preflight

for (const [label, plant] of [
  ['unrecognized object metadata', (objects) => writeFileSync(path.join(objects, 'info', 'unknown-379'), 'inert')],
  ['unpaired pack', (objects) => { mkdirSync(path.join(objects, 'pack'), { recursive: true }); writeFileSync(path.join(objects, 'pack', `pack-${'a'.repeat(40)}.pack`), 'inert'); }],
  ['non-regular loose object', (objects) => mkdirSync(path.join(objects, 'ab', 'c'.repeat(38)), { recursive: true })],
]) {
  test(`e9273 P1 donor layout (${label}) is refused before any root, namespace or journal; a valid clone opens`, () => {
    const fx = makeDonor();
    plant(path.join(fx.donor, '.git', 'objects'));
    const r = light(fx, ['open', 'zoom-lens', '--no-install']);
    assert.notEqual(r.status, 0, r.out);
    assert.match(r.out, /donor-object-layout/);
    assert.deepEqual(readdirSync(fx.home), [], 'a root was created for a known-unsupported donor');
    const control = makeDonor();
    const ok = light(control, ['open', 'zoom-lens', '--no-install']);
    assert.equal(ok.status, 0, ok.out);
  });
}

// ---------------------------------------------------------------- interrupted remove/restore

test('e9273 interrupted remove/restore continue only with their exact operation id; missing or unrelated ids change nothing', () => {
  const fx = makeDonor();
  assert.equal(light(fx, ['open', 'zoom-lens', '--no-install']).status, 0);
  const operation = readOp(fx, 'zoom-lens').operation;
  const unrelated = '00000000-0000-4000-8000-000000000379';
  const refusedUnchanged = (args, phase) => {
    const before = readFileSync(opPath(fx, 'zoom-lens'));
    const r = light(fx, args);
    assert.notEqual(r.status, 0, r.out);
    assert.match(r.out, /resume-mismatch/);
    assert.ok(readFileSync(opPath(fx, 'zoom-lens')).equals(before), 'journal changed');
    assert.equal(readOp(fx, 'zoom-lens').phase, phase);
    return r;
  };
  // A fresh remove with an unrelated id is refused too.
  refusedUnchanged(['remove', 'zoom-lens', '--resume', unrelated], 'ready');
  const cut = lightHooked(fx, { exitAt: 'retire-after-move' }, ['remove', 'zoom-lens']);
  assert.equal(cut.status, 75, cut.out);
  assert.equal(readOp(fx, 'zoom-lens').phase, 'retiring');
  recoverInterrupted(fx);
  assert.match(light(fx, ['list']).out, new RegExp(`remove zoom-lens --resume ${operation}`));
  const missing = refusedUnchanged(['remove', 'zoom-lens'], 'retiring');
  assert.ok(missing.out.includes(`--resume ${operation}`), missing.out);
  refusedUnchanged(['remove', 'zoom-lens', '--resume', unrelated], 'retiring');
  const removed = light(fx, ['remove', 'zoom-lens', '--resume', operation]);
  assert.equal(removed.status, 0, removed.out);
  assert.equal(readOp(fx, 'zoom-lens').phase, 'retired');
  const cut2 = lightHooked(fx, { exitAt: 'restore-moved' }, ['restore', 'zoom-lens']);
  assert.equal(cut2.status, 75, cut2.out);
  assert.equal(readOp(fx, 'zoom-lens').phase, 'restoring');
  recoverInterrupted(fx);
  refusedUnchanged(['restore', 'zoom-lens'], 'restoring');
  refusedUnchanged(['restore', 'zoom-lens', '--resume', unrelated], 'restoring');
  const restored = light(fx, ['restore', 'zoom-lens', '--resume', operation]);
  assert.equal(restored.status, 0, restored.out);
  assert.equal(readOp(fx, 'zoom-lens').phase, 'ready');
  // Control: ordinary fresh remove/restore need no id.
  assert.equal(light(fx, ['remove', 'zoom-lens']).status, 0);
  assert.equal(light(fx, ['restore', 'zoom-lens']).status, 0);
  assert.equal(readOp(fx, 'zoom-lens').phase, 'ready');
});
