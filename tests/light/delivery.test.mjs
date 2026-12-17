import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync, appendFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import test from 'node:test';
import { createSourceArchive, filesBelow, sourceCatalog } from '../../scripts/source-archives.mjs';
import { cli, env, foreignText, harness, light, lightIn, makeDonor, repo } from './fixture.mjs';
import * as store from '../../scripts/light/git-store.mjs';

/** Claims still held (unfinished) under a light root; claim logs themselves are append-only and kept. */
const heldClaims = (root) => store.leases(root).map((lease) => lease.name);

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const fx = makeDonor();
const tree = path.join(fx.root, 'trees/zoom-lens');
const deps = ['--deps', repo];
let fullZip;

test('setup: open zoom-lens with an explicit dependency root', async () => {
  const r = light(fx, ['open', 'zoom-lens', '--no-install']);
  assert.equal(r.status, 0, r.out);
  const entry = (await sourceCatalog(repo)).find((item) => item.id === 'zoom-lens');
  fullZip = Buffer.from(await createSourceArchive(repo, entry, await filesBelow(path.join(repo, 'public'))));
});

// Transition from the retired live-adoption dev server (F delivery.test.mjs:235-432) to the e9273
// manual-restart snapshot, approved by the coordinator. Each retired contract -> its replacement:
//   "an edit publishes a new validated generation; served one never mutated"  -> dev is one immutable snapshot
//   "an invalid edit ... last good generation keeps being served"              -> same test (deleted file while A live) + start gate
//   "a type-invalid edit fails a later gate; same listener keeps token/page/ZIP" -> same test (TS2322 while A live) + start gate
//   "a candidate failing at startup/validation keeps the working listener"     -> start gate (injected self-check failure, good control)
//   "a commit failure ... serving record not writable"                         -> metadata write failure before/after promotion
//   "candidate public asset bytes differ ... rejected"                           -> corrupted CSS/WebP/NOTICE/ZIP refusal + binding check
//   "a failure after the public switch is rolled back"                           -> failure after sealing, before listen: no admission
//   "candidate probe requests every stylesheet/asset and opens an HMR socket"    -> exact-route test (every page ref, CSS type, NOTICE,
//                                                                                   WebP, ZIP, raw-path denials, WebSocket refused)
const readyLine = (role) => new RegExp(`light: ${role} (http://127\\.0\\.0\\.1:(\\d+))/demo/zoom-lens/ generation ([0-9a-f]{16}) run ([0-9a-f]{32}) zip ([0-9a-f]{64})`);
/** Start dev/preview and resolve on its printed readiness receipt (the only announcement). */
function start(role, port = 0) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, role, '--port', String(port), ...deps], { cwd: tree, env });
    let out = '';
    const on = (d) => {
      out += d;
      const m = readyLine(role).exec(out);
      if (m) resolve({ origin: m[1], port: Number(m[2]), G: m[3], R: m[4], zip: m[5], child, log: () => out });
    };
    child.stdout.on('data', on); child.stderr.on('data', on);
    child.on('exit', (code, signal) => reject(Object.assign(new Error(`${role} exited ${code ?? signal}: ${out}`), { out, code })));
    // Bounded: a server that never prints the readiness receipt is a failure, not a hang.
    setTimeout(() => { if (child.exitCode === null) child.kill('SIGKILL'); }, 180_000).unref();
  });
}
const halt = (s, signal = 'SIGTERM') => new Promise((resolve) => { s.child.removeAllListeners('exit'); s.child.on('exit', (code, sig) => resolve({ code, sig })); s.child.kill(signal); });
const portClosed = (port) => new Promise((resolve) => { const c = net.connect(port, '127.0.0.1'); c.on('connect', () => { c.destroy(); resolve(false); }); c.on('error', () => resolve(true)); });
/** Everything a page of this run can observe: ready tuple, HTML, every referenced module/stylesheet, ZIP. */
async function observe(origin) {
  const get = async (route) => { const r = await fetch(origin + route); return { status: r.status, g: r.headers.get('x-light-generation'), r: r.headers.get('x-light-run'), body: Buffer.from(await r.arrayBuffer()) }; };
  const ready = JSON.parse((await get('/__light/ready')).body);
  const page = await get('/demo/zoom-lens/');
  const refs = [...page.body.toString('utf8').matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]).sort();
  const assets = {};
  for (const ref of refs) { const a = await get(ref); assert.equal(a.status, 200, ref); assets[ref] = sha(a.body); assert.equal(a.g, ready.generation); assert.equal(a.r, ready.run); }
  const zip = await get('/source/zoom-lens.zip');
  assert.equal(page.status, 200); assert.equal(zip.status, 200);
  assert.equal(page.g, ready.generation); assert.equal(page.r, ready.run); assert.equal(zip.g, ready.generation);
  return { ready, html: sha(page.body), assets, zip: sha(zip.body) };
}
/** The CLI without blocking this event loop (a live server is polled meanwhile). */
const lightAsync = (args) => new Promise((resolve) => {
  const child = spawn(process.execPath, [cli, ...args, ...deps], { cwd: tree, env });
  let out = ''; child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
  child.on('exit', (status) => resolve({ status, out }));
});
const builtG = (out) => /generation ([0-9a-f]{16})/.exec(out)?.[1];
/** The generation the last build/sync in this file reported (there is no shared pointer file). */
let lastG = null;
const run = (args) => { const r = lightIn(tree, [...args, ...deps]); if (r.status === 0) lastG = builtG(r.out) ?? lastG; return r; };

