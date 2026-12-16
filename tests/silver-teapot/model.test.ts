import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import * as THREE from 'three';

const fixture = JSON.parse(readFileSync(new URL('fixtures/source-r169.json', import.meta.url), 'utf8')) as {
  threeRevision: string;
  meshes: number;
  triangles: number;
  materialCount: number;
  bboxMin: number[];
  bboxMax: number[];
  spoutGroups: THREE.BufferGeometry['groups'];
  engravingResidentBytes: number;
  sections: Record<string, {
    origin: [number, number, number]; direction: [number, number, number]; near: number; far: number;
    overlap?: number; hits: Record<string, number[]>;
  }>;
};

const control = process.env.TEAPOT_NEGATIVE_CONTROL;
const url = (text: string) => 'data:text/javascript;base64,' + Buffer.from(text).toString('base64');
function verifiedSource(file: string, digest: string) {
  assert(process.env.TEAPOT_STUDY_DIR, 'TEAPOT_STUDY_DIR is required for an original-source negative control');
  const bytes = readFileSync(path.join(process.env.TEAPOT_STUDY_DIR, file));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), digest, file);
  return bytes.toString().replace("from 'three'", `from '${import.meta.resolve('three')}'`);
}
// The RED run loads only the verified original, before the candidate module exists.
const create: (options?: { handleDepth?: number; reedCount?: number }) => THREE.Group = control
  ? (await import(url(verifiedSource('model.mjs', 'cf875b1fea39070e1c390decfd098fc83a4f0c02a795413d4343047aaa41d36a')
    .replace('./engraving.mjs', url(verifiedSource('engraving.mjs', 'b1c419150c53aeaf66ddc8f9827511baae7f22cb451007a57a528d3886a9951f')))))).createModel
  : (await import('../../src/demos/silver-teapot/createSilverTeapotModel.ts')).createSilverTeapotModel;

function part(root: THREE.Object3D, name: string) {
  const found = root.getObjectByName(name);
  assert(found, name);
  return found;
}
function mesh(root: THREE.Object3D, name: string) {
  const found = part(root, name) as THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhysicalMaterial | THREE.MeshPhysicalMaterial[]>;
  assert(found.isMesh, name);
  return found;
}
const parts = (root: THREE.Object3D) => ({
  shell: mesh(root, 'Turned shell with recessed underside'),
  spout: mesh(root, 'Spout taper, lip and returning bore'),
  grip: mesh(root, 'Scrolled grip • oval sections'),
  lid: mesh(root, 'Spun domed lid'),
  collar: mesh(root, 'Compound spun shoulder'),
  upper: mesh(part(root, 'Upper ferrule assembly'), control ? 'Flared metal shoe' : 'Upper flared metal shoe'),
  lower: mesh(part(root, 'Lower ferrule assembly'), control ? 'Flared metal shoe' : 'Lower flared metal shoe'),
});
const count = (geometry: THREE.BufferGeometry) => (geometry.index?.count ?? geometry.attributes.position.count) / 3;
const bounds = (model: THREE.Object3D) => new THREE.Box3().setFromObject(model, true);
function close(actual: number[], expected: number[], tolerance: number, label: string) {
  assert.equal(actual.length, expected.length, `${label} length: ${actual} vs ${expected}`);
  for (let i = 0; i < expected.length; i++) {
    assert(Math.abs(actual[i] - expected[i]) <= tolerance, `${label} sample ${i}: ${actual[i]} vs ${expected[i]}`);
  }
}

