import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync, appendFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createSourceArchive, filesBelow, sourceCatalog } from '../../scripts/source-archives.mjs';
import { cli, env, foreignText, harness, light, lightIn, makeDonor, repo } from './fixture.mjs';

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

test('build: selected modules only, typechecked, manifest with digests, ZIP equal to the full gallery archive', () => {
  const r = lightIn(tree, ['build', ...deps]);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /typecheck ok/);
  const genRoot = path.join(fx.root, 'gen/zoom-lens');
  const { generation } = JSON.parse(readFileSync(path.join(genRoot, 'current.json'), 'utf8'));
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
  const genRoot = path.join(fx.root, 'gen/zoom-lens');
  const { generation } = JSON.parse(readFileSync(path.join(genRoot, 'current.json'), 'utf8'));
  const out = path.join(genRoot, 'dist', generation);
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
  let r = lightIn(tree, ['build', ...deps]);
  assert.equal(r.status, 0, r.out);
  const { out } = forgeBuild();
  r = lightIn(tree, ['build', ...deps]);
  assert.equal(r.status, 0, r.out);
  assert.doesNotMatch(r.out, /verified existing build reused/, 'forged build was reused');
  assert.match(r.out, /quarantined at/);
  assert.equal(sha(readFileSync(path.join(out, 'source/zoom-lens.zip'))), sha(fullZip));
  // Positive control: the honest rebuild is reused on the next run.
  assert.match(lightIn(tree, ['build', ...deps]).out, /verified existing build reused/);
});

test('preview never serves a forged build: it is quarantined and rebuilt first', async () => {
  forgeBuild();
  const server = await serve('preview');
  try {
    const zip = Buffer.from(await (await fetch(`${server.origin}/source/zoom-lens.zip`)).arrayBuffer());
    assert.equal(sha(zip), sha(fullZip), 'preview served forged ZIP bytes');
  } finally { await stop(server); }
});

test('build never reuses tampered or padded output; preview refuses it until rebuilt', () => {
  const genRoot = path.join(fx.root, 'gen/zoom-lens');
  const { generation } = JSON.parse(readFileSync(path.join(genRoot, 'current.json'), 'utf8'));
  const out = path.join(genRoot, 'dist', generation);
  const manifest = JSON.parse(readFileSync(path.join(out, 'light-manifest.json'), 'utf8'));
  // Positive control: an untouched build is reused after verification.
  let r = lightIn(tree, ['build', ...deps]);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /verified existing build reused/);
  const js = Object.keys(manifest.files).find((name) => name.endsWith('.js'));
  const good = readFileSync(path.join(out, js));
  writeFileSync(path.join(out, js), Buffer.concat([good, Buffer.from('\n/* tampered */\n')]));
  writeFileSync(path.join(out, 'stray-canary.txt'), foreignText);
  r = lightIn(tree, ['build', ...deps]);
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
  const { generation } = JSON.parse(readFileSync(path.join(genRoot, 'current.json'), 'utf8'));
  const victim = path.join(genRoot, 'generations', generation, 'serve/src/demos/zoom-lens/parts.ts');
  const good = readFileSync(victim);
  writeFileSync(victim, Buffer.concat([good, Buffer.from('\n// tampered\n')]));
  const r = lightIn(tree, ['sync', ...deps]);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /quarantined/);
  assert.deepEqual(readFileSync(victim), good, 'tampered generation was reused');
});