test('dev is one immutable snapshot: A stays exact through an edit and a B\' build/export; stop+start serves B\' with a new run', async () => {
  const file = path.join(tree, 'src/demos/zoom-lens/parts.ts');
  const saved = readFileSync(file);
  const a = await start('dev');
  let b;
  try {
    assert.match(a.log(), /ready \(sync \d+ ms, typecheck \d+ ms, build \d+ ms, verify \d+ ms, listen\+self-check \d+ ms; rss \d+ MB/);
    const before = await observe(a.origin);
    assert.deepEqual([before.ready.generation, before.ready.run, before.ready.zipSha256], [a.G, a.R, a.zip]);
    assert.equal(before.ready.id, 'zoom-lens'); assert.equal(before.ready.role, 'dev');
    const servedGen = path.join(fx.root, 'gen/zoom-lens/generations', a.G, 'serve/src/demos/zoom-lens/parts.ts');
    const servedGenBytes = readFileSync(servedGen);
    // Retired contract "invalid / type-invalid edit keeps the last good generation": with A live, a
    // deleted selected file and a type-bad edit both fail their commands and A is untouched.
    unlinkSync(file);
    const missing = await lightAsync(['sync']);
    assert.notEqual(missing.status, 0); assert.match(missing.out, /selected-file-missing/);
    writeFileSync(file, Buffer.concat([saved, Buffer.from("\nexport const typeProbe379: number = 'not a number';\n")]));
    const typeBad = await lightAsync(['build']);
    assert.notEqual(typeBad.status, 0); assert.match(typeBad.out, /TS2322/);
    assert.deepEqual(await observe(a.origin), before, 'A changed after rejected edits');
    // Visible JS change and ZIP input change (parts.ts is authored source).
    writeFileSync(file, Buffer.concat([saved, Buffer.from("\n(globalThis as Record<string, unknown>).snapshotProbe379 = 'B prime';\n")]));
    let polling = true; const seen = [];
    const poller = (async () => { while (polling) { seen.push(JSON.stringify(await observe(a.origin))); await new Promise((r) => setTimeout(r, 50)); } })();
    const built = await lightAsync(['build']);
    assert.equal(built.status, 0, built.out);
    const exportDir = path.join(fx.parent, `export-bprime-${Date.now()}`);
    const exported = await lightAsync(['export', '--out', exportDir]);
    assert.equal(exported.status, 0, exported.out);
    polling = false; await poller;
    const gPrime = builtG(built.out);
    assert.ok(gPrime && gPrime !== a.G, built.out);
    assert.ok(seen.length >= 2, 'A was not observed during the B\' build');
    for (const item of seen) assert.equal(item, JSON.stringify(before), 'A changed while B\' was prepared');
    assert.deepEqual(await observe(a.origin), before, 'A changed after B\' was built (even on reload)');
    // Every emitted chunk of A (lazy demo chunks too), fetched from the live listener, is A's bytes.
    const aManifest = JSON.parse(readFileSync(path.join(fx.root, 'gen/zoom-lens/dist', a.G, 'light-manifest.json'), 'utf8'));
    const aChunks = Object.keys(aManifest.files).filter((name) => name.endsWith('.js'));
    assert.ok(aChunks.length > 1, 'expected lazy chunks');
    for (const name of aChunks) {
      const body = Buffer.from(await (await fetch(`${a.origin}/${name}`)).arrayBuffer());
      assert.equal(sha(body), aManifest.files[name].sha256, `A chunk ${name}`);
      assert.ok(!body.includes('snapshotProbe379'), `A serves B' code in ${name}`);
    }
    assert.deepEqual(readFileSync(servedGen), servedGenBytes, 'the served generation was mutated in place');
    // Stop: the socket is closed and nothing is left listening; restart on the same origin.
    assert.equal((await halt(a)).code, 0);
    assert.ok(await portClosed(a.port), 'listener survived stop');
    b = await start('dev', a.port);
    assert.equal(b.origin, a.origin);
    const after = await observe(b.origin);
    assert.equal(after.ready.generation, gPrime, 'restart does not serve the B\' generation');
    assert.notEqual(after.ready.run, a.R);
    const dist = path.join(fx.root, 'gen/zoom-lens/dist', gPrime);
    const manifest = JSON.parse(readFileSync(path.join(dist, 'light-manifest.json'), 'utf8'));
    for (const [ref, digest] of Object.entries(after.assets)) assert.equal(digest, manifest.files[ref.slice(1)].sha256, ref);
    let probeServed = false;
    for (const name of Object.keys(manifest.files).filter((item) => item.endsWith('.js'))) {
      const body = Buffer.from(await (await fetch(`${b.origin}/${name}`)).arrayBuffer());
      assert.equal(sha(body), manifest.files[name].sha256, `B' chunk ${name}`);
      probeServed ||= body.includes('snapshotProbe379');
    }
    assert.ok(probeServed, 'B\' JS not served');
    assert.equal(after.zip, sha(readFileSync(path.join(exportDir, 'zoom-lens-source.zip'))), 'served ZIP differs from the B\' export');
    assert.equal(after.zip, b.zip);
    // Unchanged restart: same generation, new run.
    assert.equal((await halt(b)).code, 0); b = null;
    const c = await start('dev', a.port);
    try {
      assert.equal(c.G, gPrime); assert.notEqual(c.R, a.R);
      assert.notEqual(c.R, after.ready.run);
    } finally { await halt(c); }
  } finally {
    if (b) await halt(b);
    writeFileSync(file, saved);
    if (a.child.exitCode === null) await halt(a);
  }
});

test('build: selected modules only, typechecked, manifest with digests, ZIP equal to the full gallery archive', () => {
  const r = run(['build']);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /typecheck ok/);
  const genRoot = path.join(fx.root, 'gen/zoom-lens');
  const generation = lastG;
  assert.ok(!existsSync(path.join(genRoot, 'current.json')), 'a shared current pointer was written');
  const out = path.join(genRoot, 'dist', generation);
  const manifest = JSON.parse(readFileSync(path.join(out, 'light-manifest.json'), 'utf8'));
  for (const id of manifest.modules) {
    assert.ok(id.startsWith('app:src/') || id.startsWith('app:index.html') || id.startsWith('dep:three/') || id.startsWith('\0'), `unexpected module ${id}`);
    assert.ok(!/robot|pixi|other|girl|warrior/.test(id), `foreign module ${id}`);
  }
  assert.ok(manifest.modules.includes('app:src/demos/zoom-lens/createZoomLensModel.ts'));
  for (const [name, record] of Object.entries(manifest.files)) {
    assert.equal(sha(readFileSync(path.join(out, name))), record.sha256, name);
    assert.ok(!readFileSync(path.join(out, name)).includes(foreignText), `foreign canary in ${name}`);
  }
  assert.ok(!Object.keys(manifest.files).some((name) => /other|CNAME|donate|living-room|phoenix/.test(name)));
  const zip = readFileSync(path.join(out, 'source/zoom-lens.zip'));
  assert.equal(sha(zip), sha(fullZip), 'selected ZIP must equal the full-checkout archive byte for byte');
  assert.ok(existsSync(path.join(out, 'references/zoom-lens.webp')));
});