test('shape: source silhouette, parameters, and owned engraving textures', () => {
  const root = create();
  const { shell, spout, grip } = parts(root);
  if (control === 'swap-spout') part(root, 'Hollow tapered spout').scale.x = -1;
  if (control === 'flatten-grip') grip.scale.z = .5;
  root.updateMatrixWorld(true);
  assert.equal(THREE.REVISION, fixture.threeRevision);
  const materials = new Set<THREE.Material>();
  let meshes = 0, triangles = 0;
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    meshes++;
    triangles += count(node.geometry);
    for (const material of [node.material].flat()) materials.add(material);
  });
  assert.deepEqual([meshes, triangles, materials.size], [fixture.meshes, fixture.triangles, fixture.materialCount]);
  const box = bounds(root);
  close(box.min.toArray(), fixture.bboxMin, .001, 'minimum');
  close(box.max.toArray(), fixture.bboxMax, .001, 'maximum');
  assert(bounds(spout).max.x < -.70, 'spout on left');
  assert(bounds(grip).min.x > 1.1, 'grip on right');

  const deeper = parts(create({ handleDepth: control === 'ignored-depth' ? .15 : .18 }));
  const a = bounds(grip), b = bounds(deeper.grip);
  close([a.min.x, a.min.y, a.max.x, a.max.y], [b.min.x, b.min.y, b.max.x, b.max.y], .00001, 'unchanged grip plane');
  const depthRatio = (b.max.z - b.min.z) / (a.max.z - a.min.z);
  close([depthRatio], [1.2], .01, 'grip depth ratio');
  assert.deepEqual(bounds(deeper.shell), bounds(shell));

  const fewer = create({ reedCount: control === 'ignored-reeds' ? 108 : 96 });
  for (const [name, expectedReeds] of [['Foot', 96], ['Shoulder', 96], ['Lid', 77]] as const) {
    const label = `${name} • diagonal gadroon border`;
    const target = mesh(fewer, label);
    assert.equal(count(target.geometry), expectedReeds * 8 * 16 * 2, `${name} reed topology`);
    assert(count(target.geometry) < count(mesh(root, label).geometry));
  }
  const simpler = parts(fewer);
  assert.deepEqual(simpler.shell.geometry.attributes.position.array, shell.geometry.attributes.position.array);
  assert.deepEqual(simpler.spout.geometry.index?.array, spout.geometry.index?.array);
  assert.deepEqual(simpler.spout.geometry.attributes.position.array, spout.geometry.attributes.position.array);

  const first = shell.material as THREE.MeshPhysicalMaterial;
  const second = deeper.shell.material as THREE.MeshPhysicalMaterial;
  assert.equal(first.map?.colorSpace, THREE.SRGBColorSpace);
  assert.equal(first.roughnessMap?.colorSpace, THREE.NoColorSpace);
  assert.equal(first.bumpMap?.colorSpace, THREE.NoColorSpace);
  let bytes = 0;
  for (const key of ['map', 'roughnessMap', 'bumpMap'] as const) {
    const a = first[key] as THREE.DataTexture;
    const b = second[key] as THREE.DataTexture;
    assert(a.isDataTexture && b.isDataTexture);
    assert.notEqual(a, b, 'each viewer must own a disposable wrapper');
    assert.equal(a.image.data, b.image.data, 'immutable generated texels are shared');
    bytes += a.image.data.byteLength;
  }
  assert.equal(bytes, fixture.engravingResidentBytes);
});

test('joints: both ferrules have independently selectable part names', () => {
  const root = create();
  const names = new Set<string>();
  root.traverse(node => {
    if (!(node instanceof THREE.Mesh)) return;
    assert(!names.has(node.name), `duplicate part name prevents separate selection: ${node.name}`);
    names.add(node.name);
  });
});

test('joints: actual triangles intersect at five contacts; lid and returning bore fit', () => {
  const root = create();
  const m = parts(root);
  const shifts: Record<string, string> = { 'raise-lid': 'Hinged lid', 'move-upper': 'Upper ferrule assembly', 'move-lower': 'Lower ferrule assembly', 'move-spout': 'Hollow tapered spout' };
  const translated = shifts[control ?? ''];
  if (translated) part(root, translated).position.y += .05;
  const end = 2.117; // The tip axial datum is independently checked by the two passing bore rays.
  if (control === 'cap-spout') {
    const cap = new THREE.Mesh(new THREE.CircleGeometry(.089, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    cap.position.y = end;
    m.spout.add(cap);
  }
  root.updateMatrixWorld(true);
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    for (const material of [node.material].flat()) material.side = THREE.DoubleSide;
  });
  assert.deepEqual(m.spout.geometry.groups, fixture.spoutGroups);
  for (const [name, section] of Object.entries(fixture.sections)) {
    const ray = new THREE.Raycaster(new THREE.Vector3(...section.origin), new THREE.Vector3(...section.direction).normalize(), section.near, section.far);
    const measured: number[][] = [];
    for (const [key, expected] of Object.entries(section.hits)) {
      const hits = [...new Set(ray.intersectObject(m[key as keyof typeof m], false).map(h => Number(h.distance.toFixed(6))))];
      close(hits, expected, .005, `${name}: ${key} triangle intersections`);
      measured.push(hits);
    }
    if (section.overlap !== undefined) {
      const [a, b] = measured;
      assert(a.some((_, i) => i % 2 === 0 && b.some((_, j) => j % 2 === 0
        && Math.min(a[i+1], b[j+1]) - Math.max(a[i], b[j]) >= section.overlap! - .005)), `${name} has a gap`);
    }
  }
  const lip = (x: number, y: number, z: number) => m.spout.localToWorld(new THREE.Vector3(x,y,z));
  const direction = (x: number, y: number, z: number) => new THREE.Vector3(x,y,z).transformDirection(m.spout.matrixWorld);
  const axial = new THREE.Raycaster(lip(0, end+.03, 0), direction(0,-1,0), 0, .23);
  assert.equal(axial.intersectObject(m.spout, true).length, 0, 'lip admits a center-axis ray 0.2 units into the bore');
  for (const azimuth of [0, Math.PI/2, Math.PI, Math.PI*1.5]) {
    const radial = new THREE.Raycaster(lip(0,end-.12,0), direction(Math.cos(azimuth),0,Math.sin(azimuth)), .05, .13);
    const hit = radial.intersectObject(m.spout, false)[0];
    assert(hit && hit.distance > .08 && hit.distance < .087 && hit.face?.materialIndex === 1, 'radial ray hits the returning bore material first');
  }
});