function serve(command, scenario = null) {
  return new Promise((resolve, reject) => {
    const entry = scenario ? [harness, JSON.stringify(scenario)] : [cli];
    const child = spawn(process.execPath, [...entry, command, '--port', '0', ...deps], { cwd: tree, env });
    let out = '';
    const onData = (d) => {
      out += d;
      const m = /(http:\/\/127\.0\.0\.1:\d+)\//.exec(out);
      if (m) resolve({ origin: m[1], child, log: () => out });
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('exit', (code) => reject(new Error(`${command} exited ${code}: ${out}`)));
  });
}
const stop = (server) => new Promise((resolve) => { server.child.removeAllListeners('exit'); server.child.on('exit', resolve); server.child.kill('SIGTERM'); });

const forbidden = ['/other.html', '/other.txt', '/public/other.txt', '/src/demos/other/probe.ts', '/references/other.png',
  '/src/pages/robotStudio.ts', '/package.json', '/scripts/light/workspace.mjs', '/node_modules/three/package.json',
  '/demo/other/', '/source/other.zip', '/src/demos/zoom-lens/NOTICE.txt?raw', '/.git/config', '/light-manifest.json',
  '/generation.json', '/authored/src/demos/registry.ts', '/@fs/etc/hosts', `/@fs${repo}/src/demos/warrior/createWarriorModel.ts`,
  '/src/demos/zoom-lens/../../../package.json', '/%2e%2e/package.json', '/index.html?import&raw'];

for (const command of ['dev', 'preview']) {
  test(`${command}: exact route, local ZIP, and 404 for everything outside the selection`, async () => {
    const server = await serve(command);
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
      if (command === 'dev') {
        const entry = await fetch(`${server.origin}/src/light/entry.ts`);
        assert.equal(entry.status, 200);
        const registry = await (await fetch(`${server.origin}/src/demos/registry.ts`)).text();
        assert.ok(!registry.includes("'tropical-island'"), 'raw catalog served');
      }
    } finally { await stop(server); }
  });
}

test('a stopped dev or preview server releases its leases (no stale lease left for removal)', async () => {
  for (const command of ['dev', 'preview']) {
    const server = await serve(command);
    assert.ok(existsSync(path.join(fx.root, 'locks/serve-zoom-lens.lock')), `${command}: serve lease not held while serving`);
    await stop(server);
    const left = readdirSync(path.join(fx.root, 'locks'));
    assert.deepEqual(left, [], `${command}: leases left after a clean stop: ${left.join(', ')}`);
  }
});

test('sync: dirty bytes win, a deleted selected file fails closed and keeps the previous generation', () => {
  const file = path.join(tree, 'src/demos/zoom-lens/parts.ts');
  const genRoot = path.join(fx.root, 'gen/zoom-lens');
  const first = JSON.parse(readFileSync(path.join(genRoot, 'current.json'), 'utf8')).generation;
  appendFileSync(file, '\n// local edit\n');
  let r = lightIn(tree, ['sync', ...deps]);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /dirty: src\/demos\/zoom-lens\/parts.ts/);
  const second = JSON.parse(readFileSync(path.join(genRoot, 'current.json'), 'utf8')).generation;
  assert.notEqual(second, first);
  assert.ok(readFileSync(path.join(genRoot, 'generations', second, 'serve/src/demos/zoom-lens/parts.ts'), 'utf8').endsWith('// local edit\n'));
  const saved = readFileSync(file);
  unlinkSync(file);
  r = lightIn(tree, ['sync', ...deps]);
  assert.notEqual(r.status, 0);
  assert.match(r.out, /selected-file-missing/);
  assert.equal(JSON.parse(readFileSync(path.join(genRoot, 'current.json'), 'utf8')).generation, second);
  writeFileSync(file, saved);
  assert.ok(readdirSync(path.join(genRoot, 'generations')).includes(first), 'previous good generation retained');
});

test('dev: an edit publishes a new validated generation; the served one is never mutated in place', async () => {
  const server = await serve('dev');
  const genRoot = path.join(fx.root, 'gen/zoom-lens');
  const file = path.join(tree, 'src/demos/zoom-lens/parts.ts');
  try {
    const first = JSON.parse(readFileSync(path.join(genRoot, 'current.json'), 'utf8')).generation;
    const served = path.join(genRoot, 'generations', first, 'serve/src/demos/zoom-lens/parts.ts');
    const before = readFileSync(served);
    // A real export (a comment would be stripped by the TS transform and never be observable).
    appendFileSync(file, "\nexport const hmrProbe379 = 'hmr edit 379';\n");
    let body = '';
    for (let i = 0; i < 100 && !body.includes('hmr edit 379'); i++) {
      await new Promise((r) => setTimeout(r, 200));
      try { body = await (await fetch(`${server.origin}/src/demos/zoom-lens/parts.ts`)).text(); } catch { body = ''; }
    }
    assert.ok(body.includes('hmr edit 379'), `edit not adopted: ${server.log()}`);
    assert.deepEqual(readFileSync(served), before, 'previous generation bytes changed in place');
    assert.notEqual(JSON.parse(readFileSync(path.join(genRoot, 'current.json'), 'utf8')).generation, first);
  } finally { await stop(server); }
});

