import * as THREE from 'three';
import { loadModel } from './assets.js';
import assets from './shafts.json';
import { SHED_JOINTS, bindVane, makeFeatherFlight, poseFeather } from './shed-rig.js';

const urls = {
  primary: new URL('../assets/primary.glb.gz', import.meta.url),
  tail: new URL('../assets/tail.glb.gz', import.meta.url),
  covert: new URL('../assets/covert.glb.gz', import.meta.url),
  down: new URL('../assets/down.glb.gz', import.meta.url),
};

export async function loadShedMeshes() {
  return Object.fromEntries(await Promise.all(Object.entries(urls).map(async ([kind, url]) => {
    const { scene } = await loadModel(url);
    const { geometry, material } = scene.getObjectByProperty('isMesh', true);
    const shaft = assets[kind].map(point => new THREE.Vector3(...point));
    material.roughness = .93;
    material.metalness = .05;
    material.normalScale.multiplyScalar(.78);
    for (const texture of [material.map, material.normalMap, material.roughnessMap]) texture.anisotropy = 8;
    bindVane(geometry, shaft);
    return [kind, { geometry, material, shaft }];
  })));
}

const SKIN = /* glsl */`
  uniform sampler2D uShaftPalette;
  attribute vec2 aJoints, aVane, aFlight;
  varying vec2 vVane;
  flat varying vec2 vFlight;
  mat4 shaftJoint(float joint) {
    ivec2 p = ivec2(int(joint) * 4, gl_InstanceID);
    return mat4(texelFetch(uShaftPalette, p, 0), texelFetch(uShaftPalette, p + ivec2(1, 0), 0),
      texelFetch(uShaftPalette, p + ivec2(2, 0), 0), texelFetch(uShaftPalette, p + ivec2(3, 0), 0));
  }
`;

