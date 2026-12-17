// Repair round 3 (review 84788607): exclusive lease transfer and recovery, discoverable intent,
// restore re-entry, and write-free preflight. Each test pairs the failing invariant with a positive
// control. Barriers run in this process (git-store test hooks) or through tests/light/harness.mjs;
// real child processes are killed for the uncatchable-exit case. Synthetic donors only.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { bootstrapUnderHarness, env, harness, light, lightHooked, makeDonor, must, recoverInterrupted, repo, sh } from './fixture.mjs';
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
const ownerOf = (root, name) => store.leaseOwner(root, name);
const deadPid = () => Number(must(process.execPath, ['-e', 'process.stdout.write(String(process.pid))']));
const goneToken = '00000000-0000-4000-8000-0000000000aa';
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
/**
 * Append one sealed record exactly as the tool's format defines it (independent of its writer):
 * sequence, key, namespace (none in a bare lease root), predecessor digest and body checksum.
 */
function forgeSlot(root, name, body) {
  const dir = path.join(root, 'locks', `${name}.log`);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const slots = readdirSync(dir).filter((entry) => /^[0-9]{8}\.json$/.test(entry)).sort();
  const prev = slots.length ? sha(readFileSync(path.join(dir, slots.at(-1)))) : 'genesis';
  let namespace = null;
  try { namespace = JSON.parse(readFileSync(path.join(root, 'namespace.json'), 'utf8')).namespace ?? null; } catch { namespace = null; }
  const full = { v: 2, seq: slots.length, key: name, namespace, prev, ...body };
  const bytes = Buffer.from(JSON.stringify({ ...full, sum: sha(Buffer.from(JSON.stringify(full))) }) + '\n');
  writeFileSync(path.join(dir, `${String(slots.length).padStart(8, '0')}.json`), bytes, { flag: 'wx' });
  return { slot: path.join(dir, `${String(slots.length).padStart(8, '0')}.json`), bytes };
}
/** A claim left on this boot by a process that no longer exists (ESRCH). */
function plantGone(root, name, operation, extra = {}) {
  return forgeSlot(root, name, { kind: 'claim', token: goneToken, operation, pid: deadPid(), boot: store.bootId(), uid: process.getuid(), startedAt: 'then', ...extra });
}
const slotsOf = (root, name) => readdirSync(path.join(root, 'locks', `${name}.log`)).filter((entry) => entry.endsWith('.json')).sort();
const recordsOf = (root, name) => slotsOf(root, name).map((entry) => JSON.parse(readFileSync(path.join(root, 'locks', `${name}.log`, entry), 'utf8')));
function withHook(fn, body) {
  store.testHooks.at = fn;
  try { return body(); } finally { store.testHooks.at = null; }
}
const otherBoot = () => { const b = store.bootId(); return `${b[0] === '0' ? '1' : '0'}${b.slice(1)}`; };
const gitStore = path.join(repo, 'scripts/light/git-store.mjs');
const actors = new Set();
// A failed assertion must not leave a barrier actor running (it would hold the runner open).
test.afterEach(() => { for (const child of actors) child.kill('SIGKILL'); });
/** Bounded barrier wait: on timeout every actor is killed (no hang) and the test fails with `what`. */
async function until(cond, what, ms = 60_000) {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) { for (const child of actors) child.kill('SIGKILL'); assert.fail(`timed out waiting for ${what}`); }
    await new Promise((r) => setTimeout(r, 20));
  }
}
/** A real subprocess running `body` against git-store with file barriers; resolves its output. */
function actor(body) {
  const child = spawn(process.execPath, ['--input-type=module', '-e', `const s = await import(${JSON.stringify(gitStore)});
const fs = await import('node:fs');
const waitFor = (file) => { while (!fs.existsSync(file)) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20); };
const say = (text) => process.stdout.write(text + '\\n');
${body}`], { stdio: ['ignore', 'pipe', 'pipe'] });
  actors.add(child);
  child.once('exit', () => actors.delete(child));
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  let exited = false;
  child.done = new Promise((resolve) => child.once('exit', (code) => { exited = true; resolve({ code, out }); }));
  child.said = (text) => new Promise((resolve) => { const check = () => (out.includes(text) ? resolve(out) : exited ? resolve(null) : setTimeout(check, 20)); check(); });
  return child;
}

