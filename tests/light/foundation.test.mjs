// e9273 repair 1 (review 2ee6b822): the four reproduced foundation defects, each with a positive
// control. Synthetic, remote-less donors and disposable injected homes only; no owner paths.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { appendFileSync, chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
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

// ---------------------------------------------------------------- e9273 repair 2: registered endpoint
//
// Review 4c84c517: a `registered` retry decided from the visible inventory alone. Index and working
// tree are one endpoint: a pointer-only tree with any index state (an author's staged entry, or a
// completed index whose files were moved away) is refused before sparse config, patterns or index
// are touched, and a fully materialized tree is accepted only in its exact checkout representation
// (including a pinned `text eol=crlf` rule). Synthetic donors and disposable homes only.

const indexBytes = (op) => (existsSync(path.join(op.gitdir, 'index')) ? readFileSync(path.join(op.gitdir, 'index')) : null);
const perTreeAdmin = (op) => Object.fromEntries(['config.worktree', 'info/sparse-checkout', 'index']
  .map((name) => [name, existsSync(path.join(op.gitdir, name)) ? readFileSync(path.join(op.gitdir, name)).toString('base64') : null]));
const treeBytes = (tree) => Object.fromEntries(files(tree).map((name) => [name, readFileSync(path.join(tree, name)).toString('base64')]));

function stoppedRegistered() {
  const fx = makeDonor();
  const cut = lightHooked(fx, { exitAfterPhase: 'registered' }, ['open', 'zoom-lens', '--no-install']);
  assert.equal(cut.status, 75, cut.out);
  const op = readOp(fx, 'zoom-lens');
  assert.equal(op.phase, 'registered');
  const tree = path.join(fx.root, 'trees', 'zoom-lens');
  assert.deepEqual(readdirSync(tree), ['.git'], 'the registration must be pointer-only');
  assert.equal(indexBytes(op), null, 'a fresh no-checkout registration has no index');
  recoverInterrupted(fx);
  return { fx, op, tree };
}

function refusesUntouched(fx, op, tree, { readTreesBefore }) {
  const admin = perTreeAdmin(op);
  const visible = treeBytes(tree);
  const journalBytes = readFileSync(opPath(fx, 'zoom-lens'));
  const r = light(fx, ['open', 'zoom-lens', '--no-install', '--resume', op.operation]);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /resume-unsafe/);
  assert.equal(readOp(fx, 'zoom-lens').phase, 'registered');
  assert.ok(readFileSync(opPath(fx, 'zoom-lens')).equals(journalBytes), 'journal advanced');
  assert.deepEqual(perTreeAdmin(op), admin, 'index, sparse config or patterns were touched');
  assert.deepEqual(treeBytes(tree), visible, 'working tree content changed');
  assert.equal(readTrees(fx), readTreesBefore, 'read-tree ran again');
  return r;
}

test('e9273 r2 control: a pointer-only registration with no index materializes exactly once on resume', () => {
  const { fx, op, tree } = stoppedRegistered();
  const r = light(fx, ['open', 'zoom-lens', '--no-install', '--resume', op.operation]);
  assert.equal(r.status, 0, r.out);
  assert.equal(readOp(fx, 'zoom-lens').phase, 'ready');
  assert.equal(readTrees(fx), 1);
  assert.deepEqual(files(tree), [...op.paths].sort());
  // The transaction leaves only Git's own entries: no lock, no private index.
  assert.deepEqual(readdirSync(op.gitdir).filter((n) => /lock$|^light-index-/.test(n)), []);
  assert.equal(sh('git', ['status', '--porcelain'], tree).stdout, '');
});

test('e9273 r2 staged-only entry behind a pointer-only tree (working copy backed up) is refused with the index untouched', () => {
  const { fx, op, tree } = stoppedRegistered();
  writeFileSync(path.join(tree, 'fixture-note.txt'), 'synthetic staged note 379\n');
  must('git', ['add', 'fixture-note.txt'], tree);
  const backup = path.join(fx.parent, 'backup-note.txt');
  renameSync(path.join(tree, 'fixture-note.txt'), backup);
  assert.deepEqual(readdirSync(tree), ['.git']);
  refusesUntouched(fx, op, tree, { readTreesBefore: 0 });
  assert.equal(must('git', ['show', ':fixture-note.txt'], tree), 'synthetic staged note 379\n', 'the staged entry was discarded');
  assert.equal(readFileSync(backup, 'utf8'), 'synthetic staged note 379\n');
});