/** Rewrite the build so its manifest is self-consistent with a forged ZIP (only evidence can tell). */
function forgeBuild() {
  const out = path.join(fx.root, 'gen/zoom-lens/dist', lastG);
  const manifestFile = path.join(out, 'light-manifest.json');
  const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
  const forged = Buffer.concat([readFileSync(path.join(out, 'source/zoom-lens.zip')), Buffer.from('forged')]);
  writeFileSync(path.join(out, 'source/zoom-lens.zip'), forged);
  manifest.files['source/zoom-lens.zip'] = { sha256: sha(forged), bytes: forged.byteLength };
  manifest.zip = { ...manifest.zip, sha256: sha(forged), bytes: forged.byteLength };
  writeFileSync(manifestFile, JSON.stringify(manifest, null, 2) + '\n');
  return { out, forged };
}

test('build reuse is bound to separate evidence and the generation\'s own ZIP, not a self-consistent manifest', () => {
  let r = run(['build']);
  assert.equal(r.status, 0, r.out);
  const { out } = forgeBuild();
  r = run(['build']);
  assert.equal(r.status, 0, r.out);
  assert.doesNotMatch(r.out, /verified existing build reused/, 'forged build was reused');
  assert.match(r.out, /quarantined at/);
  assert.equal(sha(readFileSync(path.join(out, 'source/zoom-lens.zip'))), sha(fullZip));
  // Positive control: the honest rebuild is reused on the next run.
  assert.match(run(['build']).out, /verified existing build reused/);
});

