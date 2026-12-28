import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import * as THREE from 'three';
import { BasicShadowMap, DirectionalLight, MeshStandardNodeMaterial, PCFShadowMap, PhysicalLightingModel, ShadowNode } from 'three/webgpu';
import { createBakedShaderPatch, createClothShaderPatch } from '../showcases/modern-bedroom/src/interior-shading.js';
import { bindBoxProjectedProbe } from '../showcases/warm-modern-house/src/interior-probes.js';

const shared = new URL('../src/lighting-r169.js', import.meta.url);
const roomLighting = room => new URL('../showcases/' + room + '/src/lighting-r169.js', import.meta.url);
const { ShaderChunk, ShaderLib } = THREE;
const baseChunks = { ...ShaderChunk };
const basePhysical = ShaderLib.physical.fragmentShader;
const baseStandard = ShaderLib.standard.fragmentShader;
const studioPrograms = () => ({ vertexShader: ShaderLib.physical.vertexShader, fragmentShader: ShaderLib.physical.fragmentShader, uniforms: {} });

async function withLighting(module, check) {
  try {
    await import(module.href);
    check();
  } finally {
    Object.assign(ShaderChunk, baseChunks);
    ShaderLib.physical.fragmentShader = basePhysical;
    ShaderLib.standard.fragmentShader = baseStandard;
  }
}

function assertPatchedLighting() {
  const fragments = {
    lights_physical_fragment: ['max( roughnessFactor, 0.0525 )', 'material.specularColor = material.specularColorBlended;'],
    lights_physical_pars_fragment: ['#define RE_Direct RE_Direct_R169', 'void RE_Direct_R169(', '#define RE_IndirectSpecular RE_IndirectSpecular_R169'],
    lights_fragment_begin: ['vec3 iblIrradiance = vec3( 0.0 );', 'vec3 radiance = vec3( 0.0 );'],
    lights_fragment_maps: ['iblIrradiance += getIBLIrradiance( geometryNormal );'],
    lights_fragment_end: ['RE_IndirectSpecular( radiance, iblIrradiance, clearcoatRadiance,'],
    envmap_physical_pars_fragment: ['mix( reflectVec, normal, roughness * roughness )', 'roughnessToMip( 0.85 )'],
    envmap_common_pars_fragment: ['r *= 0.93 - 0.15 * r * r;'],
    aomap_fragment: ['reflectedLight.indirectDiffuse *= ambientOcclusion;'],
    shadowmap_pars_fragment: [') / 9.0;'],
  };
  for (const [chunk, snippets] of Object.entries(fragments)) {
    assert.notEqual(ShaderChunk[chunk], baseChunks[chunk], chunk);
    for (const snippet of snippets) assert.ok(ShaderChunk[chunk].includes(snippet), chunk + ': missing ' + snippet);
  }
  for (const shader of [ShaderLib.standard, ShaderLib.physical]) assert.match(shader.fragmentShader, /1\.0 - 0\.157 \* max3\( material\.sheenColor \)/);
}

test('WebGL shaders use the authored physical lighting and soft shadows', async () => {
  await withLighting(shared, assertPatchedLighting);
});

test('robot node materials use the street lighting model and shadow hooks', async () => {
  const methods = ['start', 'direct', 'indirectRadiance', 'indirectDiffuse', 'indirectSpecular', 'ambientOcclusion'];
  const material = new MeshStandardNodeMaterial();
  const shadow = new ShadowNode(new DirectionalLight());
  const stock = material.setupLightingModel();
  const stockFilter = shadow.getShadowFilterFn(PCFShadowMap);
  assert.equal(typeof shadow.getShadowMaterial, 'function');
  assert.equal(typeof stockFilter, 'function');
  await import('../src/demos/man-robot-studio/street-lighting-r169.js');
  const model = material.setupLightingModel();
  assert.ok(model instanceof PhysicalLightingModel);
  for (const method of methods) {
    assert.equal(typeof stock[method], 'function', method + ' moved in Three.js');
    assert.equal(typeof model[method], 'function', method);
    assert.notEqual(model[method], stock[method], method + ' is not patched');
  }
  assert.equal(shadow.getShadowMaterial().fog, true);
  const filter = shadow.getShadowFilterFn(PCFShadowMap);
  assert.equal(typeof filter, 'function');
  assert.notEqual(filter, stockFilter);
  assert.equal(filter, shadow.getShadowFilterFn(BasicShadowMap));
});

