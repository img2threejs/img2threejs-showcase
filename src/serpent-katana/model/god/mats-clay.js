// Patches a physical material: the vertex stage edits gP (position) and gN (normal), the fragment stage
// edits the surface terms. Every material of the god goes through here, so the studio lights, the flash
// lamps and the giant's edge light are the same for all of them.
import * as THREE from 'three';
import { U, NOISE, G, FLASH_GLSL } from '../mats.js';
import { SPINE_GLSL } from './mats-spine.js';
import { PALETTE, COAT } from './mats-palette.js';

const HEADER = 'uniform float uTime,uStudio,uRage,uForm;uniform vec4 uGiant;';

// Screen-space bump from a height field, in view space.
const BUMP_N = `vec3 bumpN(vec3 n,float h){
  vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition);
  vec3 r1 = cross(dy, n), r2 = cross(n, dx);
  float det = dot(dx, r1);
  vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  return normalize(abs(det) * n - g + n * 1e-12);
}`;

// The giant stands in the dark: the studio hardly reaches it,
// two cold lamps behind draw its edges.
const GIANT_LIGHT = `
  if (uGiant.x > 0.) {
    float dim = uGiant.y;
    reflectedLight.directDiffuse *= dim;
    reflectedLight.directSpecular *= dim;
    reflectedLight.indirectDiffuse *= dim * .7;
    reflectedLight.indirectSpecular *= dim * .5;
    #ifdef USE_CLEARCOAT
    clearcoatSpecularDirect *= dim;
    clearcoatSpecularIndirect *= dim * .5;
    #endif
    vec3 Vv = geometryViewDir;
    for (int i = 0; i < 3; i++) {
      vec3 L = normalize(i == 0 ? vec3(-.72, .62, -.52)
        : i == 1 ? vec3(.80, .50, -.60) : vec3(.1, .95, .12));
      float nl = clamp(dot(normal, L), 0., 1.);
      float g = mix(70., 8., roughnessFactor);
      float s = pow(clamp(dot(normal, normalize(L + Vv)), 0., 1.), g) * (g * .045 + .3);
      reflectedLight.directDiffuse += vec3(.60, .80, 1.08) * uGiant.z * (i == 2 ? .12 : 1.)
        * gOcc * (nl * diffuseColor.rgb * 1.7 + s * nl * .40);
    }
    // The glow of the cloud behind it comes through the thin skin of the spread hood.
    reflectedLight.directDiffuse += gThin * gThinCol * uGiant.z * .55;
    // Light off the serpent and the steel in front of it finds the plates of the hood.
    vec3 Lf = normalize(vec3(-.35, -.45, .82));
    reflectedLight.directDiffuse += vec3(.55, .74, 1.) * uGiant.z * gOcc
      * (diffuseColor.rgb * .27 * max(0., dot(normal, Lf))
        + .035 * pow(max(0., dot(normal, normalize(Lf + Vv))), 22.));
  }`;

// It has no visible beginning: below the jaw the light gives out,
// in torn patches, and only the dark is left.
const GIANT_FADE = `if (uGiant.x > 0.) {
  float wy = dot(viewMatrix[1].xyz, -vViewPosition) + cameraPosition.y - (uGiant.x - 1000.);
  float torn = (vn(vViewPosition * .045) - .5) * 26. + (vn(vViewPosition * .13) - .5) * 9.;
  outgoingLight = mix(vec3(.0085, .0105, .015) * uStudio, outgoingLight,
    uGiant.w * mix(.0, 1., smoothstep(-46., -6., wy + torn)));
}

#include <opaque_fragment>`;