test('dev: an invalid edit is reported and the last good generation keeps being served', async () => {
  const server = await serve('dev');
  const genRoot = path.join(fx.root, 'gen/zoom-lens');
  const file = path.join(tree, 'src/demos/zoom-lens/parts.ts');
  const saved = readFileSync(file);
  try {
    const good = JSON.parse(readFileSync(path.join(genRoot, 'current.json'), 'utf8')).generation;
    // Positive control: the selected module is served now.
    assert.equal((await fetch(`${server.origin}/src/demos/zoom-lens/parts.ts`)).status, 200);
    unlinkSync(file);
    for (let i = 0; i < 100 && !/still serving last good generation/.test(server.log()); i++) await new Promise((r) => setTimeout(r, 200));
    assert.match(server.log(), /selected-file-missing.*still serving last good generation/);
    assert.equal((await fetch(`${server.origin}/src/demos/zoom-lens/parts.ts`)).status, 200, 'last good generation no longer served');
    assert.equal(JSON.parse(readFileSync(path.join(genRoot, 'current.json'), 'utf8')).generation, good);
  } finally { writeFileSync(file, saved); await stop(server); }
});

const currentToken = () => JSON.parse(readFileSync(path.join(fx.root, 'gen/zoom-lens/current.json'), 'utf8')).generation;
async function snapshot(origin) {
  const page = await fetch(`${origin}/demo/zoom-lens/`);
  const zip = Buffer.from(await (await fetch(`${origin}/source/zoom-lens.zip`)).arrayBuffer());
  const parts = await (await fetch(`${origin}/src/demos/zoom-lens/parts.ts`)).text();
  return { status: page.status, html: await page.text(), zip: sha(zip), parts };
}

test('dev: a type-invalid edit fails a later gate; the same listener keeps the token, page and ZIP', async () => {
  const server = await serve('dev');
  const file = path.join(tree, 'src/demos/zoom-lens/parts.ts');
  const saved = readFileSync(file);
  try {
    const good = currentToken();
    const before = await snapshot(server.origin);
    assert.equal(before.status, 200);
    appendFileSync(file, "\nexport const typeProbe379: number = 'not a number';\n");
    for (let i = 0; i < 150 && !/candidate rejected/.test(server.log()); i++) await new Promise((r) => setTimeout(r, 200));
    assert.match(server.log(), /candidate rejected \(typecheck\)[\s\S]*TS2322[\s\S]*still serving last good generation/);
    assert.equal(currentToken(), good, 'current token moved to a rejected candidate');
    const after = await snapshot(server.origin);
    assert.deepEqual({ ...after }, { ...before }, 'served page, module or ZIP changed after a rejected candidate');
    assert.ok(!after.parts.includes('typeProbe379'));
  } finally { writeFileSync(file, saved); await stop(server); }
});

test('dev: a candidate failing at startup/validation keeps the working listener; a valid one is handed over', async () => {
  // Injected (harness only) failure at the candidate gate after the first adoption.
  const server = await serve('dev', { failAt: { point: 'dev-candidate', skip: 1 } });
  const file = path.join(tree, 'src/demos/zoom-lens/parts.ts');
  const saved = readFileSync(file);
  try {
    const good = currentToken();
    const before = await snapshot(server.origin);
    appendFileSync(file, "\nexport const startupProbe379 = 'rejected candidate';\n");
    for (let i = 0; i < 150 && !/candidate rejected/.test(server.log()); i++) await new Promise((r) => setTimeout(r, 200));
    assert.match(server.log(), /candidate rejected \(injected\).*still serving last good generation/);
    assert.equal(currentToken(), good);
    assert.deepEqual(await snapshot(server.origin), before);
  } finally { writeFileSync(file, saved); await stop(server); }
  // Positive control: without the injected failure the same edit is handed over on one stable address.
  const live = await serve('dev');
  try {
    const first = currentToken();
    appendFileSync(file, "\nexport const handoverProbe379 = 'adopted';\n");
    let body = '';
    for (let i = 0; i < 150 && !body.includes('handoverProbe379'); i++) {
      await new Promise((r) => setTimeout(r, 200));
      body = await (await fetch(`${live.origin}/src/demos/zoom-lens/parts.ts`)).text();
    }
    assert.ok(body.includes('handoverProbe379'), live.log());
    assert.notEqual(currentToken(), first);
    assert.equal((await fetch(`${live.origin}/demo/zoom-lens/`)).status, 200);
  } finally { writeFileSync(file, saved); await stop(live); }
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
