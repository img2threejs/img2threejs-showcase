// Repair round 1 behavioural tests (review a5cc8032). Each test pairs a positive control with the
// failing invariant. Synthetic, remote-less donors only; no network, owner data or credentials.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { bootstrapUnderHarness, env, harness, light, lightArgv, lightHooked, makeDonor, must, recoverInterrupted, repo, sh } from './fixture.mjs';


const opPath = (fx, slug) => path.join(fx.root, 'ops', `${slug}.json`);

test('list is write-free: no light root is created by discovery', () => {
  const fx = makeDonor();
  const r = light(fx, ['list']);
  assert.equal(r.status, 0, r.out);
  assert.ok(!existsSync(fx.root), 'list created the light root');
  // Positive control: a real lifecycle command does create it.
  assert.equal(light(fx, ['open', 'zoom-lens', '--no-install']).status, 0);
  assert.ok(existsSync(path.join(fx.root, 'namespace.json')));
  const listed = light(fx, ['list']);
  assert.equal(listed.status, 0, listed.out);
  assert.match(listed.out, /zoom-lens\tready/);
  assert.match(listed.out, /gitdir /, 'list must print the per-tree gitdir');
});

test('a root inside a registered linked worktree is refused before any write', () => {
  const fx = makeDonor();
  const linked = path.join(fx.parent, 'linked');
  must('git', ['worktree', 'add', '-q', '--detach', linked, 'HEAD'], fx.donor);
  // The derived root lives in the account home: a home inside a registered worktree is refused.
  const inside = path.join(linked, 'home-inside');
  mkdirSync(inside);
  const r = light({ ...fx, home: inside }, ['open', 'zoom-lens', '--no-install']);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /home-unsupported/);
  assert.deepEqual(readdirSync(inside), [], 'root was created inside a registered worktree');
  // Positive control: the disposable home outside every checkout works.
  assert.equal(light(fx, ['open', 'zoom-lens', '--no-install']).status, 0);
});

test('new refuses a slug whose directory already exists at the pinned base (not catalogued) before reserving', () => {
  const fx = makeDonor({ extra: { 'src/demos/ghost/stray.ts': 'export const stray = 1;\n' } });
  const r = light(fx, ['new', 'ghost', 'Ghost', 'object', '--no-install']);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /slug-taken/);
  assert.ok(!existsSync(opPath(fx, 'ghost')), 'operation journaled for a taken slug');
  assert.ok(!existsSync(path.join(fx.root, 'trees/ghost')), 'materialized a taken slug');
  // Positive control: a genuinely new slug scaffolds, and only the exact new factory is selected.
  const ok = light(fx, ['new', 'fresh-one', 'Fresh', 'object', '--no-install']);
  assert.equal(ok.status, 0, ok.out);
  const op = JSON.parse(readFileSync(opPath(fx, 'fresh-one'), 'utf8'));
  // First materialization used literal files only (the exact new factory, no directory pattern).
  assert.ok(!op.initialPatterns.split('\n').some((line) => line.endsWith('/')), `directory pattern before first materialization:\n${op.initialPatterns}`);
  assert.ok(op.initialPatterns.split('\n').includes('/src/demos/fresh-one/createFreshOneModel.ts'));
  // Afterwards only the verified-empty new demo folder is added for authoring.
  const sparse = readFileSync(path.join(op.gitdir, 'info/sparse-checkout'), 'utf8');
  assert.deepEqual(sparse.split('\n').filter((line) => line.endsWith('/')), ['/src/demos/fresh-one/']);
});

test('a branch-collision loser leaves no reservation, operation or worktree', () => {
  const fx = makeDonor();
  assert.equal(light(fx, ['open', 'zoom-lens', '--no-install']).status, 0);
  const r = light(fx, ['new', 'clash', 'Clash', 'object', '--no-install', '--branch', 'light/zoom-lens']);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /branch-exists/);
  assert.ok(!existsSync(opPath(fx, 'clash')), 'loser journaled an operation');
  assert.ok(!existsSync(path.join(fx.root, 'trees/clash')));
});

test('concurrent contenders for one branch: exactly one wins, the loser leaves nothing', async () => {
  const fx = makeDonor();
  assert.equal(light(fx, ['list']).status, 0);
  // Warm the private store first so both contenders race on the branch reservation, not the store lock.
  assert.equal(light(fx, ['open', 'zoom-lens', '--no-install']).status, 0);
  const run = (slug) => new Promise((resolve) => {
    const child = spawn(process.execPath, lightArgv(fx, ['new', slug, slug, 'object', '--no-install', '--branch', 'light/shared-branch']), { cwd: fx.donor, env });
    let out = '';
    child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
    child.on('exit', (status) => resolve({ slug, status, out }));
  });
  const results = await Promise.all([run('racer-a'), run('racer-b')]);
  const winners = results.filter((item) => item.status === 0);
  assert.equal(winners.length, 1, results.map((item) => item.out).join('\n---\n'));
  const loser = results.find((item) => item.status !== 0);
  assert.ok(!existsSync(opPath(fx, loser.slug)), `loser ${loser.slug} left an operation record: ${loser.out}`);
  assert.ok(!existsSync(path.join(fx.root, 'trees', loser.slug)), `loser ${loser.slug} left a tree`);
});

