import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, statSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { adminDigest, env, files, foreignText, light, lightArgv, lightHooked, lightIn, makeDonor, must, recoverInterrupted, sh, slotOf } from './fixture.mjs';

const framework = JSON.parse(readFileSync(new URL('../../scripts/light/framework.json', import.meta.url), 'utf8'));

test('open materializes exactly the selected files from the first byte and never writes the donor', () => {
  const fx = makeDonor();
  const priorWorktree = path.join(fx.parent, 'prior');
  must('git', ['worktree', 'add', '-q', priorWorktree, 'HEAD'], fx.donor);
  writeFileSync(path.join(priorWorktree, 'private-note.txt'), 'user work');
  const before = adminDigest(path.join(fx.donor, '.git'));
  const donorFiles = files(fx.donor);
  const result = light(fx, ['open', 'zoom-lens', '--no-install']);
  assert.equal(result.status, 0, result.out);
  assert.equal(adminDigest(path.join(fx.donor, '.git')), before, 'donor admin (config/index/refs/worktrees) changed');
  assert.deepEqual(files(fx.donor), donorFiles);
  assert.equal(readFileSync(path.join(priorWorktree, 'private-note.txt'), 'utf8'), 'user work');
  const tree = path.join(fx.root, 'trees/zoom-lens');
  const got = files(tree);
  const op = JSON.parse(readFileSync(path.join(fx.root, 'ops/zoom-lens.json'), 'utf8'));
  assert.deepEqual(got, op.paths);
  assert.ok(got.includes('src/demos/zoom-lens/createZoomLensModel.ts'));
  assert.ok(got.includes('public/references/zoom-lens.webp'));
  for (const name of got) assert.ok(!readFileSync(path.join(tree, name)).includes(foreignText), `foreign canary in ${name}`);
  assert.ok(!got.some((name) => name.includes('other')), 'foreign path materialized');
  assert.deepEqual(op.history, ['reserved', 'registered', 'materialized', 'scaffolded', 'ready']);
  // Private store: hardlinked objects, no alternates, no remotes, own refs only.
  const store = path.join(fx.root, 'store.git');
  assert.ok(!existsSync(path.join(store, 'objects/info/alternates')));
  assert.equal(must('git', ['--git-dir', store, 'remote']).trim(), '');
  const loose = readdirSync(path.join(fx.donor, '.git/objects')).find((name) => /^[0-9a-f]{2}$/.test(name));
  const obj = readdirSync(path.join(fx.donor, '.git/objects', loose))[0];
  assert.equal(statSync(path.join(store, 'objects', loose, obj)).ino, statSync(path.join(fx.donor, '.git/objects', loose, obj)).ino);
  assert.equal(must('git', ['--git-dir', store, 'rev-parse', 'light/zoom-lens']).trim(), fx.base);
  assert.equal(sh('git', ['rev-parse', '--verify', '--quiet', 'light/zoom-lens'], fx.donor).status, 1, 'branch leaked into donor');
  assert.ok(!must('git', ['worktree', 'list'], fx.donor).includes('trees/zoom-lens'), 'worktree registered in donor');
});

