import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { unzipSync } from 'three/examples/jsm/libs/fflate.module.js';
import { sourceStageDirectory } from '../scripts/source-archives.mjs';

const notice = (await readFile(new URL('fixtures/three-r169.LICENSE', import.meta.url), 'utf8')).trim();
const adapted = /(?:^|\/)(?:lighting|street-lighting|extrude|unmerged-extrude)-r169\.[jt]s$/;
const rooms = ['living-room', 'modern-bedroom', 'warm-modern-house'];
const assertNotice = (source, name) => assert.ok(source.includes(notice), name + ': missing full Three.js r169 MIT notice');

test('built showcase and room JavaScript retains the r169 MIT notice', async () => {
  const targets = [
    ['dist/assets', ['lighting-r169: expected', 'ambientIrradiance', 'THREE.ExtrudeGeometry: vec does not exist']],
    ...rooms.map(room => ['dist/' + room + '/assets', ['lighting-r169: expected']]),
  ];
  for (const [directory, markers] of targets) {
    const pending = new Set(markers);
    for (const entry of await readdir(directory)) {
      if (!entry.endsWith('.js')) continue;
      const filename = path.join(directory, entry);
      const script = await readFile(filename, 'utf8');
      for (const marker of markers) if (script.includes(marker)) {
        assertNotice(script, filename);
        pending.delete(marker);
      }
      // The lighter bevel shim uses current Three.js directly and has no named shader/error marker.
      if (/\.prototype\.extractPoints.{1,400}\.triangulateShape.{1,400}finally/s.test(script)) assertNotice(script, filename);
    }
    assert.deepEqual([...pending], [], directory + ': did not find the adapted code in a built chunk');
  }
});

test('every generated source ZIP carries the notice beside its adapted code', async () => {
  const { archives } = JSON.parse(await readFile(path.join(sourceStageDirectory, 'index.json'), 'utf8'));
  assert.ok(archives['man-robot-studio'] && archives['sony-wf1000xm3'], 'source catalog is incomplete');
  for (const { filename } of Object.values(archives)) {
    const files = unzipSync(await readFile(path.join(sourceStageDirectory, filename)), { filter: entry => adapted.test(entry.name) });
    assert.ok(Object.keys(files).length, filename + ': missing the shared lighting');
    for (const [name, bytes] of Object.entries(files)) assertNotice(new TextDecoder().decode(bytes), filename + ':' + name);
  }
  // Read only the source member: the standalone living-room archive includes a large Blender master.
  for (const room of ['living-room', 'modern-bedroom']) {
    const filename = 'showcases/' + room + '/.release/' + room + '-source.zip';
    const member = room + '/src/lighting-r169.js';
    assertNotice(execFileSync('unzip', ['-p', filename, member], { encoding: 'utf8' }), filename + ':' + member);
  }
});