test('remove never recursively deletes generated data: unknown nested files are retained and reported', () => {
  const fx = makeDonor();
  assert.equal(light(fx, ['open', 'zoom-lens', '--no-install']).status, 0);
  const op = JSON.parse(readFileSync(opPath(fx, 'zoom-lens'), 'utf8'));
  const gen = path.join(fx.root, 'gen/zoom-lens');
  mkdirSync(path.join(gen, 'dist/abc/nested'), { recursive: true });
  writeFileSync(path.join(gen, 'owner.json'), JSON.stringify({ operation: op.operation, slug: 'zoom-lens', target: op.target }));
  writeFileSync(path.join(gen, 'dist/abc/nested/user-notes.txt'), 'private user bytes');
  const r = light(fx, ['remove', 'zoom-lens']);
  assert.equal(r.status, 0, r.out);
  const m = /generated data retained at (\S+)/.exec(r.out);
  assert.ok(m, `no retained-path report: ${r.out}`);
  assert.equal(readFileSync(path.join(m[1], 'dist/abc/nested/user-notes.txt'), 'utf8'), 'private user bytes');
  assert.equal(must('git', ['--git-dir', path.join(fx.root, 'store.git'), 'rev-parse', 'light/zoom-lens']).trim(), fx.base, 'branch kept');
});

test('open --no-install works in a clean clone without node_modules (built-in-only bootstrap)', () => {
  const fx = makeDonor();
  // Positive control: the clean donor has no dependency tree anywhere above it.
  assert.ok(!existsSync(path.join(fx.donor, 'node_modules')));
  const r = sh(process.execPath, [harness, JSON.stringify({ home: fx.home, cli: path.join(fx.donor, 'scripts/light/workspace.mjs') }), 'open', 'zoom-lens', '--no-install'], fx.donor);
  assert.equal(r.status, 0, r.out);
  const op = JSON.parse(readFileSync(opPath(fx, 'zoom-lens'), 'utf8'));
  assert.ok(op.paths.includes('src/demos/zoom-lens/createZoomLensModel.ts'));
  assert.equal(op.descriptorSource, 'pinned-preinstall');
});

test('the documented bootstrap block runs verbatim from an older checkout and fails closed', () => {
  const fx = makeDonor();
  // "Older checkout": HEAD no longer has scripts/light; the base commit does.
  must('git', ['rm', '-q', '-r', 'scripts/light'], fx.donor);
  must('git', ['commit', '-q', '-m', 'older layout'], fx.donor);
  const doc = readFileSync(path.join(repo, 'CONTRIBUTING.md'), 'utf8');
  const block = /<!-- light-bootstrap:start -->\n\s*```bash\n([\s\S]*?)```\n\s*<!-- light-bootstrap:end -->/.exec(doc);
  assert.ok(block, 'bootstrap block missing from CONTRIBUTING.md');
  const fn = bootstrapUnderHarness(block[1].split('\n').map((line) => line.replace(/^ {2}/, '')).filter((line) => !line.startsWith('light_boot <')).join('\n'));
  const vars = { LIGHT_TEST_HARNESS: harness, LIGHT_TEST_HOME: fx.home };
  // Negative: a commit without the tool stops before Node runs and creates nothing.
  const bad = sh('bash', ['-c', `${fn}\nlight_boot HEAD open zoom-lens --no-install`, 'boot'], fx.donor, vars);
  assert.notEqual(bad.status, 0, bad.out);
  assert.match(bad.out, /has no scripts\/light/);
  assert.ok(!existsSync(fx.root));
  assert.deepEqual(readdirSync(fx.home), []);
  // Positive: the pinned commit's own tool opens the workspace at exactly that base.
  const ok = sh('bash', ['-c', `${fn}\nlight_boot "$1" open zoom-lens --no-install`, 'boot', fx.base], fx.donor, vars);
  assert.equal(ok.status, 0, ok.out);
  assert.equal(JSON.parse(readFileSync(opPath(fx, 'zoom-lens'), 'utf8')).base, fx.base);
});

test('a crash between worktree registration and its journal record resumes by adopting only the exact pair', () => {
  const fx = makeDonor();
  const crashed = lightHooked(fx, { exitAt: 'worktree-added' }, ['open', 'zoom-lens', '--no-install']);
  assert.equal(crashed.status, 75, crashed.out);
  const op = JSON.parse(readFileSync(opPath(fx, 'zoom-lens'), 'utf8'));
  assert.equal(op.phase, 'reserved');
  const tree = path.join(fx.root, 'trees/zoom-lens');
  // Negative: unknown data in the gap is never adopted and survives byte-for-byte.
  writeFileSync(path.join(tree, 'user.txt'), 'mine');
  recoverInterrupted(fx);
  const refused = light(fx, ['open', 'zoom-lens', '--no-install', '--resume', op.operation]);
  assert.notEqual(refused.status, 0, refused.out);
  assert.match(refused.out, /resume-unsafe.*--resume/);
  assert.equal(readFileSync(path.join(tree, 'user.txt'), 'utf8'), 'mine');
  // Positive: the exact registration is adopted once the unknown file is moved away.
  writeFileSync(path.join(fx.parent, 'user.txt'), readFileSync(path.join(tree, 'user.txt')));
  sh('rm', [path.join(tree, 'user.txt')]);
  const resumed = light(fx, ['open', 'zoom-lens', '--no-install', '--resume', op.operation]);
  assert.equal(resumed.status, 0, resumed.out);
  assert.equal(JSON.parse(readFileSync(opPath(fx, 'zoom-lens'), 'utf8')).phase, 'ready');
});