test('e9273 r2 staged entry with a different visible copy is refused with index and content untouched', () => {
  const { fx, op, tree } = stoppedRegistered();
  writeFileSync(path.join(tree, 'fixture-note.txt'), 'staged version\n');
  must('git', ['add', 'fixture-note.txt'], tree);
  writeFileSync(path.join(tree, 'fixture-note.txt'), 'different visible version\n');
  refusesUntouched(fx, op, tree, { readTreesBefore: 0 });
  assert.equal(must('git', ['show', ':fixture-note.txt'], tree), 'staged version\n');
});

test('e9273 r2 completed index whose files were all moved away: no second read-tree, nothing changed', () => {
  const { fx, op, tree } = killedAfterReadTree();
  const backup = path.join(fx.parent, 'backup-tree');
  mkdirSync(backup);
  for (const name of readdirSync(tree)) if (name !== '.git') renameSync(path.join(tree, name), path.join(backup, name));
  assert.deepEqual(readdirSync(tree), ['.git']);
  recoverInterrupted(fx);
  refusesUntouched(fx, op, tree, { readTreesBefore: 1 });
  assert.deepEqual(files(backup), [...op.paths].sort(), 'backup changed');
});

for (const [label, spoil] of [
  ['an unselected entry marked assume-unchanged', (tree) => must('git', ['update-index', '--assume-unchanged', 'other.html'], tree)],
  ['a selected entry marked assume-unchanged', (tree, op) => must('git', ['update-index', '--assume-unchanged', op.paths[0]], tree)],
  ['a selected file made executable', (tree, op) => chmodSync(path.join(tree, op.paths[0]), 0o755)],
]) {
  test(`e9273 r2 completed read-tree with ${label}: refused, index bits and bytes untouched`, () => {
    const { fx, op, tree } = completedIndexState();
    spoil(tree, op);
    refusesUntouched(fx, op, tree, { readTreesBefore: 1 });
  });
}

// ---------------------------------------------------------------- e9273 repair 2: checkout representation

const crlfRule = { '.gitattributes': 'src/styles.css text eol=crlf\n' };
/**
 * A tree whose canonical index was written by the checkout, interrupted (SIGKILL) before the
 * `materialized` journal record: the first hook after a real read-tree child or the index publication
 * at which the per-tree index file exists.
 */
function completedIndexState(extra = {}) {
  const fx = makeDonor({ extra });
  const killed = lightHooked(fx, { killAt: { point: ['child-exited', 'index-published'], requireIndex: true } }, ['open', 'zoom-lens', '--no-install']);
  assert.equal(killed.status, null, killed.out);
  const op = readOp(fx, 'zoom-lens');
  assert.equal(op.phase, 'registered');
  const tree = path.join(fx.root, 'trees', 'zoom-lens');
  assert.deepEqual(files(tree), [...op.paths].sort());
  assert.ok(indexBytes(op), 'the canonical index exists');
  recoverInterrupted(fx);
  return { fx, op, tree };
}

function killedAfterReadTreeWith(extra) {
  const fx = makeDonor({ extra });
  const killed = lightHooked(fx, { killAt: { point: 'child-exited', label: 'git read-tree' } }, ['open', 'zoom-lens', '--no-install']);
  assert.equal(killed.status, null, killed.out);
  const op = readOp(fx, 'zoom-lens');
  assert.equal(op.phase, 'registered');
  const tree = path.join(fx.root, 'trees', 'zoom-lens');
  assert.deepEqual(files(tree), [...op.paths].sort());
  recoverInterrupted(fx);
  return { fx, op, tree };
}

test('e9273 r2 clean CRLF checkout (pinned text eol=crlf) interrupted after read-tree advances by journal, bytes preserved', () => {
  const { fx, op, tree } = completedIndexState(crlfRule);
  const css = readFileSync(path.join(tree, 'src/styles.css'));
  assert.ok(css.includes('\r\n'), 'checkout must carry CRLF');
  assert.ok(!readFileSync(path.join(fx.donor, 'src/styles.css')).includes('\r\n'), 'the pinned blob is LF');
  const before = treeBytes(tree);
  const index = indexBytes(op);
  const r = light(fx, ['open', 'zoom-lens', '--no-install', '--resume', op.operation]);
  assert.equal(r.status, 0, r.out);
  const now = readOp(fx, 'zoom-lens');
  assert.equal(now.phase, 'ready');
  assert.equal(now.readTreeReconciled, true);
  assert.equal(readTrees(fx), 1, 'read-tree was repeated');
  assert.deepEqual(treeBytes(tree), before, 'checkout bytes changed');
  assert.ok(index && index.length > 0);
  assert.ok(indexBytes(op).equals(index), 'the completed index bytes changed on resume');
});