test('preview never serves a forged build: it refuses with the build command, nothing listens; after light:build it serves', async () => {
  forgeBuild();
  const refused = await start('preview').then((s) => halt(s).then(() => null), (error) => error);
  assert.ok(refused, 'preview announced a forged build');
  assert.match(refused.out, /preview-unbuilt[\s\S]*npm run light:build/);
  assert.doesNotMatch(refused.out, /light: preview http/);
  assert.equal(run(['build']).status, 0);
  const server = await start('preview');
  try {
    const zip = Buffer.from(await (await fetch(`${server.origin}/source/zoom-lens.zip`)).arrayBuffer());
    assert.equal(sha(zip), sha(fullZip), 'preview served forged ZIP bytes');
    assert.equal(server.zip, sha(fullZip));
  } finally { await halt(server); }
});

test('build never reuses tampered or padded output; preview refuses it until rebuilt', () => {
  const out = path.join(fx.root, 'gen/zoom-lens/dist', lastG);
  const manifest = JSON.parse(readFileSync(path.join(out, 'light-manifest.json'), 'utf8'));
  // Positive control: an untouched build is reused after verification.
  let r = run(['build']);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /verified existing build reused/);
  const js = Object.keys(manifest.files).find((name) => name.endsWith('.js'));
  const good = readFileSync(path.join(out, js));
  writeFileSync(path.join(out, js), Buffer.concat([good, Buffer.from('\n/* tampered */\n')]));
  writeFileSync(path.join(out, 'stray-canary.txt'), foreignText);
  r = run(['build']);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /quarantined at/);
  assert.deepEqual(readFileSync(path.join(out, js)), good, 'tampered build output was reused');
  assert.ok(!existsSync(path.join(out, 'stray-canary.txt')), 'stray file survived in the promoted build');
  assert.ok(!Object.keys(JSON.parse(readFileSync(path.join(out, 'light-manifest.json'), 'utf8')).files).some((name) => name.includes('stray')));
});

test('export CLI writes the same bytes and never overwrites', () => {
  const outDir = path.join(fx.parent, 'export');
  const r = lightIn(tree, ['export', '--out', outDir, ...deps]);
  assert.equal(r.status, 0, r.out);
  assert.equal(sha(readFileSync(path.join(outDir, 'zoom-lens-source.zip'))), sha(fullZip));
  assert.notEqual(lightIn(tree, ['export', '--out', outDir, ...deps]).status, 0);
});

test('a dependency store that does not match the pinned lockfile is refused before any generation write', () => {
  const fake = path.join(fx.parent, 'fake-deps');
  mkdirSync(path.join(fake, 'node_modules/three'), { recursive: true });
  writeFileSync(path.join(fake, 'node_modules/three/package.json'), JSON.stringify({ name: 'three', version: '0.0.0-foreign' }));
  const genRoot = path.join(fx.root, 'gen/zoom-lens/generations');
  const before = readdirSync(genRoot).sort();
  const r = lightIn(tree, ['sync', '--deps', fake]);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /deps-mismatch/);
  assert.deepEqual(readdirSync(genRoot).sort(), before);
  // Positive control: the matching install is accepted.
  assert.equal(lightIn(tree, ['sync', ...deps]).status, 0);
});

test('export refuses output inside the donor, the workspace or the private root before writing', () => {
  for (const out of [path.join(fx.donor, 'exported'), path.join(tree, 'exported'), path.join(fx.root, 'exported')]) {
    const r = lightIn(tree, ['export', '--out', out, ...deps]);
    assert.notEqual(r.status, 0, `${out}: ${r.out}`);
    assert.match(r.out, /output-overlap/);
    assert.ok(!existsSync(out), `${out} was created`);
  }
});

test('sync never reuses a generation whose bytes no longer match its manifest', () => {
  const genRoot = path.join(fx.root, 'gen/zoom-lens');
  const generation = lastG;
  const victim = path.join(genRoot, 'generations', generation, 'serve/src/demos/zoom-lens/parts.ts');
  const good = readFileSync(victim);
  writeFileSync(victim, Buffer.concat([good, Buffer.from('\n// tampered\n')]));
  const r = lightIn(tree, ['sync', ...deps]);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /quarantined/);
  assert.deepEqual(readFileSync(victim), good, 'tampered generation was reused');
});

