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

/** The fragment shader as Three.js compiles it, with every chunk in place. */
const compiled = source => source.replace(/^[ \t]*#include +<([\w./]+)>/gm, (_, chunk) => compiled(ShaderChunk[chunk]));

// At least one line for every edit in lighting-r169.js, so that losing a single edit fails here. Each line has
// to appear once more than in the engine's own shader, because the engine keeps some of them elsewhere.
const added = [
  // lights_physical_fragment
  'material.roughness = max( roughnessFactor, 0.0525 );',
  'material.clearcoatRoughness = max( material.clearcoatRoughness, 0.0525 );',
  'material.sheenRoughness = clamp( sheenRoughness, 0.07, 1.0 );',
  'material.diffuseColor = material.diffuseContribution;',
  'material.specularColor = material.specularColorBlended;',
  // lights_physical_pars_fragment
  '#define RE_Direct RE_Direct_R169',
  '#define RE_IndirectDiffuse RE_IndirectDiffuse_R169',
  '#define RE_IndirectSpecular RE_IndirectSpecular_R169',
  'const vec4 c0 = vec4( - 1, - 0.0275, - 0.572, 0.022 );',
  'const vec4 c1 = vec4( 1, 0.0425, 1.04, - 0.04 );',
  'float a004 = min( r.x * r.x, exp2( - 9.28 * dotNV ) ) * r.x + r.y;',
  'return vec2( - 1.04, 1.04 ) * a004 + r.zw;',
  'float a = roughness < 0.25 ? -339.2 * r2 + 161.4 * roughness - 25.9 : -8.48 * r2 + 14.3 * roughness - 9.95;',
  'float b = roughness < 0.25 ? 44.0 * r2 - 23.7 * roughness + 3.26 : 1.97 * r2 - 3.27 * roughness + 0.72;',
  'float DG = exp( a * dotNV + b ) + ( roughness < 0.25 ? 0.0 : 0.1 * ( roughness - 0.25 ) );',
  'return saturate( DG * RECIPROCAL_PI );',
  'vec3 irradiance = saturate( dot( geometryNormal, directLight.direction ) ) * directLight.color;',
  'vec3 clearcoatIrradiance = saturate( dot( geometryClearcoatNormal, directLight.direction ) ) * directLight.color;',
  'clearcoatSpecularDirect += clearcoatIrradiance * BRDF_GGX_Clearcoat( directLight.direction, geometryViewDir, geometryClearcoatNormal, material );',
  'sheenSpecularDirect += irradiance * BRDF_Sheen( directLight.direction, geometryViewDir, geometryNormal, material.sheenColor, material.sheenRoughness );',
  'reflectedLight.directSpecular += irradiance * BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, material );',
  'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );',
  'reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );',
  'vec2 clearcoatTerms = environmentTermsR169( geometryClearcoatNormal, geometryViewDir, material.clearcoatRoughness );',
  'clearcoatSpecularIndirect += clearcoatRadiance * ( material.clearcoatF0 * clearcoatTerms.x + material.clearcoatF90 * clearcoatTerms.y );',
  'sheenSpecularIndirect += irradiance * material.sheenColor * sheenEnvironmentR169( geometryNormal, geometryViewDir, material.sheenRoughness );',
  'vec2 terms = environmentTermsR169( geometryNormal, geometryViewDir, material.roughness );',
  'computeMultiscatteringIridescence( terms, material.specularColor, material.specularF90, material.iridescence, material.iridescenceFresnel, singleScattering, multiScattering );',
  'computeMultiscattering( terms, material.specularColor, material.specularF90, singleScattering, multiScattering );',
  'vec3 diffuse = material.diffuseColor * ( 1.0 - max3( singleScattering + multiScattering ) );',
  'reflectedLight.indirectSpecular += radiance * singleScattering + multiScattering * cosineWeightedIrradiance;',
  'reflectedLight.indirectDiffuse += diffuse * cosineWeightedIrradiance;',
  // lights_fragment_begin, lights_fragment_maps and lights_fragment_end
  'vec3 iridescenceFresnelMetallic = evalIridescence( 1.0, material.iridescenceIOR, dotNVi, material.iridescenceThickness, material.specularColor );',
  'vec3 iblIrradiance = vec3( 0.0 );',
  'vec3 radiance = vec3( 0.0 );',
  'iblIrradiance += getIBLIrradiance( geometryNormal );',
  'radiance += getIBLAnisotropyRadiance( geometryViewDir, geometryNormal, material.roughness, material.anisotropyB, material.anisotropy );',
  'radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );',
  'RE_IndirectSpecular( radiance, iblIrradiance, clearcoatRadiance,',
  // envmap_physical_pars_fragment and envmap_common_pars_fragment
  'mix( reflectVec, normal, roughness * roughness )',
  'textureLod( envMap, envMapRotation * worldNormal, roughnessToMip( 0.85 ) )',
  'r *= 0.93 - 0.15 * r * r;',
  // aomap_fragment
  'reflectedLight.indirectDiffuse *= ambientOcclusion;',
  'clearcoatSpecularIndirect *= ambientOcclusion;',
  'reflectedLight.indirectSpecular *= specularOcclusion;',
  // the finished surface
  'outgoingLight = outgoingLight * ( 1.0 - 0.157 * max3( material.sheenColor ) ) + sheenSpecularDirect + sheenSpecularIndirect;',
  // shadowmap_pars_fragment
  'texture( shadowMap, vec3( shadowCoord.xy + vec2( -1.0, -1.0 ) * texelSize, shadowCoord.z ) ) +',
  ') / 9.0;',
];
// Lines the edits take out without putting anything in their place.
const removed = [
  'clearcoatSpecularDirect += lightColor * fresnelClearcoat * LTC_Evaluate( Ncc, viewDir, position, mInvClearcoat, rectCoords );',
  'clearcoatRadiance += getIndirectLightRadiance( reflect( - geometryViewDir, geometryClearcoatNormal ), geometryClearcoatNormal, material.clearcoatRoughness );',
];
// lights_fragment_maps is replaced whole, and these lines have to survive that.
const kept = [
  'irradiance += lightMapIrradiance;',
  'clearcoatRadiance += getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness );',
];
const stockShaders = { standard: compiled(baseStandard), physical: compiled(basePhysical) };

function assertPatchedLighting() {
  const count = (source, line) => source.split(line).length - 1;
  for (const [name, stock] of Object.entries(stockShaders)) {
    const shader = compiled(ShaderLib[name].fragmentShader);
    for (const line of added) assert.equal(count(shader, line), count(stock, line) + 1, name + ' shader lost: ' + line);
    for (const line of kept) assert.deepEqual([count(stock, line), count(shader, line)], [1, 1], name + ' shader before and after keeping: ' + line);
    for (const line of removed) assert.deepEqual([count(stock, line), count(shader, line)], [1, 0], name + ' shader before and after removing: ' + line);
  }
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

  // Both sky lookups go through the blur curve.
  const levels = new Set();
  const collect = { addAssign: value => value.traverse(node => { if (node.type === 'PMREMNode') levels.add(node.levelNode); }) };
  model.indirectSpecular({ context: { reflectedLight: { indirectSpecular: collect, indirectDiffuse: collect } }, scene: { environment: new THREE.Texture() } });
  assert.equal(levels.size, 2, 'sky lookups');
  for (const level of levels) {
    const numbers = [];
    level.traverse(node => { if (node.isConstNode) numbers.push(node.value); });
    assert.ok(numbers.includes(-0.15) && numbers.includes(0.93), 'blur curve is ' + numbers);
  }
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
