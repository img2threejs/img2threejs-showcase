import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { test } from 'node:test';
import { Mesh, ShaderMaterial, Vector4 } from 'three';
import { preparePicking, readPieces, recover } from '../../src/eos-m6-lens-studio/archive';
import { Rig, neutralPose } from '../../src/eos-m6-lens-studio/rig';

const packed = readFileSync(new URL('../../src/eos-m6-lens-studio/assets/surfaces.bin', import.meta.url));
const bytes = Uint8Array.from(gunzipSync(packed)).buffer;

test('recovers selectable surface batches and releases shared resources exactly once', () => {
  const surfaces = recover(bytes).finish(() => new ShaderMaterial({ uniforms: { uFade: { value: 1 } } }));
  const byName = new Map(surfaces.map(({ mesh }) => [mesh.name, mesh]));
  assert.equal(byName.size, surfaces.length);
  for (const name of [
    'camera.housing',
    'camera.grip',
    'camera.finder',
    'camera.mode',
    'camera.screen',
    'camera.shutter',
    'camera.sensor',
    'camera.socket',
    'kit.zoom',
    'kit.ring',
    'macro.adapter',
    'macro.glass',
    'macro.ring',
    'macro.barrel',
  ]) {
    assert.ok(byName.has(name), name);
  }
  let buffers = 0,
    materials = 0,
    lights = 0;
  const lighting = {
    context: { value: new Vector4() },
    trace: new ShaderMaterial(),
    dispose() {
      this.trace.dispose();
      lights++;
    },
  };
  for (const { mesh, part, triangles, vertices } of surfaces) {
    const { geometry } = mesh;
    const index = geometry.index!;
    assert.equal(index.count, triangles * 3);
    assert.equal(geometry.getAttribute('position').count, vertices);
    assert.equal(geometry.getAttribute('normal').count, vertices);
    assert.equal(geometry.getAttribute('treatment').count, vertices);
    assert.equal(mesh.userData.part, part);
    assert.ok(Number.isFinite(geometry.boundingSphere?.radius));
    assert.ok(geometry.boundingSphere!.radius > 0);
    for (const i of index.array) if (i >= vertices) assert.fail('Index outside ' + mesh.name);
    geometry.addEventListener('dispose', () => buffers++);
    mesh.material.addEventListener('dispose', () => materials++);
  }
  preparePicking(surfaces);
  assert.ok(byName.get('camera.housing')!.geometry.boundsTree);
  const rig = new Rig(surfaces, lighting);
  for (const { mesh } of surfaces) {
    const mask = mesh.children[0] as Mesh;
    assert.equal(mask.geometry, mesh.geometry);
    assert.ok(mask.material instanceof ShaderMaterial);
    assert.equal(mask.material.uniforms, mesh.material.uniforms);
    assert.equal(mask.material.colorWrite, false);
    assert.ok(mask.renderOrder < mesh.renderOrder);
    mask.material.addEventListener('dispose', () => materials++);
  }
  rig.arrange('macro', neutralPose());
  const grip = rig.piece('grip');
  const originalGrip = rig.anchor('grip');
  rig.arrange('macro', { ...neutralPose(), split: 1 });
  assert.ok(grip.mesh.position.x < 0 && grip.mesh.position.z > 0);
  assert.ok(rig.anchor('grip').equals(originalGrip.clone().add(grip.mesh.position)));
  assert.equal(rig.piece('housing').mesh.position.length(), 0);
  rig.arrange('macro', neutralPose());
  assert.ok(rig.anchor('grip').equals(originalGrip));
  rig.trace(true, true);
  const finder = rig.piece('finder');
  const overlay = rig.traceFor(finder)!;
  assert.ok(overlay.visible && overlay.parent === finder.mesh);
  assert.notEqual(overlay, finder.mesh.children[0]);
  rig.trace(false, false);
  assert.ok(finder.mesh.children[0].visible && !overlay.visible, 'preserve the depth pass in the loupe');
  rig.dispose();
  assert.equal(rig.scene.children.length, 0);
  assert.equal(rig.active.length, 0);
  assert.equal(buffers, surfaces.length);
  assert.equal(materials, surfaces.length * 2);
  assert.equal(lights, 1);
  assert.ok(surfaces.every(({ mesh }) => !mesh.geometry.boundsTree));
});

test('rejects a truncated or mismatched asset before rebuilding a mesh', () => {
  assert.throws(() => recover(new ArrayBuffer(0)), /Invalid surface header/);
  assert.throws(() => recover(bytes.slice(0, -2)), /Incomplete studio geometry/);
  const invalid = bytes.slice(0, 16);
  new DataView(invalid).setUint32(0, 0xffffffff, true);
  assert.throws(() => recover(invalid), /Invalid surface header/);
});

test('the offline editor and runtime decode the same millimetre coordinates and topology', () => {
  const runtime = readPieces(bytes);
  const editor = readPieces(bytes, Float64Array);
  assert.equal(runtime.pieces.length, editor.pieces.length);
  for (const [i, a] of runtime.pieces.entries()) {
    const b = editor.pieces[i];
    assert.equal(a.key, b.key);
    assert.equal(a.finish, b.finish);
    assert.deepEqual(a.p, Float32Array.from(b.p));
    assert.deepEqual(a.n, Float32Array.from(b.n));
    assert.deepEqual(a.indices, b.indices);
    assert.deepEqual(a.light, b.light);
  }
});

test('a triangle may not reference a different surface in its joint', () => {
  const copy = bytes.slice(0);
  const view = new DataView(copy);
  const h = view.getUint32(0, true);
  const { list } = JSON.parse(new TextDecoder().decode(new Uint8Array(copy, 4, h)));
  const [, , count, , uv] = list[0];
  const firstIndex = 4 + h + (h & 1) + 2 * count * (6 + 2 * uv);
  view.setUint16(firstIndex, count, true);
  assert.throws(() => readPieces(copy), /Invalid surface index/);
});
