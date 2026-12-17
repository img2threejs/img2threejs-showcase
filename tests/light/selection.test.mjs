import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';
import { describe, diskIO, mapIO, parseCatalog, projectHost, projectRegistry, resolveGraph, sparsePaths, LightError } from '../../scripts/light/selection.mjs';
import { sparsePatterns } from '../../scripts/light/git-store.mjs';
import { repo } from './fixture.mjs';
import { sourceDownloadShim } from '../../scripts/light/projection.mjs';

const io = diskIO(repo);
const read = (name) => readFileSync(`${repo}/${name}`, 'utf8');
const framework = JSON.parse(read('scripts/light/framework.json'));
const eligibility = JSON.parse(read('scripts/light/eligibility.json'));

test('every catalog id and every non-catalog family has exactly one typed descriptor', () => {
  const ids = parseCatalog(ts, read('src/demos/registry.ts')).entries.map((entry) => entry.id);
  for (const id of ids) assert.ok(eligibility.entries[id], `no descriptor for ${id}`);
  for (const id of ['coffee-house', 'eos-m6-lens-studio', 'iphone-duo', 'greenvale', 'skybound-adventure', 'living-room', 'modern-bedroom', 'warm-modern-house', 'phoenix']) {
    assert.ok(eligibility.entries[id], id);
    assert.equal(eligibility.entries[id].status, 'ineligible');
  }
  const eligible = Object.entries(eligibility.entries).filter(([, d]) => d.status === 'eligible').map(([id]) => id);
  assert.deepEqual(eligible, ['zoom-lens'], 'only fixture-proven adapters may be eligible');
  for (const d of Object.values(eligibility.entries)) if (d.status === 'ineligible') assert.ok(d.reasonCode && d.diagnostic);
});

test('zoom-lens resolves to a finite ordinary descriptor; families stay distinct', () => {
  const d = describe(ts, io, 'zoom-lens', framework);
  assert.equal(d.status, 'eligible');
  assert.equal(d.kind, 'three:ordinary');
  assert.deepEqual(d.editableInputs, ['src/demos/zoom-lens/NOTICE.txt', 'src/demos/zoom-lens/controls.ts', 'src/demos/zoom-lens/createZoomLensModel.ts', 'src/demos/zoom-lens/parts.ts']);
  assert.deepEqual(d.runtimeAssets, ['public/references/zoom-lens.webp']);
  assert.equal(describe(ts, io, 'man-robot-studio').kind, 'three:robot');
  assert.equal(describe(ts, io, 'coffee-house').kind, 'pixi');
  assert.equal(describe(ts, io, 'phoenix').kind, 'workspace');
  assert.equal(describe(ts, io, 'no-such-demo').reasonCode, 'unknown-id');
  const paths = sparsePaths(d, framework);
  assert.ok(paths.every((p) => !p.includes('*')));
  assert.ok(!paths.some((p) => p.startsWith('src/demos/') && !p.startsWith('src/demos/zoom-lens/') && p !== 'src/demos/registry.ts'));
});

test('projected host graph equals the declared framework host list', () => {
  const host = projectHost(ts, read('src/pages/demo.ts'));
  assert.ok(!host.includes("import('./robotStudio')"));
  assert.equal(host.split('data-light-empty-reference').length, 2);
  const files = new Map([...framework.host['three:ordinary']].map((name) => [name, readFileSync(`${repo}/${name}`)]));
  files.set('src/pages/demo.ts', Buffer.from(host));
  files.set('src/source-download.ts', Buffer.from(sourceDownloadShim));
  files.set('src/demos/registry.ts', Buffer.from(projectRegistry(ts, read('src/demos/registry.ts'), 'zoom-lens', { referenceMissing: false })));
  for (const name of ['src/light/entry.ts', 'src/light/contracts.ts', 'src/light/local-source-download.ts']) files.set(name, readFileSync(`${repo}/${name}`));
  for (const name of ['NOTICE.txt', 'controls.ts', 'createZoomLensModel.ts', 'parts.ts']) files.set(`src/demos/zoom-lens/${name}`, readFileSync(`${repo}/src/demos/zoom-lens/${name}`));
  const graph = resolveGraph(ts, mapIO(files), ['src/light/entry.ts']);
  assert.deepEqual(graph.violations, []);
  const hostReached = [...graph.files].filter((name) => !name.startsWith('src/light/') && !name.startsWith('src/demos/zoom-lens/')).sort();
  const declared = framework.host['three:ordinary'].filter((name) => name !== 'src/vite-env.d.ts').sort();
  assert.deepEqual(hostReached, declared);
  for (const spec of graph.bare) assert.ok(framework.packageImports.includes(spec), `undeclared package import ${spec}`);
});

