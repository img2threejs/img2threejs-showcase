import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'three/examples/jsm/libs/fflate.module.js';
import { createSourceArchive, sourceCatalog } from '../../scripts/source-archives.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url)).replace(/\/$/, '');
const ids = ['bmx-endurance', 'monster-tree'];

export async function extractSource(id, target) {
  const catalog = await sourceCatalog(root);
  const entry = catalog.find((item) => item.id === id);
  assert.ok(entry, id);
  const publicFiles = execFileSync('git', ['ls-files', '-z', 'public/'], { cwd: root, encoding: 'utf8' })
    .split('\0').filter(Boolean).map((file) => file.slice('public/'.length));
  const zip = await createSourceArchive(root, entry, publicFiles);
  for (const [name, bytes] of Object.entries(unzipSync(zip))) {
    const file = path.join(target, name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, bytes);
  }
  await symlink(path.join(root, 'node_modules'), path.join(target, 'node_modules'), 'dir');
}

function typecheck(target) {
  const { status, stdout, stderr, error } = spawnSync(process.execPath, [
    path.join(root, 'node_modules/typescript/bin/tsc'), '-p', target, '--pretty', 'false',
  ], { encoding: 'utf8' });
  if (error) throw error;
  return { status, diagnostics: stdout + stderr };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) for (const id of ids) {
  test(`extracted ${id} package exposes both mount surfaces and still accepts no options`, async (t) => {
    const target = await mkdtemp(path.join(tmpdir(), 'showcase-zip-'));
    t.after(() => rm(target, { recursive: true, force: true }));
    await extractSource(id, target);
    await writeFile(path.join(target, 'src/consumer.ts'), `
import { Viewer, mountShowcase } from './index';
export async function example(host: HTMLElement) {
  const standalone = await mountShowcase(host);
  const embedded = await mountShowcase(host, { surface: 'workbench' });
  const defaultViewer = new Viewer(host);
  return [standalone.viewer.surface, embedded.viewer.surface, defaultViewer.surface];
}
`);
    const correct = typecheck(target);
    assert.equal(correct.status, 0, correct.diagnostics);
    if (id !== 'bmx-endurance') return;
    const scene = path.join(target, 'src/scene.ts');
    const original = await readFile(scene, 'utf8');
    await writeFile(scene, original.replace('  surface?:', '  surface:'));
    const required = typecheck(target);
    assert.equal(required.status, 2, required.diagnostics);
    assert.match(required.diagnostics, /src\/index\.ts\(\d+,\d+\): error TS2741: Property 'surface' is missing/);
  });
}