test('e9273 r2 control: a fresh open under the same CRLF rule reaches ready unchanged', () => {
  const fx = makeDonor({ extra: crlfRule });
  const r = light(fx, ['open', 'zoom-lens', '--no-install']);
  assert.equal(r.status, 0, r.out);
  assert.ok(readFileSync(path.join(fx.root, 'trees', 'zoom-lens', 'src/styles.css')).includes('\r\n'));
});

for (const [label, spoil] of [
  ['a dirty CRLF edit', (file) => appendFileSync(file, '/* user edit */\r\n')],
  ['the file rewritten as its LF blob (not the checkout representation)', (file) => writeFileSync(file, readFileSync(file).toString('latin1').replaceAll('\r\n', '\n'), 'latin1')],
]) {
  test(`e9273 r2 CRLF rule, then ${label}: refused, nothing changed`, () => {
    const { fx, op, tree } = killedAfterReadTreeWith(crlfRule);
    spoil(path.join(tree, 'src/styles.css'));
    refusesUntouched(fx, op, tree, { readTreesBefore: 1 });
  });
}

for (const [label, rule] of [
  ['text=auto', 'src/styles.css text=auto eol=crlf\n'],
  ['ident', 'src/styles.css ident\n'],
  ['a filter driver', 'src/styles.css filter=lens379\n'],
  ['working-tree-encoding', 'src/styles.css text working-tree-encoding=ISO-8859-1\n'],
]) {
  test(`e9273 r2 unsupported checkout conversion (${label}) fails closed on a registered resume`, () => {
    const { fx, op, tree } = killedAfterReadTreeWith({ '.gitattributes': rule });
    const r = refusesUntouched(fx, op, tree, { readTreesBefore: 1 });
    assert.match(r.out, /unsupported checkout conversion/);
  });
}

// ---------------------------------------------------------------- e9273 repair 3: exclusive initial checkout
//
// Reviews 3694d68e / 1a5e75b2: an ordinary cached patch applied between the final unlocked proof and
// read-tree was lost; an operator worktree lock, blank/unrelated per-tree config and a stray index
// were adopted or advanced the journal; intent-to-add and ambient XDG attributes passed the registered
// oracle. Real Git commands at real hook barriers, synthetic donors, disposable homes only.

const notePatch = (fx) => {
  const file = path.join(fx.parent, 'note-379.patch');
  writeFileSync(file, 'diff --git a/fixture-note.txt b/fixture-note.txt\nnew file mode 100644\n--- /dev/null\n+++ b/fixture-note.txt\n@@ -0,0 +1 @@\n+synthetic staged note 379\n');
  return file;
};
const gitdirOf = (tree) => readFileSync(path.join(tree, '.git'), 'utf8').trim().replace(/^gitdir: /, '');
/** Every entry of a per-tree admin dir: kind and bytes (links by target). */
function adminSnapshot(gitdir) {
  const out = {};
  const walk = (rel) => {
    for (const name of readdirSync(path.join(gitdir, rel)).sort()) {
      const full = path.join(gitdir, rel, name);
      const info = lstatSync(full);
      const key = rel ? `${rel}/${name}` : name;
      if (info.isSymbolicLink()) out[key] = 'link';
      else if (info.isDirectory()) { out[key] = 'dir'; walk(key); } else out[key] = readFileSync(full).toString('base64');
    }
  };
  walk('');
  return out;
}
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const lockOrPrivate = (gitdir) => readdirSync(gitdir).filter((n) => /lock$|^light-index-/.test(n));