const forbidden = ['/other.html', '/other.txt', '/public/other.txt', '/src/demos/other/probe.ts', '/references/other.png',
  '/src/pages/robotStudio.ts', '/package.json', '/scripts/light/workspace.mjs', '/node_modules/three/package.json',
  '/demo/other/', '/source/other.zip', '/src/demos/zoom-lens/NOTICE.txt?raw', '/.git/config', '/light-manifest.json',
  '/generation.json', '/authored/src/demos/registry.ts', '/@fs/etc/hosts', `/@fs${repo}/src/demos/warrior/createWarriorModel.ts`,
  '/src/demos/zoom-lens/../../../package.json', '/%2e%2e/package.json', '/index.html?import&raw'];

/** Raw HTTP/1.1 request (fetch normalizes paths and Host): status line only. */
const rawStatus = (port, lines) => new Promise((resolve) => {
  const c = net.connect(port, '127.0.0.1', () => c.write(`${lines.join('\r\n')}\r\n\r\n`));
  let data = '';
  c.on('data', (d) => { data += d; });
  c.on('close', () => resolve(data.split('\r\n')[0] || 'closed'));
  c.on('error', () => resolve('closed'));
  setTimeout(() => c.destroy(), 3000);
});

for (const command of ['dev', 'preview']) {
  test(`${command}: exact route, local ZIP, and 404 for everything outside the selection`, async () => {
    if (command === 'preview') assert.equal(run(['build']).status, 0);
    const server = await start(command);
    try {
      for (const route of ['/', '/demo/zoom-lens/']) {
        const response = await fetch(server.origin + route);
        assert.equal(response.status, 200, route);
        const html = await response.text();
        assert.match(html, /data-light-id="zoom-lens"/);
      }
      const zip = Buffer.from(await (await fetch(`${server.origin}/source/zoom-lens.zip`)).arrayBuffer());
      assert.equal(sha(zip), sha(fullZip), 'UI download bytes must equal CLI export');
      const ref = await fetch(`${server.origin}/references/zoom-lens.webp`);
      assert.equal(ref.status, 200);
      for (const route of forbidden) {
        const response = await fetch(server.origin + route);
        const body = Buffer.from(await response.arrayBuffer());
        assert.ok(response.status === 404 || response.status === 403, `${command} served ${route} (${response.status})`);
        assert.ok(!body.includes(foreignText), `${route} leaked a foreign canary`);
      }
      // Built output only: no raw TypeScript, catalog, Vite client, metadata or directory index.
      for (const route of ['/src/light/entry.ts', '/src/demos/registry.ts', '/@vite/client', '/assets/', '/references/', '/demo/zoom-lens', '/demo/zoom-lens/?x=1', '/source/zoom-lens.zip?download']) {
        assert.equal((await fetch(server.origin + route)).status, 404, `${command} served ${route}`);
      }
      const page = await (await fetch(server.origin + '/')).text();
      assert.equal(await (await fetch(`${server.origin}/demo/zoom-lens/index.html`)).text(), page, 'index.html alias differs');
      for (const ref of [...page.matchAll(/href="(\/assets\/[^"]+\.css)"/g)].map((m) => m[1])) {
        const css = await fetch(server.origin + ref);
        assert.equal(css.status, 200); assert.match(css.headers.get('content-type'), /^text\/css/);
      }
      // NOTICE reaches the page by its actual hashed URL with the exact input bytes.
      const notice = readFileSync(path.join(tree, 'src/demos/zoom-lens/NOTICE.txt'));
      const built = JSON.parse(readFileSync(path.join(fx.root, 'gen/zoom-lens/dist', server.G, 'light-manifest.json'), 'utf8'));
      const noticeName = Object.keys(built.files).find((name) => name.startsWith('assets/') && built.files[name].sha256 === sha(notice));
      assert.ok(noticeName, 'NOTICE.txt not emitted as a hashed asset');
      assert.deepEqual(Buffer.from(await (await fetch(`${server.origin}/${noticeName}`)).arrayBuffer()), notice);
      assert.deepEqual(Buffer.from(await (await fetch(`${server.origin}/references/zoom-lens.webp`)).arrayBuffer()), readFileSync(path.join(tree, 'public/references/zoom-lens.webp')));
      const zipHead = await fetch(`${server.origin}/source/zoom-lens.zip`, { method: 'HEAD' });
      assert.equal(zipHead.status, 200);
      assert.equal(zipHead.headers.get('content-disposition'), 'attachment; filename="zoom-lens-source.zip"');
      assert.equal(zipHead.headers.get('cache-control'), 'no-store');
      assert.equal((await fetch(`${server.origin}/`, { method: 'POST', body: 'x' })).status, 405);
      // Raw paths are judged before normalization; foreign Host and upgrades are refused.
      for (const target of ['/demo/zoom-lens/../../package.json', '/./index.html', '//index.html', '/%2e%2e/package.json', '/source/zoom-lens%2ezip']) {
        assert.match(await rawStatus(server.port, [`GET ${target} HTTP/1.1`, `Host: 127.0.0.1:${server.port}`, 'Connection: close']), / 404 /, target);
      }
      assert.match(await rawStatus(server.port, ['GET / HTTP/1.1', `Host: localhost:${server.port}`, 'Connection: close']), / 200 /);
      assert.match(await rawStatus(server.port, ['GET / HTTP/1.1', 'Host: evil.example', 'Connection: close']), / 421 /);
      assert.equal(await rawStatus(server.port, ['GET / HTTP/1.1', `Host: 127.0.0.1:${server.port}`, 'Upgrade: websocket', 'Connection: Upgrade',
        'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==', 'Sec-WebSocket-Version: 13']), 'closed', 'WebSocket upgrade was answered');
    } finally { await halt(server); }
  });
}

