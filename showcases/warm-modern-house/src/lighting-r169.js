/*!
The MIT License

Copyright © 2010-2024 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
*/
/**
 * Keeps the accepted look of the demos on a newer Three.js.
 *
 * Every demo here was lit, tuned and approved on Three.js r169. Between r169 and r188 the engine changed
 * how physical materials share light between their diffuse and specular layers (r181), how soft shadows
 * are filtered (r182), where the default room environment sits (r183), and how ambient light, ambient
 * occlusion and environment light reach a surface (r188). Each change is an improvement in general and a
 * visible difference on a subject whose lights were balanced against the old maths.
 *
 * So the engine is current and the lighting maths is the one the demos were authored with: this module
 * puts the r169 formulas back into the engine's own shader chunks. Import it for its side effect before
 * the first material compiles. A demo that wants the current maths simply must not share a page with it.
 *
 * Every edit has to find its exact anchor. When a later Three.js moves one, `edit` throws at load and
 * names the chunk, instead of letting the look drift without anybody noticing.
 */
import * as THREE from 'three';

const chunks = THREE.ShaderChunk;

/** Applies `[find, put]` pairs to a shader source; each `find` has to match exactly once. */
function apply(source, label, edits) {
  return edits.reduce((text, [find, put]) => {
    const parts = text.split(find);
    if (parts.length !== 2) {
      throw new Error(`lighting-r169: expected one match in ${label} of Three.js r${THREE.REVISION}, found ${parts.length - 1}: ${String(find).slice(0, 80)}`);
    }
    return parts.join(put);
  }, source);
}

function edit(chunk, ...edits) {
  chunks[chunk] = apply(chunks[chunk], chunk, edits);
}

// The material struct keeps its r169 meaning: metals have no diffuse colour and carry it as specular colour.
edit('lights_physical_fragment',
  ['material.roughness = max( roughnessFactor, 0.045 );', 'material.roughness = max( roughnessFactor, 0.0525 );'],
  ['material.clearcoatRoughness = max( material.clearcoatRoughness, 0.045 );', 'material.clearcoatRoughness = max( material.clearcoatRoughness, 0.0525 );'],
  ['clamp( sheenRoughness, 0.0001, 1.0 )', 'clamp( sheenRoughness, 0.07, 1.0 )'],
);
chunks.lights_physical_fragment += /* glsl */`
material.diffuseColor = material.diffuseContribution;
material.specularColor = material.specularColorBlended;
`;

