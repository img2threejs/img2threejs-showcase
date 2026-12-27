// What every effect shares: the group and its meshes, the seeded tables that decide
// each particle's character, and the scratch vectors and small helpers.
import * as THREE from 'three';
import { V, rng, PI } from './lib/math.js';
import { setLamps } from './mats.js';
import { createColossus } from './god/colossus.js';
import { makeStreaks, makePoints, makeShards } from './fx-material.js';

// How many of each particle there can be at once.
export const SPARK_MAX = 1500;
export const ARC_MAX = 2600;
export const DUST_MAX = 420;
export const BEAD_MAX = 220;
export const AIR_MAX = 700;
export const ICE_MAX = 330;
export const SHED_MAX = 2400;
export const JET_MAX = 1100;

export function createFxContext(rig, spirit, scene) {
  const group = new THREE.Group();
  rig.add(group);
  const sparks = makeStreaks(SPARK_MAX * 2);
  const arcs = makeStreaks(ARC_MAX);
  const dust = makeStreaks(DUST_MAX);
  const beads = makePoints(BEAD_MAX);
  const air = makePoints(AIR_MAX);
  const ice = makeShards(ICE_MAX);
  const shed = makeStreaks(SHED_MAX);
  // The gate's cold vapour: nine draws per puff, from its own stream.
  const R2 = rng(417);
  const jetS = Array.from({ length: JET_MAX }, () => Array.from({ length: 9 }, R2));
  group.add(
    sparks.mesh, arcs.mesh, dust.mesh, shed.mesh,
    beads.o, air.o, ice,
  );
  const giant = createColossus(rig);
  const relight = new THREE.DirectionalLight(0x4f9dff, 0);
  relight.position.set(-30, 25, -45);
  const under = new THREE.DirectionalLight(0x8fc4ff, 0);
  under.position.set(20, -35, 30);
  scene.add(relight, under);
  // Every effect's per-particle character: nine draws each, from one stream.
  const R = rng(911);
  const seeds = n => Array.from({ length: n }, () => Array.from({ length: 9 }, R));
  const sparkS = seeds(SPARK_MAX);
  const dustS = seeds(DUST_MAX);
  const airS = seeds(AIR_MAX);
  const iceS = seeds(ICE_MAX);
  const shedS = seeds(900);
  // Scratch space, reused every frame so nothing allocates.
  const lens = V(), a = V(), b = V(), c = V(), v = V();
  const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion();
  const ax = V(), sc = V(), inv = new THREE.Matrix4();
  const world = p => rig.localToWorld(
    p.clone(),
  );
  const wob = (t, k) => .5 + .28 * Math.sin(t * 61 + k)
    + .22 * Math.sin(t * 37.3 + k * 2.1);
  const ctx = {
    rig, spirit, scene, group, giant, relight, under,
    sparks, arcs, dust, beads, air, ice, shed,
    jetS, sparkS, dustS, airS, iceS, shedS,
    lens, a, b, c, v, m4, q4, ax, sc, inv,
    world, wob, alive: false,
  };
  // The lens in the group's own space, and whether the living serpent is on show.
  ctx.beginFrame = camera => {
    group.updateWorldMatrix(true, false);
    lens.copy(camera.position).applyMatrix4(
      inv.copy(group.matrixWorld).invert(),
    );
    const tan = Math.tan(camera.fov * PI / 360);
    beads.m.uniforms.uTan.value = tan;
    air.m.uniforms.uTan.value = tan;
    ctx.alive = spirit.group.visible && spirit.headPivot.visible;
  };
  // The two studio lights the god brings, and the lamps handed to every material.
  ctx.finishFrame = (f, lamps, camera) => {
    relight.intensity = f?.relight ?? 0;
    under.intensity = f?.under ?? 0;
    setLamps(
      lamps.filter(l => l.w > .001)
        .sort((x, y) => y.w * y.r - x.w * x.r),
      camera,
    );
  };
  return ctx;
}