test('INT, TERM and HUP close the listener and release the serve claim; a second server for the slug is refused while one runs', async () => {
  for (const [command, signal] of [['dev', 'SIGINT'], ['preview', 'SIGTERM'], ['dev', 'SIGHUP']]) {
    const server = await start(command);
    assert.ok(store.isLocked(fx.root, 'serve-zoom-lens'), `${command}: serve claim not held while serving`);
    if (signal === 'SIGINT') {
      const second = await start('dev').then((s) => halt(s).then(() => null), (error) => error);
      assert.ok(second, 'a second server started for the same slug');
      assert.match(second.out, /locked/);
      assert.equal((await fetch(`${server.origin}/__light/ready`)).status, 200, 'refused second start disturbed the first');
    }
    const { code } = await halt(server, signal);
    assert.equal(code, 0, `${command} did not exit cleanly on ${signal}`);
    assert.ok(await portClosed(server.port), `${command}: listener survived ${signal}`);
    const left = heldClaims(fx.root);
    assert.deepEqual(left, [], `${command}: claims left after ${signal}: ${left.join(', ')}`);
  }
});

test('sync: dirty bytes win, a deleted selected file fails closed and keeps the previous generation', () => {
  const file = path.join(tree, 'src/demos/zoom-lens/parts.ts');
  const genRoot = path.join(fx.root, 'gen/zoom-lens');
  const first = builtG(lightIn(tree, ['sync', ...deps]).out);
  appendFileSync(file, '\n// local edit\n');
  let r = lightIn(tree, ['sync', ...deps]);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /dirty: src\/demos\/zoom-lens\/parts.ts/);
  const second = builtG(r.out);
  assert.notEqual(second, first);
  assert.ok(readFileSync(path.join(genRoot, 'generations', second, 'serve/src/demos/zoom-lens/parts.ts'), 'utf8').endsWith('// local edit\n'));
  const saved = readFileSync(file);
  unlinkSync(file);
  r = lightIn(tree, ['sync', ...deps]);
  assert.notEqual(r.status, 0);
  assert.match(r.out, /selected-file-missing/);
  assert.ok(readdirSync(path.join(genRoot, 'generations')).includes(second), 'previous generation removed');
  writeFileSync(file, saved);
  assert.ok(readdirSync(path.join(genRoot, 'generations')).includes(first), 'previous good generation retained');
});