test('living-room compiles against its own copy of the authored lighting', async () => {
  await withLighting(roomLighting('living-room'), assertPatchedLighting);
});

test('bedroom bake and cloth bindings patch the shader Three.js compiles', async () => {
  await withLighting(roomLighting('modern-bedroom'), () => {
    assertPatchedLighting();
    const material = new THREE.MeshStandardMaterial();
    const baked = createBakedShaderPatch({ probe: { min: [-2, 0, -3], max: [2, 3, 3], position: [1, 2, 0] } });
    baked.bind(material, baked.floorUniforms(), true);
    const shader = studioPrograms();
    material.onBeforeCompile(shader);
    assert.match(shader.fragmentShader, /radiance \+= getProbeRadiance\( geometryPosition/);
    assert.match(shader.fragmentShader, /lightMapIrradiance = mix\(/);
    assert.doesNotMatch(shader.fragmentShader, /iblIrradiance \+= getIBLIrradiance\( geometryNormal \);/);
    assert.match(shader.vertexShader, /centroid varying vec2 vLightMapUv;/);
    assert.deepEqual(shader.uniforms.uProbeCenter.value.toArray(), [1, 2, 0]);
    assert.match(material.customProgramCacheKey(), /-floor$/);

    const cloth = createClothShaderPatch();
    const veil = new THREE.MeshStandardMaterial();
    cloth.bind(veil, cloth.uniformsFor({ tint: [1, 1, 1], saturation: 1, gain: 1, translucency: 0.3, fold: { occlusion: 0.1, radius: 0.3, ridge: 0.2 } }, 'sheer'));
    const clothShader = studioPrograms();
    veil.onBeforeCompile(clothShader);
    assert.match(clothShader.fragmentShader, /clothBalance\( getIBLIrradiance\( - geometryNormal \) \)/);
    assert.equal(clothShader.uniforms.uClothParams.value.z, 0.3);
  });
});

test('warm-house probe binding compiles box-corrected reflections and updates the capture point', async () => {
  await withLighting(roomLighting('warm-modern-house'), () => {
    assertPatchedLighting();
    const material = new THREE.MeshStandardMaterial();
    material.onBeforeCompile = shader => { shader.uniforms.previous = { value: 1 }; };
    const box = { min: [-2, 0, -3], max: [2, 3, 3] };
    bindBoxProjectedProbe(material, { box, position: [0, 1, 0] });
    const shader = studioPrograms();
    material.onBeforeCompile(shader);
    assert.match(shader.fragmentShader, /reflectVec = interiorBoxProjectReflection\( vInteriorProbeWorld, interiorWorldReflect \);/);
    assert.doesNotMatch(shader.fragmentShader, /#include <envmap_physical_pars_fragment>/);
    assert.match(shader.vertexShader, /vInteriorProbeWorld = worldPosition.xyz;/);
    assert.equal(shader.uniforms.previous.value, 1);
    const key = material.customProgramCacheKey();
    bindBoxProjectedProbe(material, { box, position: [1, 2, 0] });
    assert.deepEqual(shader.uniforms.interiorProbePosition.value.toArray(), [1, 2, 0]);
    assert.equal(material.customProgramCacheKey(), key);
  });
});

for (const room of ['living-room', 'modern-bedroom', 'warm-modern-house']) {
  test(room + ' ships the shared lighting implementation', async () => {
    assert.equal(await readFile(roomLighting(room), 'utf8'), await readFile(shared, 'utf8'));
  });
}