test('a write that lands during removal is retained with the workspace and nothing is deleted', () => {
  const fx = makeDonor();
  assert.equal(light(fx, ['open', 'zoom-lens', '--no-install']).status, 0);
  const tree = path.join(fx.root, 'trees/zoom-lens');
  const file = 'src/demos/zoom-lens/parts.ts';
  // Deterministic barrier (test harness only): a handle opened before the move writes after it.
  const r = lightHooked(fx, { holdOpen: [file], lateWrite: 'late concurrent write\n' }, ['remove', 'zoom-lens']);
  assert.equal(r.status, 0, r.out);
  const op = JSON.parse(readFileSync(opPath(fx, 'zoom-lens'), 'utf8'));
  assert.ok(readFileSync(path.join(op.retirement.tree, file), 'utf8').endsWith('late concurrent write\n'), 'late write lost');
  assert.equal(op.phase, 'retired');
  // Positive control: the retained workspace is restored with the late bytes, then removal keeps the branch.
  assert.equal(light(fx, ['restore', 'zoom-lens']).status, 0);
  assert.ok(readFileSync(path.join(tree, file), 'utf8').endsWith('late concurrent write\n'));
  must('git', ['checkout', '--', file], tree);
  const ok = light(fx, ['remove', 'zoom-lens']);
  assert.equal(ok.status, 0, ok.out);
  assert.ok(!existsSync(tree));
});

test('resume revalidates the exact per-tree registration', () => {
  const fx = makeDonor();
  const r = lightHooked(fx, { exitAfterPhase: 'registered' }, ['open', 'zoom-lens', '--no-install']);
  assert.equal(r.status, 75, r.out);
  const op = JSON.parse(readFileSync(opPath(fx, 'zoom-lens'), 'utf8'));
  const tampered = { ...op, gitdir: path.join(fx.root, 'store.git/worktrees/elsewhere') };
  writeFileSync(opPath(fx, 'zoom-lens'), JSON.stringify(tampered));
  recoverInterrupted(fx);
  const bad = light(fx, ['open', 'zoom-lens', '--no-install', '--resume', op.operation]);
  assert.notEqual(bad.status, 0, bad.out);
  assert.match(bad.out, /foreign-workspace|resume-unsafe/);
  // Positive control: restoring the true record resumes.
  writeFileSync(opPath(fx, 'zoom-lens'), JSON.stringify(op));
  const good = light(fx, ['open', 'zoom-lens', '--no-install', '--resume', op.operation]);
  assert.equal(good.status, 0, good.out);
});

test('benchmark: the light side is a documented boundary until its gate (exit 4, nothing written); mismatches and --final exit non-zero', () => {
  const fx = makeDonor();
  const bench = path.join(repo, 'scripts/light/benchmark.mjs');
  const out = path.join(fx.parent, 'bench');
  const deferred = sh(process.execPath, [bench, '--donor', fx.donor, '--sha', fx.base, '--runs', '1', '--out', out], fx.donor);
  assert.equal(deferred.status, 4, deferred.out);
  assert.match(deferred.out, /light side deferred/);
  assert.ok(!existsSync(out), 'benchmark wrote evidence although it claims nothing');
  assert.ok(!existsSync(path.join(fx.parent, 'bench', 'benchmark.json')), 'a light result was claimed');
  const mismatch = sh(process.execPath, [bench, '--donor', fx.donor, '--sha', '0'.repeat(40), '--runs', '1', '--out', `${out}-x`], fx.donor);
  assert.notEqual(mismatch.status, 0, mismatch.out);
  const final = sh(process.execPath, [bench, '--donor', fx.donor, '--sha', fx.base, '--runs', '1', '--final', '--out', `${out}-b`], fx.donor);
  assert.equal(final.status, 4, final.out);
  assert.match(final.out, /missing instrumentation/);
  // Production Git env is unchanged: file transport stays refused outside the benchmark.
  const prod = sh('node', ['--input-type=module', '-e', `import { git } from ${JSON.stringify(path.join(repo, 'scripts/light/git-store.mjs'))}; const r = git(['clone','-q','--no-checkout','--shared',${JSON.stringify(fx.donor)},${JSON.stringify(path.join(fx.parent, 'prod-clone'))}], { allowFail: true }); process.exit(r.status);`], fx.parent);
  assert.notEqual(prod.status, 0, 'production git env must refuse file transport');
  assert.ok(!readdirSync(fx.parent).includes('prod-clone') || readdirSync(path.join(fx.parent, 'prod-clone')).length === 0);
});