test('dev start is all-or-nothing: type-bad, deleted or invalid input, an occupied port or a failed self-check never announce, leave no listener or claim; fixed input then starts', async () => {
  const file = path.join(tree, 'src/demos/zoom-lens/parts.ts');
  const saved = readFileSync(file);
  const failed = (p) => p.then((s) => halt(s).then(() => assert.fail(`announced: ${s.log()}`)), (error) => error);
  const clean = () => assert.deepEqual(heldClaims(fx.root), [], 'claim left behind');
  try {
    appendFileSync(file, "\nexport const typeProbe379: number = 'not a number';\n");
    let e = await failed(start('dev'));
    assert.match(e.out, /typecheck[\s\S]*TS2322/); assert.doesNotMatch(e.out, /light: dev http/); clean();
    unlinkSync(file);
    e = await failed(start('dev'));
    assert.match(e.out, /selected-file-missing/); clean();
    writeFileSync(file, saved);
    // Occupied port: refused at bind, no retry on another port.
    const blocker = net.createServer().listen(0, '127.0.0.1');
    await new Promise((r) => blocker.once('listening', r));
    try {
      e = await failed(start('dev', blocker.address().port));
      assert.match(e.out, /port-in-use|in use/); clean();
    } finally { blocker.close(); }
    for (const bad of ['-1', '70000', 'abc', '1.5']) {
      const r = lightIn(tree, ['dev', '--port', bad, ...deps]);
      assert.equal(r.status, 64, `${bad}: ${r.out}`);
    }
    clean();
    // Harness-injected failure inside the startup self-check (same handler, before readiness).
    const child = spawn(process.execPath, [harness, JSON.stringify({ failAt: { point: 'serve-probe' } }), 'dev', '--port', '0', ...deps], { cwd: tree, env });
    let out = ''; child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
    const code = await new Promise((r) => child.on('exit', r));
    assert.notEqual(code, 0); assert.match(out, /injected failure at serve-probe/); assert.doesNotMatch(out, /light: dev http/); clean();
    // Positive control: the fixed input starts and announces.
    const ok = await start('dev');
    await halt(ok);
  } finally { writeFileSync(file, saved); }
});

test('build verification binds public WebP, the NOTICE asset by digest and hashed URL, and both stylesheets', async () => {
  assert.equal(run(['build']).status, 0);
  const projection = await import('../../scripts/light/projection.mjs');
  const vite = await import('../../scripts/light/vite.mjs');
  const tools = await vite.loadTools(repo);
  const ctx = () => vite.context(projection.loadGeneration({ root: fx.root }, 'zoom-lens', lastG), tools);
  assert.equal(await vite.verifyBuild(ctx()), null, 'positive control');
  const webp = ctx(); webp.manifest.assets['/references/zoom-lens.webp'] = sha('changed webp');
  assert.match(await vite.verifyBuild(webp), /public asset \/references\/zoom-lens.webp/);
  const notice = ctx(); notice.manifest.serve['src/demos/zoom-lens/NOTICE.txt'] = sha('changed notice');
  assert.match(await vite.verifyBuild(notice), /NOTICE.txt was emitted 0 times/);
  const css = ctx(); css.manifest.serve['src/extra-unbuilt.css'] = sha('x');
  assert.match(await vite.verifyBuild(css), /src\/extra-unbuilt.css is not in the module graph/);
});

test('corrupted selected CSS, WebP, NOTICE or ZIP output is refused by preview and rebuilt by build; the good build is a control', async () => {
  assert.equal(run(['build']).status, 0);
  const out = path.join(fx.root, 'gen/zoom-lens/dist', lastG);
  const manifest = JSON.parse(readFileSync(path.join(out, 'light-manifest.json'), 'utf8'));
  const notice = sha(readFileSync(path.join(tree, 'src/demos/zoom-lens/NOTICE.txt')));
  const victims = {
    css: Object.keys(manifest.files).find((name) => name.endsWith('.css')),
    webp: 'references/zoom-lens.webp',
    notice: Object.keys(manifest.files).find((name) => name.startsWith('assets/') && manifest.files[name].sha256 === notice),
    zip: 'source/zoom-lens.zip',
  };
  for (const [kind, name] of Object.entries(victims)) {
    assert.ok(name, `${kind} output missing`);
    const good = readFileSync(path.join(out, name));
    writeFileSync(path.join(out, name), Buffer.concat([good, Buffer.from('corrupted-by-test-379')]));
    const refused = await start('preview').then((s) => halt(s).then(() => null), (error) => error);
    assert.ok(refused, `preview announced a build with corrupted ${kind}`);
    assert.match(refused.out, /preview-unbuilt/); assert.doesNotMatch(refused.out, /light: preview http/);
    assert.deepEqual(heldClaims(fx.root), [], `claim left after ${kind} refusal`);
    const rebuilt = run(['build']);
    assert.equal(rebuilt.status, 0, rebuilt.out); assert.match(rebuilt.out, /quarantined at/);
    assert.deepEqual(readFileSync(path.join(out, name)), good, `${kind} not restored by the rebuild`);
    const ok = await start('preview');
    try {
      assert.deepEqual(Buffer.from(await (await fetch(`${ok.origin}/${name}`)).arrayBuffer()), good, `${kind} served bytes`);
    } finally { await halt(ok); }
  }
});