test('e9273 r3 an ordinary cached patch at the read-tree launch is refused by Git on the held index.lock; the checkout completes once', () => {
  const { fx, op, tree } = stoppedRegistered();
  const patch = notePatch(fx);
  const log = path.join(fx.parent, 'git-at.log');
  const r = lightHooked(fx, { gitAt: { point: 'child-launching', label: 'git read-tree', args: ['apply', '--cached', patch], cwd: tree, log } },
    ['open', 'zoom-lens', '--no-install', '--resume', op.operation]);
  const seen = JSON.parse(readFileSync(log, 'utf8'));
  assert.notEqual(seen.status, 0, `the author's cached patch was accepted while the light checkout was about to run (it is then replaced):\n${JSON.stringify(seen)}\n${r.out}`);
  assert.match(seen.stderr, /index\.lock': File exists/, 'Git must refuse with its own lock check');
  assert.equal(r.status, 0, r.out);
  assert.equal(readOp(fx, 'zoom-lens').phase, 'ready');
  assert.equal(readTrees(fx), 1);
  assert.notEqual(sh('git', ['cat-file', '-e', ':fixture-note.txt'], tree).status, 0, 'nothing was staged, so nothing could be lost');
  assert.deepEqual(lockOrPrivate(op.gitdir), []);
  assert.ok(existsSync(patch));
});

test('e9273 r3 an ordinary cached patch that wins before the exclusive lock is kept: refused, stage and index bytes preserved, no checkout', () => {
  const { fx, op, tree } = stoppedRegistered();
  const patch = notePatch(fx);
  const log = path.join(fx.parent, 'git-at.log');
  const journalBytes = readFileSync(opPath(fx, 'zoom-lens'));
  const admin = perTreeAdmin(op);
  const r = lightHooked(fx, { gitAt: { point: 'index-locking', args: ['apply', '--cached', patch], cwd: tree, log, index: path.join(op.gitdir, 'index') } },
    ['open', 'zoom-lens', '--no-install', '--resume', op.operation]);
  assert.ok(existsSync(log), `the barrier before the exclusive lock never ran:\n${r.out}`);
  const seen = JSON.parse(readFileSync(log, 'utf8'));
  assert.equal(seen.status, 0, seen.stderr);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /resume-unsafe/);
  assert.ok(readFileSync(opPath(fx, 'zoom-lens')).equals(journalBytes), 'journal changed');
  assert.equal(sha(indexBytes(op)), seen.indexSha256, 'the author index bytes changed');
  assert.equal(must('git', ['show', ':fixture-note.txt'], tree), 'synthetic staged note 379\n');
  assert.match(must('git', ['ls-files', '-s', '-v', '--debug', 'fixture-note.txt'], tree), /^H 100644 [0-9a-f]{40} 0\tfixture-note.txt\n[\s\S]*flags: 0\n/);
  assert.deepEqual({ ...perTreeAdmin(op), index: null }, { ...admin, index: null }, 'sparse config or patterns were touched');
  assert.deepEqual(readdirSync(tree), ['.git']);
  assert.equal(readTrees(fx), 0);
  assert.deepEqual(lockOrPrivate(op.gitdir), [], 'the light lock was left behind');
});