test('new runs the pinned scaffold; remove refuses user work and keeps the branch', () => {
  const fx = makeDonor();
  const created = light(fx, ['new', 'nick-light-fixture', 'Nick light test', 'object', '--no-install']);
  assert.equal(created.status, 0, created.out);
  const tree = path.join(fx.root, 'trees/nick-light-fixture');
  const factory = path.join(tree, 'src/demos/nick-light-fixture/createNickLightFixtureModel.ts');
  assert.ok(readFileSync(factory, 'utf8').includes('new THREE.BoxGeometry(1, 1, 1)'));
  assert.ok(readFileSync(path.join(tree, 'src/demos/registry.ts'), 'utf8').includes("id: 'nick-light-fixture'"));
  // Untracked scaffold is user work: removal must refuse and delete nothing.
  let removed = light(fx, ['remove', 'nick-light-fixture']);
  assert.notEqual(removed.status, 0);
  assert.match(removed.out, /dirty/);
  assert.ok(existsSync(factory));
  must('git', ['add', '-A'], tree);
  must('git', ['commit', '-q', '-m', 'Add nick-light-fixture'], tree);
  const tip = must('git', ['rev-parse', 'HEAD'], tree).trim();
  for (const [label, mutate, undo] of [
    ['ignored', () => { writeFileSync(path.join(tree, '.gitignore'), 'secret.log\n'); must('git', ['add', '--sparse', '.gitignore'], tree); must('git', ['commit', '-q', '-m', 'ignore'], tree); writeFileSync(path.join(tree, 'secret.log'), 'private'); }, () => {}],
  ]) {
    mutate();
    removed = light(fx, ['remove', 'nick-light-fixture']);
    assert.notEqual(removed.status, 0, `${label}: ${removed.out}`);
    assert.equal(readFileSync(path.join(tree, 'secret.log'), 'utf8'), 'private', `${label} data was deleted`);
    undo();
  }
  // Staged change refusal.
  writeFileSync(path.join(tree, 'secret.log'), 'private');
  const staged = path.join(tree, 'src/demos/nick-light-fixture/extra.ts');
  writeFileSync(staged, 'export const x = 1;\n');
  must('git', ['add', staged], tree);
  removed = light(fx, ['remove', 'nick-light-fixture']);
  assert.notEqual(removed.status, 0);
  assert.ok(existsSync(staged));
  must('git', ['commit', '-q', '-m', 'extra'], tree);
  // Ignored file still present -> still refused; move it away then remove cleanly.
  removed = light(fx, ['remove', 'nick-light-fixture']);
  assert.notEqual(removed.status, 0, 'ignored file must block removal');
  const kept = path.join(fx.parent, 'kept-secret.log');
  writeFileSync(kept, readFileSync(path.join(tree, 'secret.log')));
  sh('rm', [path.join(tree, 'secret.log')]);
  removed = light(fx, ['remove', 'nick-light-fixture']);
  assert.equal(removed.status, 0, removed.out);
  assert.ok(!existsSync(tree));
  // Retained, not deleted: the author tree (with the committed scaffold) is a registered worktree.
  const retained = /retained at (\S+) \(registered worktree/.exec(removed.out)?.[1];
  assert.ok(retained && readFileSync(path.join(retained, 'src/demos/nick-light-fixture/createNickLightFixtureModel.ts'), 'utf8').includes('BoxGeometry'), removed.out);
  const branchTip = must('git', ['--git-dir', path.join(fx.root, 'store.git'), 'rev-parse', 'light/nick-light-fixture']).trim();
  assert.notEqual(branchTip, fx.base);
  assert.ok(must('git', ['--git-dir', path.join(fx.root, 'store.git'), 'merge-base', '--is-ancestor', tip, branchTip]) !== null);
  assert.match(light(fx, ['list']).out, /nick-light-fixture\tretired/);
});

test('refuses invalid, colliding and pre-existing targets without side effects', () => {
  const fx = makeDonor();
  for (const slug of ['Bad', 'con', 'a/b', '../x', 'store']) {
    const r = light(fx, ['open', slug, '--no-install']);
    assert.notEqual(r.status, 0, slug);
  }
  assert.notEqual(light(fx, ['new', 'zoom-lens', 'Dup', '--no-install']).status, 0, 'existing id must be refused');
  assert.match(light(fx, ['open', 'man-robot-studio', '--no-install']).out, /adapter-unimplemented/);
  assert.match(light(fx, ['open', 'coffee-house', '--no-install']).out, /pixi/);
  // Custom placement is refused even when it names the derived location; nothing is created.
  const occupied = path.join(fx.parent, 'occupied');
  mkdirSync(occupied);
  for (const extra of [['--path', occupied], ['--path', path.join(fx.root, 'trees/zoom-lens')], ['--root', fx.root], ['--root', path.join(fx.parent, 'other-root')]]) {
    const refused = light(fx, ['open', 'zoom-lens', '--no-install', ...extra]);
    assert.equal(refused.status, 64, refused.out);
    assert.match(refused.out, /not supported/);
    assert.ok(!existsSync(fx.root), `${extra.join(' ')} created the private root`);
  }
  const envRoot = light(fx, ['open', 'zoom-lens', '--no-install'], { IMG2_LIGHT_ROOT: fx.root });
  assert.equal(envRoot.status, 64, envRoot.out);
  assert.match(envRoot.out, /IMG2_LIGHT_ROOT is not supported/);
  assert.ok(!existsSync(fx.root));
  assert.equal(light(fx, ['open', 'zoom-lens', '--no-install']).status, 0);
  const again = light(fx, ['open', 'zoom-lens', '--no-install']);
  assert.notEqual(again.status, 0);
  assert.match(again.out, /slug-in-use/);
  // An occupied canonical target (even an empty directory) is refused before any journal.
  mkdirSync(path.join(fx.root, 'trees/occupied-box'));
  const r = light(fx, ['new', 'occupied-box', 'Occupied', 'object', '--no-install']);
  assert.notEqual(r.status, 0);
  assert.match(r.out, /target-exists/);
  assert.ok(!existsSync(path.join(fx.root, 'ops/occupied-box.json')));
  assert.deepEqual(readdirSync(path.join(fx.root, 'trees/occupied-box')), []);
  // A slot directory without this tool's marker is never adopted.
  const other = makeDonor();
  mkdirSync(other.root);
  writeFileSync(path.join(other.root, 'keep.txt'), 'x');
  const fr = light(other, ['list']);
  assert.notEqual(fr.status, 0);
  assert.match(fr.out, /root-foreign/);
  assert.deepEqual(readdirSync(other.root), ['keep.txt']);
});

test('borrowed (alternates) donors are refused with no copy fallback', () => {
  const fx = makeDonor();
  const borrowed = path.join(fx.parent, 'borrowed');
  must('git', ['clone', '-q', '--shared', fx.donor, borrowed]);
  const r = sh(process.execPath, lightArgv(fx, ['open', 'zoom-lens', '--no-install']), borrowed);
  assert.notEqual(r.status, 0);
  assert.match(r.out, /donor-alternates/);
  assert.ok(!existsSync(slotOf(fx.home, path.join(borrowed, '.git'))), 'a slot was created for the borrowed clone');
  assert.deepEqual(readdirSync(fx.home), []);
});

for (const phase of ['reserved', 'registered', 'materialized', 'scaffolded']) {
  test(`interruption after ${phase} resumes only with the matching operation id`, () => {
    const fx = makeDonor();
    const args = ['new', 'resume-box', 'Resume Box', 'object', '--no-install'];
    const crashed = lightHooked(fx, { exitAfterPhase: phase }, args);
    assert.equal(crashed.status, 75, crashed.out);
    const op = JSON.parse(readFileSync(path.join(fx.root, 'ops/resume-box.json'), 'utf8'));
    assert.equal(op.phase, phase);
    assert.match(light(fx, args).out, /locked|slug-in-use/);
    assert.match(light(fx, [...args, '--resume', '00000000-0000-0000-0000-000000000000']).out, /resume-mismatch/);
    assert.match(light(fx, ['new', 'resume-box', 'Other Title', 'object', '--no-install', '--resume', op.operation]).out, /resume-mismatch/);
    // The crashed process's leases are never taken over: refused until explicitly recovered.
    const held = light(fx, [...args, '--resume', op.operation]);
    assert.notEqual(held.status, 0, held.out);
    assert.match(held.out, /locked.*proven gone.*recover slug-resume-box --token/);
    assert.equal(JSON.parse(readFileSync(path.join(fx.root, 'ops/resume-box.json'), 'utf8')).phase, phase);
    assert.ok(recoverInterrupted(fx).includes('slug-resume-box'));
    const resumed = light(fx, [...args, '--resume', op.operation]);
    assert.equal(resumed.status, 0, resumed.out);
    const tree = path.join(fx.root, 'trees/resume-box');
    assert.ok(existsSync(path.join(tree, 'src/demos/resume-box/createResumeBoxModel.ts')));
    assert.equal(JSON.parse(readFileSync(path.join(fx.root, 'ops/resume-box.json'), 'utf8')).phase, 'ready');
  });
}

test('registered-phase resume refuses unknown data and keeps it byte-for-byte', () => {
  const fx = makeDonor();
  const args = ['open', 'zoom-lens', '--no-install'];
  assert.equal(lightHooked(fx, { exitAfterPhase: 'registered' }, args).status, 75);
  const op = JSON.parse(readFileSync(path.join(fx.root, 'ops/zoom-lens.json'), 'utf8'));
  const stray = path.join(op.target, 'notes.txt');
  writeFileSync(stray, 'mine');
  recoverInterrupted(fx);
  const r = light(fx, [...args, '--resume', op.operation]);
  assert.notEqual(r.status, 0);
  assert.match(r.out, /resume-unsafe/);
  assert.equal(readFileSync(stray, 'utf8'), 'mine');
});

test('concurrent creation of one slug has exactly one winner; distinct slugs both succeed', async () => {
  const fx = makeDonor();
  assert.equal(light(fx, ['list']).status, 0); // creates root + namespace
  assert.equal(light(fx, ['open', 'zoom-lens', '--no-install']).status, 0); // warm store
  const runOne = (args) => new Promise((resolve) => {
    const child = spawn(process.execPath, lightArgv(fx, args), { cwd: fx.donor, env });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    child.on('close', (status) => resolve({ status, out }));
  });
  const same = await Promise.all([runOne(['new', 'race-box', 'Race', '--no-install']), runOne(['new', 'race-box', 'Race', '--no-install'])]);
  assert.equal(same.filter((r) => r.status === 0).length, 1, same.map((r) => r.out).join('\n---\n'));
  // The loser meets the winner's held lease, its journal, or its published pending intent.
  assert.ok(same.some((r) => /locked|slug-in-use|intent-unresolved/.test(r.out)));
  const distinct = await Promise.all([runOne(['new', 'race-a', 'A', '--no-install']), runOne(['new', 'race-b', 'B', '--no-install'])]);
  assert.deepEqual(distinct.map((r) => r.status), [0, 0], distinct.map((r) => r.out).join('\n'));
});

test('framework file list matches the tooling the base ships', () => {
  for (const name of framework.tooling) assert.ok(existsSync(new URL(`../../${name}`, import.meta.url)), name);
});