test('a metadata write failure before or after build promotion, or after sealing, never admits a server; ownership is released and a later start is correct', async () => {
  const file = path.join(tree, 'src/demos/zoom-lens/parts.ts');
  const saved = readFileSync(file);
  const dist = path.join(fx.root, 'gen/zoom-lens/dist');
  const failedStart = (scenario) => new Promise((resolve) => {
    const child = spawn(process.execPath, [harness, JSON.stringify(scenario), 'dev', '--port', '0', ...deps], { cwd: tree, env });
    let out = ''; child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
    child.on('exit', (code) => resolve({ code, out }));
  });
  try {
    // Before: the output directory is not writable (real fault, no hook) for a new generation.
    appendFileSync(file, "\nexport const metadataProbe379 = 'before';\n");
    chmodSync(dist, 0o500);
    let e;
    try { e = await start('dev').then((s) => halt(s).then(() => null), (error) => error); } finally { chmodSync(dist, 0o700); }
    assert.ok(e, 'dev announced although its build could not be written');
    assert.match(e.out, /EACCES|permission denied/i); assert.doesNotMatch(e.out, /light: dev http/);
    assert.deepEqual(heldClaims(fx.root), []);
    // After: the build directory was renamed into place but its evidence was never written.
    let r = await failedStart({ failAt: { point: 'build-promoted' } });
    assert.notEqual(r.code, 0); assert.match(r.out, /injected failure at build-promoted/); assert.doesNotMatch(r.out, /light: dev http/);
    assert.deepEqual(heldClaims(fx.root), []);
    const g = builtG(lightIn(tree, ['sync', ...deps]).out);
    assert.ok(existsSync(path.join(dist, g)) && !existsSync(`${path.join(dist, g)}.evidence.json`), 'promotion without evidence not reproduced');
    // After sealing, before the listener exists. This start also proves that output without
    // evidence is never reused: it is quarantined and rebuilt before sealing.
    r = await failedStart({ failAt: { point: 'serve-sealed' } });
    assert.notEqual(r.code, 0); assert.match(r.out, /injected failure at serve-sealed/); assert.doesNotMatch(r.out, /light: dev http/);
    assert.match(r.out, /quarantined at/);
    assert.deepEqual(heldClaims(fx.root), []);
    // Good control: the rebuilt, evidenced output is verified and served.
    const ok = await start('dev');
    try {
      assert.equal(ok.G, g);
      const ready = await (await fetch(`${ok.origin}/__light/ready`)).json();
      assert.equal(ready.generation, g);
      assert.equal(ready.manifestSha256, JSON.parse(readFileSync(`${path.join(dist, g)}.evidence.json`, 'utf8')).manifestSha256);
    } finally { await halt(ok); }
  } finally { chmodSync(dist, 0o700); writeFileSync(file, saved); }
});

test('sync never adopts or writes into an unmarked generated directory', () => {
  const own = makeDonor();
  assert.equal(light(own, ['open', 'zoom-lens', '--no-install']).status, 0);
  const ownTree = path.join(own.root, 'trees/zoom-lens');
  const unmarked = path.join(own.root, 'gen/zoom-lens');
  mkdirSync(unmarked);
  const r = lightIn(ownTree, ['sync', ...deps]);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /gen-foreign/);
  assert.deepEqual(readdirSync(unmarked), [], 'a marker or child was written into an unmarked directory');
  // Positive control: once it is moved aside, sync creates its own marked tree.
  renameSync(unmarked, path.join(own.parent, 'unmarked-moved'));
  assert.equal(lightIn(ownTree, ['sync', ...deps]).status, 0);
  assert.ok(existsSync(path.join(unmarked, 'owner.json')));
});

test('remove refuses while edits exist and retains the workspace and owned generated data once clean', () => {
  let r = light(fx, ['remove', 'zoom-lens']);
  assert.notEqual(r.status, 0);
  assert.match(r.out, /dirty/);
  lightIn(tree, ['sync', ...deps]);
  const restore = (args) => { const p = spawn('git', args, { cwd: tree }); return new Promise((res) => p.on('exit', res)); };
  return restore(['checkout', '--', 'src/demos/zoom-lens/parts.ts']).then(() => {
    r = light(fx, ['remove', 'zoom-lens']);
    assert.equal(r.status, 0, r.out);
    assert.ok(!existsSync(tree));
    assert.ok(!existsSync(path.join(fx.root, 'gen/zoom-lens')));
    assert.match(r.out, /generated data retained at /);
    const retained = /workspace +retained at (\S+)/.exec(r.out)[1];
    assert.ok(existsSync(path.join(retained, 'src/demos/zoom-lens/parts.ts')), 'author tree not retained');
  });
});