test('e9273 r3 seeded SIGKILL between the private checkout and its publication: Git refuses author index writers; checked recovery publishes the verified index once, byte for byte', () => {
  const { fx, op, tree } = killedAfterReadTree();
  const lock = path.join(op.gitdir, 'index.lock');
  const priv = path.join(op.gitdir, `light-index-${op.operation}`);
  assert.ok(existsSync(lock) && existsSync(priv) && !indexBytes(op), `expected the held lock and private index, no canonical index: ${readdirSync(op.gitdir)}`);
  const privBytes = readFileSync(priv);
  const blocked = sh('git', ['apply', '--cached', notePatch(fx)], tree);
  assert.notEqual(blocked.status, 0, blocked.out);
  assert.match(blocked.out, /index\.lock': File exists/);
  recoverInterrupted(fx);
  const r = light(fx, ['open', 'zoom-lens', '--no-install', '--resume', op.operation]);
  assert.equal(r.status, 0, r.out);
  assert.equal(readOp(fx, 'zoom-lens').phase, 'ready');
  assert.equal(readOp(fx, 'zoom-lens').readTreeReconciled, true);
  assert.equal(readTrees(fx), 1);
  assert.ok(indexBytes(op).equals(privBytes), 'published index differs from the verified private index');
  assert.deepEqual(lockOrPrivate(op.gitdir), []);
});

test('e9273 r3 seeded SIGKILL, then the lock removed by hand: the uncertain state is refused with every byte kept', () => {
  const { fx, op, tree } = killedAfterReadTree();
  rmSync(path.join(op.gitdir, 'index.lock'));
  recoverInterrupted(fx);
  const admin = adminSnapshot(op.gitdir);
  const r = refusesUntouched(fx, op, tree, { readTreesBefore: 1 });
  assert.deepEqual(adminSnapshot(op.gitdir), admin);
  assert.match(r.out, /index state/);
});

test('e9273 r3 SIGKILL inside the locked sparse setup: the own stale lock is released after checked recovery and the owned partial settings continue to ready', () => {
  const fx = makeDonor();
  const killed = lightHooked(fx, { killAt: { point: 'child-exited', label: 'git config' } }, ['open', 'zoom-lens', '--no-install']);
  assert.equal(killed.status, null, killed.out);
  const op = readOp(fx, 'zoom-lens');
  assert.equal(op.phase, 'registered');
  recoverInterrupted(fx);
  const r = light(fx, ['open', 'zoom-lens', '--no-install', '--resume', op.operation]);
  assert.equal(r.status, 0, r.out);
  assert.equal(readOp(fx, 'zoom-lens').phase, 'ready');
  assert.equal(readTrees(fx), 1);
  assert.deepEqual(lockOrPrivate(op.gitdir), []);
});

function spoilsRefused(fx, op, tree, spoils, { phase, readTreesBefore }) {
  for (const [label, spoil, undo] of spoils) {
    spoil();
    const journalBytes = readFileSync(opPath(fx, 'zoom-lens'));
    const admin = adminSnapshot(gitdirOf(tree));
    const visible = readdirSync(tree);
    const r = light(fx, ['open', 'zoom-lens', '--no-install', '--resume', op.operation]);
    assert.notEqual(r.status, 0, `${label}: ${r.out}`);
    assert.match(r.out, /resume-unsafe|index-locked/, label);
    assert.equal(readOp(fx, 'zoom-lens').phase, phase, label);
    assert.ok(readFileSync(opPath(fx, 'zoom-lens')).equals(journalBytes), `${label}: journal changed`);
    assert.deepEqual(adminSnapshot(gitdirOf(tree)), admin, `${label}: per-tree admin changed`);
    assert.deepEqual(readdirSync(tree), visible, `${label}: tree changed`);
    assert.equal(readTrees(fx), readTreesBefore, label);
    undo();
  }
}
const adminSpoils = (fx, tree) => {
  const gitdir = gitdirOf(tree);
  const cfg = path.join(gitdir, 'config.worktree');
  const info = path.join(gitdir, 'info');
  // config.worktree is legitimately absent or empty here (worktree add's filtered copy): restore its exact bytes.
  let saved = null;
  const setCfg = (text) => () => { saved = existsSync(cfg) ? readFileSync(cfg) : null; writeFileSync(cfg, text); };
  const putBack = () => (saved === null ? unlinkSync(cfg) : writeFileSync(cfg, saved));
  return [
    ['an operator worktree lock', () => must('git', ['--git-dir', storeGit(fx), 'worktree', 'lock', '--reason', 'operator 379', tree]), () => must('git', ['--git-dir', storeGit(fx), 'worktree', 'unlock', tree])],
    ['a blank config.worktree section', setCfg('[core]\n'), putBack],
    ['an unrelated per-tree setting', setCfg('[gc]\n\tauto = 1\n'), putBack],
    ['an irregular info leaf', () => symlinkSync(fx.parent, info), () => unlinkSync(info)],
    ['an unexplained admin file', () => writeFileSync(path.join(gitdir, 'FETCH_HEAD'), ''), () => unlinkSync(path.join(gitdir, 'FETCH_HEAD'))],
    ['a stray staged index', () => must('git', ['apply', '--cached', notePatch(fx)], tree), () => unlinkSync(path.join(gitdir, 'index'))],
    ['an index.lock this operation did not create', () => writeFileSync(path.join(gitdir, 'index.lock'), ''), () => unlinkSync(path.join(gitdir, 'index.lock'))],
  ];
};

test('e9273 r3 reserved registration gap: unexplained admin states are refused before the journal moves; the exact registration is adopted', () => {
  const fx = makeDonor();
  const cut = lightHooked(fx, { exitAt: 'worktree-added' }, ['open', 'zoom-lens', '--no-install']);
  assert.equal(cut.status, 75, cut.out);
  const op = readOp(fx, 'zoom-lens');
  assert.equal(op.phase, 'reserved');
  const tree = path.join(fx.root, 'trees', 'zoom-lens');
  assert.deepEqual(readdirSync(tree), ['.git']);
  recoverInterrupted(fx);
  spoilsRefused(fx, op, tree, adminSpoils(fx, tree), { phase: 'reserved', readTreesBefore: 0 });
  const r = light(fx, ['open', 'zoom-lens', '--no-install', '--resume', op.operation]);
  assert.equal(r.status, 0, r.out);
  assert.equal(readOp(fx, 'zoom-lens').phase, 'ready');
  assert.equal(readOp(fx, 'zoom-lens').adoptedRegistration, true);
  assert.equal(readTrees(fx), 1);
});

test('e9273 r3 registered pointer-only tree: the same unexplained admin states are refused unchanged; the clean registration materializes', () => {
  const { fx, op, tree } = stoppedRegistered();
  spoilsRefused(fx, op, tree, adminSpoils(fx, tree), { phase: 'registered', readTreesBefore: 0 });
  const r = light(fx, ['open', 'zoom-lens', '--no-install', '--resume', op.operation]);
  assert.equal(r.status, 0, r.out);
  assert.equal(readOp(fx, 'zoom-lens').phase, 'ready');
  assert.equal(readTrees(fx), 1);
});

test('e9273 r3 intent-to-add on an empty pinned selected file is refused before materialized; journal, index and files unchanged', () => {
  const { fx, op, tree } = completedIndexState({ 'src/styles.css': '' });
  must('git', ['rm', '--cached', '-q', 'src/styles.css'], tree);
  must('git', ['add', '-N', 'src/styles.css'], tree);
  assert.match(must('git', ['ls-files', '-s', '-v', 'src/styles.css'], tree), /^H 100644 e69de29bb2d1d6434b8b29ae775ad8c2e48c5391 0\tsrc\/styles.css\n$/, 'ls-files alone cannot tell it apart');
  const r = refusesUntouched(fx, op, tree, { readTreesBefore: 1 });
  assert.match(r.out, /intent-to-add/);
});

const xdgRule = (fx) => {
  const xdg = path.join(fx.parent, 'xdg');
  mkdirSync(path.join(xdg, 'git'), { recursive: true });
  writeFileSync(path.join(xdg, 'git', 'attributes'), 'src/styles.css text eol=crlf\n');
  return { XDG_CONFIG_HOME: xdg };
};

test('e9273 r3 ambient XDG user attributes never shape a fresh checkout', () => {
  const fx = makeDonor();
  const r = light(fx, ['open', 'zoom-lens', '--no-install'], xdgRule(fx));
  assert.equal(r.status, 0, r.out);
  const tree = path.join(fx.root, 'trees', 'zoom-lens');
  assert.ok(readFileSync(path.join(tree, 'src/styles.css')).equals(readFileSync(path.join(fx.donor, 'src/styles.css'))), 'checkout used the user attributes file');
});

test('e9273 r3 CRLF bytes justified only by XDG user attributes or a planted private info/attributes are refused unchanged; the pinned LF checkout then continues', () => {
  const { fx, op, tree } = completedIndexState();
  const env = xdgRule(fx);
  const css = path.join(tree, 'src/styles.css');
  const lf = readFileSync(css);
  writeFileSync(css, lf.toString('latin1').replaceAll('\n', '\r\n'), 'latin1');
  const attempt = (label) => {
    const journalBytes = readFileSync(opPath(fx, 'zoom-lens'));
    const admin = perTreeAdmin(op);
    const visible = treeBytes(tree);
    const r = light(fx, ['open', 'zoom-lens', '--no-install', '--resume', op.operation], env);
    assert.notEqual(r.status, 0, `${label}: ${r.out}`);
    assert.match(r.out, /resume-unsafe/, label);
    assert.ok(readFileSync(opPath(fx, 'zoom-lens')).equals(journalBytes), `${label}: journal changed`);
    assert.deepEqual(perTreeAdmin(op), admin, `${label}: index or settings changed`);
    assert.deepEqual(treeBytes(tree), visible, `${label}: files changed`);
    assert.equal(readTrees(fx), 1, label);
  };
  attempt('XDG attributes');
  const planted = path.join(storeGit(fx), 'info', 'attributes');
  mkdirSync(path.dirname(planted), { recursive: true });
  writeFileSync(planted, 'src/styles.css text eol=crlf\n');
  attempt('private info/attributes');
  unlinkSync(planted);
  const index = indexBytes(op);
  writeFileSync(css, lf);
  const r = light(fx, ['open', 'zoom-lens', '--no-install', '--resume', op.operation], env);
  assert.equal(r.status, 0, r.out);
  assert.equal(readOp(fx, 'zoom-lens').phase, 'ready');
  assert.ok(indexBytes(op).equals(index), 'index bytes changed');
  assert.ok(readFileSync(css).equals(lf));
});