test('a claim is never taken over: a gone owner is refused at once with its checked recover command; recovery appends a finish and a replay cannot finish a successor', () => {
  const root = leaseRoot();
  const planted = plantGone(root, 'slug-x', 'op-1');
  const t = Date.now();
  assert.throws(() => store.acquire(root, 'slug-x', 'op-1', { waitMs: 5000 }), (e) => e.code === 'locked' && /proven gone.*recover slug-x --token 00000000-0000-4000-8000-0000000000aa/.test(e.message));
  assert.ok(Date.now() - t < 2500, 'waited for an owner that can never release');
  assert.equal(ownerOf(root, 'slug-x').token, goneToken, 'the claim was taken over');
  // Wrong token: refused, nothing changed.
  assert.throws(() => store.recoverLease(root, 'slug-x', '00000000-0000-4000-8000-0000000000bb'), (e) => e.code === 'recover-refused');
  assert.deepEqual(slotsOf(root, 'slug-x'), ['00000000.json']);
  const held = store.recoverLease(root, 'slug-x', goneToken);
  assert.equal(held.operation, 'op-1');
  // Append-only: the claim slot is retained byte-identical; the finish closes exactly that claim.
  assert.deepEqual(readFileSync(planted.slot), planted.bytes, 'claim record not retained');
  const finish = recordsOf(root, 'slug-x')[1];
  assert.deepEqual([finish.kind, finish.by, finish.claim.seq, finish.claim.token, finish.claim.digest, finish.proof.owner], ['finish', 'recover', 0, goneToken, sha(planted.bytes), 'esrch']);
  assert.equal(ownerOf(root, 'slug-x'), null);
  // A successor acquires; replaying the old recovery (or naming the live successor) changes nothing.
  const successor = store.acquire(root, 'slug-x', 'op-2');
  assert.throws(() => store.recoverLease(root, 'slug-x', goneToken), (e) => e.code === 'recover-refused');
  assert.throws(() => store.recoverLease(root, 'slug-x', successor.token), /recover-refused|running/);
  assert.equal(ownerOf(root, 'slug-x').token, successor.token, 'the live successor was displaced');
  assert.deepEqual(slotsOf(root, 'slug-x'), ['00000000.json', '00000001.json', '00000002.json']);
  successor();
  assert.deepEqual(store.leases(root), []);
  assert.deepEqual(recordsOf(root, 'slug-x').map((r) => `${r.kind}:${r.by ?? ''}`), ['claim:', 'finish:recover', 'claim:', 'finish:release']);
});

test('two concurrent recoverers: exactly one appends the finish, the other is refused', () => {
  const root = leaseRoot();
  plantGone(root, 'store', 'snapshot base');
  let inner = null;
  let outer = null;
  let entered = false;
  withHook((point) => {
    if (point === 'lease-recovering' && !entered) {
      entered = true;
      try { inner = store.recoverLease(root, 'store', goneToken); } catch (e) { inner = e; }
    }
  }, () => { try { outer = store.recoverLease(root, 'store', goneToken); } catch (e) { outer = e; } });
  const results = [inner, outer];
  assert.equal(results.filter((r) => r instanceof Error).length, 1, `not exactly one refusal: ${results.map(String)}`);
  assert.equal(results.find((r) => r instanceof Error).code, 'recover-refused');
  assert.equal(results.find((r) => !(r instanceof Error)).token, goneToken);
  assert.deepEqual(recordsOf(root, 'store').map((r) => r.kind), ['claim', 'finish'], 'a second finish was appended');
  // Positive control: the claim is free for the next holder.
  store.acquire(root, 'store', 'snapshot next')();
});

test('a claim is recovered only from a provably gone owner: live holder refused, killed holder (SIGKILL) recovered', async () => {
  const root = leaseRoot();
  const script = `const s = await import(${JSON.stringify(gitStore)});
s.acquire(${JSON.stringify(root)}, 'gen-x', 'op-k'); process.stdout.write('held\\n'); setInterval(() => {}, 1000);`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: ['ignore', 'pipe', 'inherit'] });
  const exited = new Promise((resolve) => child.once('exit', resolve));
  await new Promise((resolve) => child.stdout.once('data', resolve));
  const token = ownerOf(root, 'gen-x').token;
  try {
    // Live holder: acquire and recovery both refused, nothing changed.
    assert.throws(() => store.acquire(root, 'gen-x', 'op-other'), /its owner is running/);
    assert.throws(() => store.recoverLease(root, 'gen-x', token), (e) => e.code === 'recover-refused' && /running/.test(e.message));
    assert.equal(store.ownerState(ownerOf(root, 'gen-x')), 'live');
    assert.equal(ownerOf(root, 'gen-x').pid, child.pid);
    assert.deepEqual(slotsOf(root, 'gen-x'), ['00000000.json']);
  } finally {
    // Uncatchable exit (also when an assertion above failed): no exit handler runs, the claim stays.
    child.kill('SIGKILL');
    await exited;
  }
  assert.equal(store.ownerState(ownerOf(root, 'gen-x')), 'gone');
  assert.throws(() => store.acquire(root, 'gen-x', 'op-other'), (e) => e.code === 'locked' && /proven gone/.test(e.message));
  assert.equal(store.recoverLease(root, 'gen-x', token).pid, child.pid);
  const release = store.acquire(root, 'gen-x', 'op-other');
  release();
  assert.deepEqual(store.leases(root), []);
});