export function clay(params, {
  decl = '', vdecl = '', vert = '', surf = '', post = '',
  key, uni = {}, spine = false,
}) {
  const material = new THREE.MeshPhysicalMaterial(params);
  const uniforms = {
    ...uni, uTime: U.uTime, uStudio: U.uStudio,
    uFlash: G.uFlash, uFlashR: G.uFlashR, uFlashCol: G.uFlashCol,
  };
  const vertex = s => s
    .replace('#include <common>',
      `#include <common>\n${HEADER}${NOISE}${spine ? SPINE_GLSL : ''}${vdecl}`)
    .replace('#include <beginnormal_vertex>',
      `vec3 gP=position,gN=normal;\n${vert}\nvec3 objectNormal=gN;\n#ifdef USE_TANGENT\nvec3 objectTangent=vec3(tangent.xyz);\n#endif`)
    .replace('#include <begin_vertex>',
      'vec3 transformed=gP;');
  material.onBeforeCompile = s => {
    Object.assign(
      s.uniforms, uniforms,
    );
    s.vertexShader = vertex(s.vertexShader);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${HEADER}${NOISE}${PALETTE}${COAT}${FLASH_GLSL}
${BUMP_N}
${decl}`)
      .replace('#include <normal_fragment_maps>',
        `float gOcc=1.,gThin=0.,gIri=0.;vec3 gGlow=vec3(0.),gThinCol=vec3(0.);\n`
        + `${surf}\nroughnessFactor=clamp(roughnessFactor,.04,1.);`)
      .replace('#include <emissivemap_fragment>',
        'totalEmissiveRadiance+=gGlow;')
      .replace('#include <aomap_fragment>',
        `{
  float so = clamp(pow(clamp(dot(normal, geometryViewDir), 0., 1.) + gOcc,
    exp2(-14. * material.roughness - 1.)) - 1. + gOcc, 0., 1.);
  reflectedLight.indirectDiffuse *= gOcc;
  reflectedLight.indirectSpecular *= so;
  reflectedLight.directDiffuse *= mix(1., gOcc, .55);
  reflectedLight.directSpecular *= mix(1., gOcc, .7);
  #ifdef USE_CLEARCOAT
  clearcoatSpecularIndirect *= so * gOcc;
  clearcoatSpecularDirect *= mix(1., gOcc, .8);
  #endif
  float ndv = clamp(dot(normal, geometryViewDir), 0., 1.);
  vec3 iri = 1. + gIri * cos(6.2832 * (ndv * 1.15 + vec3(.0, .36, .68) + gIri * 2.));
  reflectedLight.indirectSpecular *= iri;
  reflectedLight.directSpecular *= iri;
  vec2 fl = flashAt(-vViewPosition, normal, roughnessFactor);
  reflectedLight.directDiffuse += uFlashCol * fl.x * diffuseColor.rgb * gOcc * 1.6;
  reflectedLight.directSpecular += uFlashCol * fl.y * gOcc * .35;
  #if NUM_DIR_LIGHTS > 0
  if (gThin > 0.) for (int i = 0; i < NUM_DIR_LIGHTS; i++) {
    vec3 L = directionalLights[i].direction;
    float t = pow(clamp(dot(geometryViewDir, -normalize(L + normal * .35)), 0., 1.), 3.)
      + .25 * clamp(dot(-normal, L), 0., 1.);
    reflectedLight.directDiffuse += directionalLights[i].color * t * gThin * gThinCol;
  }
  #endif
${GIANT_LIGHT}
  ${post}}`)
      .replace('#include <opaque_fragment>',
        GIANT_FADE);
  };
  material.customProgramCacheKey = () => 'god-' + key;
  if (spine) {
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    depth.onBeforeCompile = s => {
      Object.assign(
        s.uniforms, uniforms,
      );
      s.vertexShader = s.vertexShader
        .replace('#include <common>',
          `#include <common>\n${HEADER}${NOISE}${SPINE_GLSL}${vdecl}`)
        .replace('#include <begin_vertex>',
          `vec3 gP=position,gN=vec3(0.,1.,0.);\n${vert}\nvec3 transformed=gP;`);
    };
    depth.customProgramCacheKey = () => 'god-depth-' + key;
    material.userData.depth = depth;
  }
  return material;
}