// Reflected light is added on top of the diffuse layer, and nothing is compensated for multiple bounces.
// Area lights do not reflect in a clear coat.
edit('lights_physical_pars_fragment',
  [/#define RE_Direct\t+RE_Direct_Physical/, '#define RE_Direct RE_Direct_R169'],
  [/#define RE_IndirectDiffuse\t+RE_IndirectDiffuse_Physical/, '#define RE_IndirectDiffuse RE_IndirectDiffuse_R169'],
  [/#define RE_IndirectSpecular\t+RE_IndirectSpecular_Physical/, '#define RE_IndirectSpecular RE_IndirectSpecular_R169'],
  ['clearcoatSpecularDirect += lightColor * fresnelClearcoat * LTC_Evaluate( Ncc, viewDir, position, mInvClearcoat, rectCoords );', ''],
);
chunks.lights_physical_pars_fragment += /* glsl */`
vec2 environmentTermsR169( const in vec3 normal, const in vec3 viewDir, const in float roughness ) {
  float dotNV = saturate( dot( normal, viewDir ) );
  const vec4 c0 = vec4( - 1, - 0.0275, - 0.572, 0.022 );
  const vec4 c1 = vec4( 1, 0.0425, 1.04, - 0.04 );
  vec4 r = roughness * c0 + c1;
  float a004 = min( r.x * r.x, exp2( - 9.28 * dotNV ) ) * r.x + r.y;
  return vec2( - 1.04, 1.04 ) * a004 + r.zw;
}

#ifdef USE_SHEEN
  float sheenEnvironmentR169( const in vec3 normal, const in vec3 viewDir, const in float roughness ) {
    float dotNV = saturate( dot( normal, viewDir ) );
    float r2 = roughness * roughness;
    float a = roughness < 0.25 ? -339.2 * r2 + 161.4 * roughness - 25.9 : -8.48 * r2 + 14.3 * roughness - 9.95;
    float b = roughness < 0.25 ? 44.0 * r2 - 23.7 * roughness + 3.26 : 1.97 * r2 - 3.27 * roughness + 0.72;
    float DG = exp( a * dotNV + b ) + ( roughness < 0.25 ? 0.0 : 0.1 * ( roughness - 0.25 ) );
    return saturate( DG * RECIPROCAL_PI );
  }
#endif

void RE_Direct_R169( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
  vec3 irradiance = saturate( dot( geometryNormal, directLight.direction ) ) * directLight.color;
  #ifdef USE_CLEARCOAT
    vec3 clearcoatIrradiance = saturate( dot( geometryClearcoatNormal, directLight.direction ) ) * directLight.color;
    clearcoatSpecularDirect += clearcoatIrradiance * BRDF_GGX_Clearcoat( directLight.direction, geometryViewDir, geometryClearcoatNormal, material );
  #endif
  #ifdef USE_SHEEN
    sheenSpecularDirect += irradiance * BRDF_Sheen( directLight.direction, geometryViewDir, geometryNormal, material.sheenColor, material.sheenRoughness );
  #endif
  reflectedLight.directSpecular += irradiance * BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, material );
  reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}

void RE_IndirectDiffuse_R169( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
  reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}

void RE_IndirectSpecular_R169( const in vec3 radiance, const in vec3 irradiance, const in vec3 clearcoatRadiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
  #ifdef USE_CLEARCOAT
    vec2 clearcoatTerms = environmentTermsR169( geometryClearcoatNormal, geometryViewDir, material.clearcoatRoughness );
    clearcoatSpecularIndirect += clearcoatRadiance * ( material.clearcoatF0 * clearcoatTerms.x + material.clearcoatF90 * clearcoatTerms.y );
  #endif
  #ifdef USE_SHEEN
    sheenSpecularIndirect += irradiance * material.sheenColor * sheenEnvironmentR169( geometryNormal, geometryViewDir, material.sheenRoughness );
  #endif
  vec3 singleScattering = vec3( 0.0 );
  vec3 multiScattering = vec3( 0.0 );
  vec2 terms = environmentTermsR169( geometryNormal, geometryViewDir, material.roughness );
  #ifdef USE_IRIDESCENCE
    computeMultiscatteringIridescence( terms, material.specularColor, material.specularF90, material.iridescence, material.iridescenceFresnel, singleScattering, multiScattering );
  #else
    computeMultiscattering( terms, material.specularColor, material.specularF90, singleScattering, multiScattering );
  #endif
  vec3 cosineWeightedIrradiance = irradiance * RECIPROCAL_PI;
  vec3 diffuse = material.diffuseColor * ( 1.0 - max3( singleScattering + multiScattering ) );
  reflectedLight.indirectSpecular += radiance * singleScattering + multiScattering * cosineWeightedIrradiance;
  reflectedLight.indirectDiffuse += diffuse * cosineWeightedIrradiance;
}
`;

// Ambient and hemisphere lights fill the diffuse layer only; environment light is kept apart from them.
edit('lights_fragment_begin',
  ['material.iridescenceThickness, material.diffuseColor )', 'material.iridescenceThickness, material.specularColor )'],
  ['	vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );', '	vec3 iblIrradiance = vec3( 0.0 );\n	vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );'],
  ['vec3 radiance = getIndirectLightRadiance( reflect( - geometryViewDir, radianceNormal ), radianceNormal, material.roughness );', 'vec3 radiance = vec3( 0.0 );'],
  ['clearcoatRadiance += getIndirectLightRadiance( reflect( - geometryViewDir, geometryClearcoatNormal ), geometryClearcoatNormal, material.clearcoatRoughness );', ''],
);
// `scene.environment` lights physical materials only, not Lambert or Phong ones. This chunk is replaced
// whole because the interior showcases patch its two getIBL lines by their r169 text.
chunks.lights_fragment_maps = /* glsl */`
#if defined( RE_IndirectDiffuse )
	#ifdef USE_LIGHTMAP
		vec4 lightMapTexel = texture2D( lightMap, vLightMapUv );
		vec3 lightMapIrradiance = lightMapTexel.rgb * lightMapIntensity;
		irradiance += lightMapIrradiance;
	#endif
	#if defined( USE_ENVMAP ) && defined( STANDARD ) && defined( ENVMAP_TYPE_PMREM )
		iblIrradiance += getIBLIrradiance( geometryNormal );
	#endif
#endif
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
	#ifdef USE_ANISOTROPY
		radiance += getIBLAnisotropyRadiance( geometryViewDir, geometryNormal, material.roughness, material.anisotropyB, material.anisotropy );
	#else
		radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );
	#endif
	#ifdef USE_CLEARCOAT
		clearcoatRadiance += getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness );
	#endif
#endif
`;
edit('lights_fragment_end', ['RE_IndirectSpecular( radiance, clearcoatRadiance,', 'RE_IndirectSpecular( radiance, iblIrradiance, clearcoatRadiance,']);
edit('envmap_physical_pars_fragment',
  ['mix( reflectVec, normal, pow4( roughness ) )', 'mix( reflectVec, normal, roughness * roughness )'],
  ['textureLod( envMap, envMapRotation * worldNormal, ENVMAP_MAX_LOD )', 'textureLod( envMap, envMapRotation * worldNormal, roughnessToMip( 0.85 ) )'],
);
// The r187 environment map is blurred wider than the old one at the same roughness, most of all at the rough
// end. This curve, and the 0.85 above for matte surfaces, are fitted on spheres: they pick the level that looks
// like the old one.
edit('envmap_common_pars_fragment', [
  'float r = clamp( roughness, 0.0, 1.0 );',
  'float r = clamp( roughness, 0.0, 1.0 );\n			r *= 0.93 - 0.15 * r * r;',
]);

// Occlusion darkens bright and metallic surfaces as much as dark ones.
edit('aomap_fragment',
  ['computeMultiBounceOcclusion( ambientOcclusion, material.diffuseContribution )', 'ambientOcclusion'],
  ['computeSpecularOcclusion( saturate( dot( geometryClearcoatNormal, geometryViewDir ) ), ambientOcclusion, material.clearcoatRoughness )', 'ambientOcclusion'],
  ['computeMultiBounceOcclusion( specularOcclusion, material.specularColorBlended )', 'specularOcclusion'],
);

// Sheen takes its energy from the finished surface.
for (const shader of [THREE.ShaderLib.standard, THREE.ShaderLib.physical]) {
  shader.fragmentShader = apply(shader.fragmentShader, 'meshphysical_frag', [[
    'outgoingLight = outgoingLight + sheenSpecularDirect + sheenSpecularIndirect;',
    'outgoingLight = outgoingLight * ( 1.0 - 0.157 * max3( material.sheenColor ) ) + sheenSpecularDirect + sheenSpecularIndirect;',
  ]]);
}

// PCFSoftShadowMap averaged a fixed 3 by 3 texel block and ignored `shadow.radius`. The hardware filters
// each tap across four texels, so nine taps one texel apart are the same average.
const TAPS = [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((x) => `texture( shadowMap, vec3( shadowCoord.xy + vec2( ${x}.0, ${y}.0 ) * texelSize, shadowCoord.z ) )`));
edit('shadowmap_pars_fragment', [
  /vec2 radius = shadowRadius \* texelSize;[\s\S]*?\) \* 0\.2;/,
  `shadow = (\n${TAPS.join(' +\n')}\n) / 9.0;`,
]);