function installSkinAndVane(material, palette, burning) {
  material.customProgramCacheKey = () => 'tripo-flight-shaft';
  material.onBeforeCompile = shader => {
    shader.uniforms.uShaftPalette = { value: palette };
    shader.uniforms.uBurnShed = burning;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${SKIN}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        float along = aJoints.x + aVane.x;
        mat4 a = shaftJoint(aJoints.x), b = shaftJoint(aJoints.y);
        mat4 skin = a * (1.0 - aVane.x) + b * aVane.x;
        float wind = smoothstep(0.0, .55, aFlight.x) * (.89 * sin(aFlight.x * 7.2 + aFlight.y * 29.0 - .67 * along));
        objectNormal.x -= 2.0 * wind * aVane.y * objectNormal.z;
        objectNormal = mat3(skin) * objectNormal;
        vVane = vec2(along / ${SHED_JOINTS - 1}.0, aVane.y);
        vFlight = aFlight;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed = (skin * vec4(position + vec3(0.0, 0.0, wind * aVane.y * aVane.y), 1.0)).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vVane;
        flat varying vec2 vFlight;
        uniform bool uBurnShed;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        float shaft = 1.0 - smoothstep(.007, .024, abs(vVane.y));
        float charred = smoothstep(.05, 1.45, vFlight.x);
        float front = mix(1.02, .56, charred) - vVane.x;
        float coal = charred * (1.0 - smoothstep(-.04, .28, front));
        if (uBurnShed) diffuseColor.rgb *= 1.0 - .72 * coal;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        // Thin vane transmits moonlight through the split barbs. The thicker quill stays opaque.
        vec3 moon = normalize(mat3(viewMatrix) * vec3(.14, 1.9, -.92));
        float backlit = pow(max(0.0, -dot(normal, moon)), .78);
        float fiber = clamp(abs(vVane.y) * 2.0, 0.0, .45);
        totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, .73, .45) * (1.0 - shaft) * backlit * (.43 + fiber);
        if (uBurnShed) {
          float heat = exp(-abs(front) * 24.0) * charred * (.77 + .23 * sin(vFlight.x * 22.0 + vFlight.y * 42.0));
          totalEmissiveRadiance += diffuseColor.rgb * .36 + vec3(.84, .115, .015) * heat;
        }`);
  };
}

function makeBatch(model, capacity, burning) {
  const geometry = model.geometry;
  const flight = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('aFlight', flight);
  const palette = new THREE.DataTexture(new Float32Array(capacity * SHED_JOINTS * 16), SHED_JOINTS * 4, capacity, THREE.RGBAFormat, THREE.FloatType);
  installSkinAndVane(model.material, palette, burning);
  const mesh = new THREE.InstancedMesh(geometry, model.material, capacity);
  mesh.name = `Shed ${model.kind} meshes`;
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  return {
    mesh, capacity, flight, palette,
    bindInverse: model.shaft.map(({ x, y, z }) => new THREE.Matrix4().makeTranslation(-x, -y, -z)),
  };
}

export function createShedFeathers(parent, models, events, timeline, burning) {
  const gear = new THREE.Group();
  gear.name = 'Phoenix shed feathers';
  parent.add(gear);
  const byKind = {};
  for (const [kind, model] of Object.entries(models)) {
    const count = events.filter(event => event.variant === kind).length;
    const batch = makeBatch({ ...model, kind }, count * timeline.generations, burning);
    byKind[kind] = batch;
    gear.add(batch.mesh);
  }
  const batches = Object.values(byKind);
  const flights = events.map(event => Array.from({ length: timeline.generations }, () =>
    makeFeatherFlight(event, models[event.variant].shaft)));

  const overlay = new THREE.BufferGeometry();
  const lines = new THREE.BufferAttribute(new Float32Array(events.length * timeline.generations * (SHED_JOINTS - 1) * 6), 3);
  overlay.setAttribute('position', lines.setUsage(THREE.DynamicDrawUsage));
  const guide = new THREE.LineSegments(overlay, new THREE.LineBasicMaterial({
    color: 0xffd790, toneMapped: false, depthTest: false, depthWrite: false, transparent: true, opacity: .92,
  }));
  guide.name = 'Falling feather shaft rigs';
  guide.matrixAutoUpdate = guide.frustumCulled = false;
  guide.renderOrder = 4;
  const skin = new THREE.Matrix4();
  const a = new THREE.Vector3(), b = new THREE.Vector3();

  return {
    gear, batches, guide,
    update(showMesh, time, showGuide, onFeather) {
      gear.visible = showMesh;
      guide.visible = showGuide;
      if (!showMesh && !showGuide) return;
      if (showGuide) {
        gear.updateWorldMatrix(true, false);
        guide.matrix.copy(gear.matrixWorld);
        guide.matrixWorldNeedsUpdate = true;
      }
      let segment = 0;
      if (showMesh) for (const { mesh } of batches) mesh.count = 0;
      timeline.visit(time, (slot, generation, age) => {
        const flight = flights[slot][generation];
        const { joints, matrix } = flight;
        poseFeather(flight, age);
        if (showMesh) {
          const batch = byKind[flight.event.variant];
          const instance = batch.mesh.count++;
          batch.mesh.setMatrixAt(instance, matrix);
          batch.flight.setXY(instance, age, flight.event.seed);
          for (let j = 0; j < joints.length; j++) {
            skin.multiplyMatrices(joints[j].matrixWorld, batch.bindInverse[j]);
            skin.toArray(batch.palette.image.data, (instance * SHED_JOINTS + j) * 16);
          }
        }
        if (guide.visible) {
          a.setFromMatrixPosition(joints[0].matrixWorld).applyMatrix4(matrix);
          for (let j = 1; j < joints.length; j++) {
            b.setFromMatrixPosition(joints[j].matrixWorld).applyMatrix4(matrix);
            lines.setXYZ(segment++, a.x, a.y, a.z);
            lines.setXYZ(segment++, b.x, b.y, b.z);
            a.copy(b);
          }
        }
        onFeather?.(flight, age);
      });
      if (showMesh) for (const { mesh, flight, palette } of batches) if (mesh.count > 0) {
        mesh.instanceMatrix.needsUpdate = flight.needsUpdate = palette.needsUpdate = true;
      }
      if (guide.visible) {
        overlay.setDrawRange(0, segment);
        lines.needsUpdate = true;
      }
    },
  };
}