test('ownership proof is the boot id: another boot is gone; an existing PID, no/invalid boot or a malformed record never is', () => {
  const boot = store.bootId();
  assert.match(boot, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  if (process.platform === 'darwin') assert.equal(boot, must('/usr/sbin/sysctl', ['-n', 'kern.bootsessionuuid']).trim().toLowerCase());
  assert.equal(store.ownerState({ pid: process.pid, boot }), 'live');
  assert.equal(store.ownerState({ pid: deadPid(), boot }), 'gone');
  assert.equal(store.ownerState({ pid: process.pid, boot: otherBoot() }), 'gone', 'another boot is proof even if the PID runs now');
  assert.equal(store.ownerState({ pid: deadPid() }), 'unknown');
  assert.equal(store.ownerState({ pid: deadPid(), boot: 'not-a-boot' }), 'unknown');
  assert.equal(store.ownerState({ pid: 'x', boot }), 'unknown');
  assert.equal(store.ownerState(null), 'unknown');
  // An unprovable owner is not recoverable; the hostname plays no part.
  const root = leaseRoot();
  plantGone(root, 'slug-y', 'op-y', { boot: undefined, host: os.hostname() });
  assert.throws(() => store.recoverLease(root, 'slug-y', goneToken), /not provably gone/);
  assert.throws(() => store.acquire(root, 'slug-y', 'op-y'), /cannot be proven to have exited/);
  assert.equal(ownerOf(root, 'slug-y').token, goneToken);
  assert.deepEqual(slotsOf(root, 'slug-y'), ['00000000.json']);
});

test('S3 claim log: a tampered, gapped, foreign or impossible log blocks claim and recovery unchanged; the intact log is the control', () => {
  const root = leaseRoot();
  const planted = plantGone(root, 'gen-t', 'op-t');
  const dir = path.join(root, 'locks', 'gen-t.log');
  const cases = {
    checksum: () => writeFileSync(planted.slot, planted.bytes.toString().replace('"op-t"', '"op-u"')),
    gap: () => renameSync(planted.slot, path.join(dir, '00000001.json')),
    foreign: () => writeFileSync(path.join(dir, 'owner.json'), '{}'),
    'second claim': () => forgeSlot(root, 'gen-t', { kind: 'claim', token: '00000000-0000-4000-8000-0000000000cc', operation: 'op-v', pid: deadPid(), boot: store.bootId(), startedAt: 'then' }),
  };
  for (const [label, tamper] of Object.entries(cases)) {
    tamper();
    const before = readdirSync(dir).sort();
    assert.throws(() => store.acquire(root, 'gen-t', 'op-new'), (e) => e.code === 'claim-log-invalid', `${label}: claim not blocked`);
    assert.throws(() => store.recoverLease(root, 'gen-t', goneToken), (e) => e.code === 'recover-refused' && /invalid/.test(e.message), `${label}: recovery not blocked`);
    assert.deepEqual(readdirSync(dir).sort(), before, `${label}: the log was changed`);
    assert.equal(store.leases(root)[0].state, 'invalid', `${label}: not reported as conflicted`);
    for (const entry of readdirSync(dir)) unlinkSync(path.join(dir, entry));
    writeFileSync(planted.slot, planted.bytes);
  }
  // Control: the intact log recovers and is then claimable.
  store.recoverLease(root, 'gen-t', goneToken);
  store.acquire(root, 'gen-t', 'op-new')();
});

test('S3 same predecessor, two claimants (real processes released together): exactly one successor is linked, the other re-reads and is refused', async () => {
  const root = leaseRoot();
  const gate = path.join(root, 'gate');
  const claimant = (tag) => actor(`s.testHooks.at = (point, data) => {
  if (point === 'slot-linking' && data.kind === 'claim') { fs.writeFileSync(${JSON.stringify(root)} + '/${tag}.ready', ''); waitFor(${JSON.stringify(gate)}); }
};
try { const release = s.acquire(${JSON.stringify(root)}, 'slug-race', 'op-${tag}'); s.testHooks.at = null; say('won ' + release.token); waitFor(${JSON.stringify(root)} + '/done'); release(); }
catch (e) { say('refused ' + e.code + ' ' + e.message); }`);
  const a = claimant('a');
  const b = claimant('b');
  await until(() => existsSync(path.join(root, 'a.ready')) && existsSync(path.join(root, 'b.ready')), 'both actors at the barrier');
  // Both computed the same successor of the same (genesis) predecessor before either linked it.
  writeFileSync(gate, '');
  await Promise.race([a.said('won'), b.said('won')]);
  await Promise.race([a.said('refused'), b.said('refused')]);
  writeFileSync(path.join(root, 'done'), '');
  const outs = [(await a.done).out, (await b.done).out];
  assert.equal(outs.filter((o) => o.startsWith('won')).length, 1, outs.join('\n'));
  assert.match(outs.find((o) => o.startsWith('refused')), /refused locked .*its owner is running/);
  const records = recordsOf(root, 'slug-race');
  assert.deepEqual(records.map((r) => r.kind), ['claim', 'finish'], 'a double successor was linked');
  assert.equal(records[0].prev, 'genesis');
  assert.ok(!readdirSync(path.join(root, 'locks', 'slug-race.log')).some((entry) => entry.startsWith('.tmp-')), 'the loser left its temp record');
});

test('S3 two recoverers race while a live successor claims in between: one finish, the stale recoverer cannot finish the successor', async () => {
  const root = leaseRoot();
  plantGone(root, 'serve-r', 'op-dead');
  const recoverer = (tag) => actor(`s.testHooks.at = (point) => {
  if (point === 'lease-recovering') { fs.writeFileSync(${JSON.stringify(root)} + '/${tag}.ready', ''); waitFor(${JSON.stringify(root)} + '/${tag}.go'); }
};
try { s.recoverLease(${JSON.stringify(root)}, 'serve-r', '${goneToken}'); say('recovered'); } catch (e) { say('refused ' + e.code + ' ' + e.message); }`);
  const a = recoverer('a');
  const b = recoverer('b');
  await until(() => existsSync(path.join(root, 'a.ready')) && existsSync(path.join(root, 'b.ready')), 'both actors at the barrier');
  writeFileSync(path.join(root, 'a.go'), '');
  assert.match((await a.done).out, /^recovered/);
  // A live successor claims before the second recoverer continues with its (now stale) decision.
  const successor = actor(`const release = s.acquire(${JSON.stringify(root)}, 'serve-r', 'op-live'); say('held ' + release.token); waitFor(${JSON.stringify(root)} + '/stop'); release();`);
  const token = /held (\S+)/.exec(await successor.said('held'))[1];
  writeFileSync(path.join(root, 'b.go'), '');
  const second = (await b.done).out;
  assert.match(second, /refused recover-refused .*(changed while recovering|recovered or changed|now held)/);
  assert.equal(ownerOf(root, 'serve-r').token, token, 'the live successor was finished by a stale recoverer');
  assert.throws(() => store.recoverLease(root, 'serve-r', token), /running/);
  writeFileSync(path.join(root, 'stop'), '');
  assert.equal((await successor.done).code, 0);
  assert.deepEqual(recordsOf(root, 'serve-r').map((r) => `${r.kind}:${r.by ?? ''}`), ['claim:', 'finish:recover', 'claim:', 'finish:release']);
});

test('S3 link visibility: a failure before the link leaves nothing; a durability error after the visible link is never read as unowned and is recovered only after the process is gone', async () => {
  const root = leaseRoot();
  // Before: nothing published, the next claim is genesis.
  withHook((point) => { if (point === 'slot-linking') throw Object.assign(new Error('injected before link'), { code: 'EIO' }); },
    () => assert.throws(() => store.acquire(root, 'gen-v', 'op-before'), /injected before link/));
  assert.deepEqual(readdirSync(path.join(root, 'locks', 'gen-v.log')), [], 'a record or temp file is visible after a pre-link failure');
  store.acquire(root, 'gen-v', 'op-control')();
  // After: a real process links its claim, then its directory fsync fails.
  const crashed = actor(`s.testHooks.at = (point, data) => { if (point === 'slot-linked' && data.kind === 'claim') throw Object.assign(new Error('injected fsync EIO'), { code: 'EIO' }); };
try { s.acquire(${JSON.stringify(root)}, 'gen-v', 'op-after'); say('acquired'); } catch (e) { say(e.code + ' ' + e.message); }`);
  const out = (await crashed.done).out;
  assert.match(out, /^claim-uncertain .*treated as published/);
  const token = /--token (\S+)/.exec(out)[1];
  const held = ownerOf(root, 'gen-v');
  assert.equal(held?.token, token, 'the possibly visible claim was not treated as held');
  assert.throws(() => store.acquire(root, 'gen-v', 'op-next'), (e) => e.code === 'locked' && /proven gone/.test(e.message));
  store.recoverLease(root, 'gen-v', token);
  store.acquire(root, 'gen-v', 'op-next')();
  assert.deepEqual(store.leases(root), []);
});

test('S3 bound child: a parent killed during a child is not enough; the exact child must be gone (or its unconfirmed launch explicitly excluded)', async () => {
  const root = leaseRoot();
  const parent = actor(`const release = s.acquire(${JSON.stringify(root)}, 'deps-c', 'npm ci');
s.testHooks.at = (point, data) => { if (point === 'child-launching') data.argv = ['/bin/sh', '-c', 'printf %s "$$" > "$0" && : > "$1" && while :; do sleep 1; done', data.pidFile, ${JSON.stringify(root)} + '/child.ready']; };
say('launching'); release.child('npm ci', ${JSON.stringify(root)} + '/region', '/bin/sh', ['-c', 'true']);`);
  await until(() => existsSync(path.join(root, 'child.ready')), 'the claim-bound child to start');
  parent.kill('SIGKILL');
  await parent.done;
  const held = ownerOf(root, 'deps-c');
  const [start] = store.readClaims(root, 'deps-c').children;
  const childPid = Number(readFileSync(start.child.pidFile, 'utf8'));
  try {
    assert.equal(store.ownerState(held), 'gone');
    assert.throws(() => store.recoverLease(root, 'deps-c', held.token), (e) => e.code === 'recover-refused' && /child npm ci .*still running/.test(e.message));
    assert.deepEqual(slotsOf(root, 'deps-c'), ['00000000.json', '00000001.json']);
  } finally { process.kill(childPid, 'SIGKILL'); }
  await until(() => store.ownerState({ pid: childPid, boot: held.boot }) === 'gone', 'the killed child to be gone');
  const done = store.recoverLease(root, 'deps-c', held.token);
  assert.deepEqual(done.children.map((c) => [c.pid, c.proof]), [[childPid, 'esrch']]);
  // A launch whose PID file never appeared can be neither confirmed nor excluded: refused until named.
  const early = actor(`const release = s.acquire(${JSON.stringify(root)}, 'deps-c', 'npm ci');
s.testHooks.at = (point) => { if (point === 'child-launching') { say('at launch'); process.kill(process.pid, 'SIGKILL'); } };
release.child('npm ci', 'region', '/bin/sh', ['-c', 'true']);`);
  await early.done;
  const second = ownerOf(root, 'deps-c');
  const [unconfirmed] = store.readClaims(root, 'deps-c').children;
  assert.throws(() => store.recoverLease(root, 'deps-c', second.token), (e) => e.code === 'recover-refused' && e.message.includes(`--child-absent ${unconfirmed.child.id}`));
  assert.throws(() => store.recoverLease(root, 'deps-c', second.token, { childAbsent: ['00000000-0000-4000-8000-000000000000'] }), (e) => e.code === 'recover-refused');
  assert.equal(store.recoverLease(root, 'deps-c', second.token, { childAbsent: [unconfirmed.child.id] }).children[0].proof, 'checked-absent');
  // Control: a child that ran to completion under a live holder needs no proof at all.
  const release = store.acquire(root, 'deps-c', 'npm ci');
  assert.equal(release.child('npm ci', 'region', '/bin/sh', ['-c', 'exit 0']).status, 0);
  assert.deepEqual(store.readClaims(root, 'deps-c').children, []);
  release();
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
  // Its slug lease is never taken over: the exact resume is refused until the checked recovery.
  const held = light(fx, ['open', 'zoom-lens', '--no-install', '--resume', operation]);
  assert.notEqual(held.status, 0, held.out);
  assert.match(held.out, /locked.*proven gone.*recover slug-zoom-lens --token/);
  assert.ok(!existsSync(opPath(fx, 'zoom-lens')));
  const token = /recover slug-zoom-lens --token ([0-9a-f-]+)/.exec(listed)[1];
  const recovered = light(fx, ['recover', 'slug-zoom-lens', '--token', token]);
  assert.equal(recovered.status, 0, recovered.out);
  // The retained intent still names the exact resume command.
  assert.ok(recovered.out.includes(`Re-enter the operation with: npm run light -- ${cmd[1]}`), recovered.out);
  // The claim is retained (append-only) and closed by a recover finish bound to it.
  const slugLog = store.readClaims(fx.root, 'slug-zoom-lens');
  assert.ok(slugLog.records.some((r) => r.kind === 'claim' && r.token === token && r.intent?.slug === 'zoom-lens'), 'intent claim not retained');
  assert.ok(slugLog.records.some((r) => r.kind === 'finish' && r.by === 'recover' && r.claim.token === token), 'no recover finish');
  // Until it is completed, the recovered intent keeps the slug: another operation is refused.
  const other = light(fx, ['open', 'zoom-lens', '--no-install']);
  assert.notEqual(other.status, 0, other.out);
  assert.match(other.out, /intent-unresolved/);
  assert.ok(other.out.includes(`Continue it with: npm run light -- ${cmd[1]}`), other.out);
  assert.match(light(fx, ['list']).out, /^intent\tzoom-lens\tunresolved/m);
  assert.ok(!existsSync(opPath(fx, 'zoom-lens')));
  const replay = light(fx, ['recover', 'slug-zoom-lens', '--token', token]);
  assert.notEqual(replay.status, 0, replay.out);
  assert.match(replay.out, /recover-refused/);
  const resumed = light(fx, ['open', 'zoom-lens', '--no-install', '--resume', operation]);
  assert.equal(resumed.status, 0, resumed.out);
  assert.equal(readOp(fx, 'zoom-lens').operation, operation);
  assert.equal(readOp(fx, 'zoom-lens').phase, 'ready');
  assert.deepEqual(store.leases(fx.root), []);
  // Completed: the intent no longer reserves anything.
  assert.doesNotMatch(light(fx, ['list']).out, /^intent\t/m);
});

test('an interrupted shared snapshot is journaled first and resumes by recovering the store lease', () => {
  const fx = makeDonor();
  const crashed = lightHooked(fx, { exitAt: 'store-leased' }, ['open', 'zoom-lens', '--no-install']);
  assert.equal(crashed.status, 75, crashed.out);
  assert.equal(readOp(fx, 'zoom-lens').phase, 'reserved', 'no journal record before the snapshot');
  assert.ok(store.isLocked(fx.root, 'store'));
  const cmd = /interrupted: npm run light -- (.*)$/m.exec(light(fx, ['list']).out);
  assert.ok(cmd);
  assert.match(light(fx, ['open', 'zoom-lens', '--no-install', '--resume', readOp(fx, 'zoom-lens').operation]).out, /locked/);
  assert.ok(recoverInterrupted(fx).includes('store'), 'the store lease was not listed as recoverable');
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
  recoverInterrupted(fx);
  const refused = light(fx, ['restore', 'zoom-lens', '--resume', op.operation]);
  assert.notEqual(refused.status, 0, refused.out);
  assert.ok(!existsSync(tree), 'the tree was moved on an unverified registration');
  assert.deepEqual(readFileSync(path.join(op.retirement.tree, lens)), before);
  writeFileSync(pointer, good);
  // Interrupted after the move: the next pass verifies the moved tree and does not move it again.
  assert.equal(lightHooked(fx, { exitAt: 'restore-moved' }, ['restore', 'zoom-lens', '--resume', op.operation]).status, 75);
  assert.ok(existsSync(path.join(tree, lens)) && !existsSync(op.retirement.tree));
  recoverInterrupted(fx);
  const done = light(fx, ['restore', 'zoom-lens', '--resume', op.operation]);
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
  recoverInterrupted(fx);
  const r = light(fx, ['restore', 'zoom-lens', '--resume', op.operation]);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /restore-ambiguous/);
  assert.equal(readFileSync(path.join(occupant, 'someone-else.txt'), 'utf8'), 'foreign 379');
  assert.ok(existsSync(path.join(op.retirement.tree, lens)), 'retained tree moved');
  // Positive control: once the occupant is moved away, restore completes.
  renameSync(occupant, path.join(fx.parent, 'occupant-moved'));
  assert.equal(light(fx, ['restore', 'zoom-lens', '--resume', op.operation]).status, 0);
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
  recoverInterrupted(fx);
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
