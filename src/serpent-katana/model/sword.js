// Build the sword and its scabbard. The sword stays; the scabbard slides off along the arc.
import * as THREE from 'three';
import { R } from './lib/math.js';
import { mesh } from './lib/geo.js';
import { bladeGeo, bladeMat, buildHabaki } from './blade.js';
import { buildTsuba, buildSeppa, buildFuchi, buildKashira } from './fittings.js';
import { buildHandle } from './handle.js';
import { buildSaya } from './saya.js';
import { swordMaterials } from './sword-materials.js';

export function createSword() {
  const M = swordMaterials();
  const rig = new THREE.Group();
  const sword = new THREE.Group();
  mesh(bladeGeo(), bladeMat(), sword);
  buildHabaki(sword, M);
  buildSeppa(sword, M);
  buildTsuba(sword, M);
  buildHandle(sword, M);
  buildFuchi(sword, M);
  buildKashira(sword, M);
  // Saya slider: turn about the arc's centre so it travels along the curve.
  const saya = new THREE.Group();
  const turn = new THREE.Group();
  const body = buildSaya(M);
  const back = new THREE.Group();
  back.position.set(0, -R, 0);
  back.add(body);
  turn.position.set(0, R, 0);
  turn.add(back);
  saya.add(turn);
  rig.add(sword, saya);
  rig.traverse(o => {
    if (o.isMesh) { o.castShadow = o.receiveShadow = true; }
  });
  return {
    rig, sword, saya, sayaBody: body,
    // ds: slide towards the tip (cm); dn: drop; dz: towards the viewer.
    setSaya(ds, dn = 0, dz = 0) {
      turn.rotation.z = ds / R;
      saya.position.set(-dn * Math.sin(ds / R), dn, dz);
    },
  };
}