test('host projection fails closed when the anchor is ambiguous or missing', () => {
  const host = read('src/pages/demo.ts');
  const block = host.slice(host.indexOf("  if (demo.id === 'man-robot-studio') {"), host.indexOf('  const refKind'));
  assert.throws(() => projectHost(ts, host.replace(block, block + block)), (e) => e instanceof LightError && e.code === 'host-anchor');
  assert.throws(() => projectHost(ts, host.replace(block, '')), (e) => e.code === 'host-anchor');
});

test('single-entry registry keeps the prefix and supports the empty-reference state', () => {
  const text = read('src/demos/registry.ts');
  const one = projectRegistry(ts, text, 'zoom-lens', { referenceMissing: true });
  const parsed = parseCatalog(ts, one);
  assert.deepEqual(parsed.entries.map((e) => e.id), ['zoom-lens']);
  assert.match(parsed.entries[0].text, /referenceImage: ''/);
  const kept = projectRegistry(ts, text, 'zoom-lens', { referenceMissing: false });
  assert.ok(kept.startsWith(text.slice(0, text.indexOf('const authored'))), 'prefix must be unchanged when the entry still reads BASE/REPO');
  assert.match(one, /void BASE;/, 'an unused BASE is referenced so the strict compiler accepts the projection');
  const crlf = projectRegistry(ts, text.replaceAll('\n', '\r\n'), 'zoom-lens', { referenceMissing: false });
  assert.ok(!/[^\r]\n/.test(crlf), 'CRLF registry must stay CRLF');
});

test('graph walk refuses non-finite edges', () => {
  const files = (code) => mapIO(new Map([['a.ts', Buffer.from(code)], ['b.ts', Buffer.from('')]]));
  assert.match(resolveGraph(ts, files("import.meta.glob('./*.ts');"), ['a.ts']).violations.join(), /glob/);
  assert.match(resolveGraph(ts, files('const n = "b"; import(n);'), ['a.ts']).violations.join(), /computed/);
  assert.match(resolveGraph(ts, files("import x from './b?worker';"), ['a.ts']).violations.join(), /unsupported query/);
  assert.match(resolveGraph(ts, files("import '../outside';"), ['a.ts']).violations.join(), /leaves/);
  assert.match(resolveGraph(ts, files("const u = new URL(name, import.meta.url);"), ['a.ts']).violations.join(), /non-literal/);
  assert.deepEqual(resolveGraph(ts, files("import './b';"), ['a.ts']).violations, []);
});

test('sparse patterns are literal and anchored', () => {
  assert.equal(sparsePatterns(['a/b.ts']), '/a/b.ts\n');
  for (const bad of ['a/*.ts', 'a/[x].ts', '!a', '#a', 'a b']) assert.throws(() => sparsePatterns([bad]));
});

test('pinned pre-install selection equals the AST-derived descriptor for every eligible id', () => {
  for (const [id, pinned] of Object.entries(eligibility.entries).filter(([, d]) => d.status === 'eligible')) {
    assert.ok(pinned.preinstall, `${id} has no pinned pre-install selection`);
    const d = describe(ts, io, id, framework);
    assert.deepEqual(pinned.preinstall.runtimeFiles, d.runtimeFiles.filter((name) => !framework.host['three:ordinary'].includes(name)), id);
    assert.deepEqual(pinned.preinstall.runtimeAssets, d.runtimeAssets, id);
    for (const name of [...pinned.preinstall.runtimeFiles, ...pinned.preinstall.runtimeAssets]) {
      assert.equal(pinned.preinstall.sha256[name], createHash('sha256').update(readFileSync(`${repo}/${name}`)).digest('hex'), name);
    }
  }
});
