import { MathUtils } from 'three';
import { CLIP_SECONDS } from './motion.js';

// [start, shut, release, open]; the bird is fully alert on both sides of the seam.
const BLINKS = [[.91, 1.055, 1.115, 1.29], [2.68, 2.79, 2.835, 3.02]];

export function blinkClosure(seconds) {
  const t = MathUtils.euclideanModulo(seconds, CLIP_SECONDS);
  for (const [start, shut, release, open] of BLINKS) {
    if (t >= start && t < open) return MathUtils.smoothstep(t, start, shut) * (1 - MathUtils.smoothstep(t, release, open));
  }
  return 0;
}

// Paint the moving eyelids directly on the sculpted sockets. Using pre-skinning position
// instead of the camera or UV seams keeps closure flush with the eyes when the head turns.
const lidShader = /* glsl */ `
  vec3 p19Eye = vP19Rest;
  float nearSide = step(0.0, p19Eye.z);
  vec2 eye = p19Eye.xy - mix(vec2(.2411, .0560), vec2(.2386, .0553), nearSide);
  eye.y += .21 * eye.x;
  eye /= vec2(.0114, .0077);
  float eyeRange = length(eye);
  float socket = (1.0 - smoothstep(.92, 1.14, eyeRange)) * smoothstep(.015, .022, abs(p19Eye.z));
  if (socket > .001) {
    float arch = sqrt(max(0.0, 1.0 - eye.x * eye.x));
    float crease = -.35 - .17 * eye.x * eye.x;
    float upper = mix(.26 + .94 * arch, crease - .06, uP19Blink);
    float lower = mix(-.25 - .95 * arch, crease + .06, uP19Blink);
    float lid = max(smoothstep(upper - .045, upper + .045, eye.y),
      1.0 - smoothstep(lower - .045, lower + .045, eye.y));
    lid *= smoothstep(0.0, .12, uP19Blink);
    float iris = (1.0 - lid) * socket;
    float lashes = (1.0 - smoothstep(.035, .135, min(abs(eye.y - upper), abs(eye.y - lower)))) * lid;
    float lidGrain = .90 + .10 * sin(eye.x * 30.0 - eye.y * 6.0 + sin(eye.y * 16.0));
    vec3 lidTint = mix(vec3(.58, .16, .024), vec3(.24, .034, .010), lashes) * lidGrain;
    vec3 eyeTint = mix(vec3(.006, .004, .004), vec3(.075, .032, .009), smoothstep(.28, 1.03, eyeRange));
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(eyeTint, lidTint * mix(1.0, .24, uP19Fire), lid), socket);
    roughnessFactor = mix(roughnessFactor, mix(.25, .91, lid), socket);
    normal = normalize(mix(normal, nonPerturbedNormal, socket * .85));
    metalnessFactor = mix(metalnessFactor, 0.0, socket);
    totalEmissiveRadiance *= 1.0 - socket;
    vec2 light = (eye - vec2(-.28, .37)) * vec2(5.8, 7.4);
    float catchlight = exp(-dot(light, light));
    float reflectedSky = exp(-4.0 * length((eye - vec2(.32, -.22)) * vec2(1.3, 3.8)));
    // A crisp catchlight over a cool reflection survives the small default camera and night exposure.
    totalEmissiveRadiance += iris * (vec3(.76, .89, 1.0) * catchlight * 1.5 + vec3(.032, .069, .093) * reflectedSky)
      + socket * lid * uP19Fire * lidTint * .91;
  }
`;

export function installPlumageSurface(mesh, materials, burning) {
  const blink = { value: 0 }, coat = { value: 1 };
  const firstWing = mesh.skeleton.bones.findIndex(bone => bone.name.startsWith('Wing'));
  const firstTail = mesh.skeleton.bones.findIndex(bone => bone.name.startsWith('Plume'));
  for (const material of materials) {
    const compile = material.onBeforeCompile.bind(material);
    const key = material.customProgramCacheKey();
    material.customProgramCacheKey = () => `${key}-phoenix-lids-and-feather-surface`;
    material.alphaToCoverage = true;
    material.onBeforeCompile = (shader, renderer) => {
      compile(shader, renderer);
      shader.uniforms.uP19Blink = blink;
      shader.uniforms.uP19Coat = coat;
      shader.uniforms.uP19Fire = burning;
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
          varying vec3 vP19Rest;
          varying vec2 vP19Region;
          varying vec4 vVane;
          varying float vWebEdge;
          attribute vec4 vane;
        `).replace('#include <begin_vertex>', `#include <begin_vertex>
          vP19Rest = position;
          vVane = vane;
          float broad = vane.w < 0. ? normal.y : .8*normal.y-.6*sign(position.z)*normal.z;
          vWebEdge = 1.-smoothstep(.04,.84,abs(broad));
          vec4 tail = step(vec4(${firstTail}.0), skinIndex);
          vP19Region = vec2(dot(tail, skinWeight), dot(step(vec4(${firstWing}.0), skinIndex) - tail, skinWeight));
        `);
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
          varying vec3 vP19Rest;
          varying vec2 vP19Region;
          varying vec4 vVane;
          varying float vWebEdge;
          uniform float uP19Blink, uP19Coat, uP19Fire;
        `).replace('#include <lights_physical_fragment>', `
          {
          vec3 rest = vP19Rest;
          float wing = smoothstep(.35,.90,vP19Region.y);
          float tail = smoothstep(.35,.88,vP19Region.x) * smoothstep(.16,.34,-rest.x);
          float bill = .252 + .025 * smoothstep(.043,.070,rest.y);
          float horn = smoothstep(bill-.0015,bill+.0018,rest.x);
          float bead = smoothstep(.137,.142,rest.y) * (1.0-smoothstep(.102,.108,rest.x))
                       * (1.0-smoothstep(.065,.092,abs(rest.z)));
          float undercoat = uP19Coat * (1.0-max(horn,bead));
          // Keep the sculpt's pigment, not its lacquered specular or baked relief.
          // The core is the shaded interior of a vane; its lifted fibres carry the grazing light.
          roughnessFactor = mix(roughnessFactor,.94,undercoat);
          metalnessFactor *= 1.0-undercoat;
          normal = normalize(mix(normal,nonPerturbedNormal,undercoat * mix(.72,.45,max(wing,tail))));
          diffuseColor.rgb *= mix(1.0,mix(.76,.69,max(wing,tail)),undercoat);
          totalEmissiveRadiance *= mix(1.0,mix(.38,.23,max(wing,tail)),undercoat);
          // A continuous tapering rachis with oblique barb groups, smaller
          // interlocking branches and occasional open channels. Coordinates
          // live in the rest mesh, including across UV seams and on the reverse.
          float longVane = min(1.,abs(vVane.w))*uP19Coat;
          float radius = clamp(vVane.x,0.,1600.);
          float tailVane = step(vVane.w,0.);
          float lateral = mix((fract(vVane.y+.5)-.5)*clamp(radius*.058,19.,42.), vVane.y, tailVane);
          float side = sign(lateral);
          float dist = abs(lateral);
          float progress = clamp(vVane.z,0.,1.);
          float featherWidth = mix(clamp(radius*.030,10.,21.),23.,tailVane);
          float fringe = smoothstep(.15,.98,dist/featherWidth);
          float sweep = dist*(1.18+.22*side+.023*dist);
          float stem = radius-sweep + .34*sin(.27*radius+.31*dist) + .17*sin(.83*radius+.36*dist);
          float phase = 1.82*stem;
          // Derivatives need uniformly spaced sample centres, even at
          // silhouettes where MSAA covers a different subset per pixel.
          float aa = fwidth(phase);
          float resolved = 1.-smoothstep(.35,1.1,aa);
          // Split the solid lip into shorter, uneven barb ends. With
          // multisampling, fractional coverage softens their outer edges.
          float strand = sin(phase*6.283185)*resolved;
          float rimCut = smoothstep(.55,.98,vWebEdge)*longVane;
          float unzipped = smoothstep(.05,.95,.5+.32*strand+.24*sin(stem*2.4));
          diffuseColor.a *= 1.-rimCut*(.09+.24*unzipped);
          float shaftWidth = mix(1.12,.10,pow(progress,1.6));
          float shaft = 1.-smoothstep(shaftWidth*.34,shaftWidth+fwidth(lateral)*.5,dist);
          float split = pow(max(0.,cos(stem*.83+.41*sin(stem*1.4))),18.)*fringe;
          float edge = smoothstep(.34,.5,abs(fract(vVane.y+.5)-.5))*(1.-tailVane);
          float tooth = (.90+.19*strand-.18*split-.11*edge+.046*sin(stem*3.42))*(1.-shaft);
          vec3 pigment = diffuseColor.rgb;
          float gleam = pow(1.-abs(nonPerturbedNormal.z),2.2);
          vec3 vaneDye = pigment*tooth + (pigment+vec3(.14,.058,.009))*shaft*1.12;
          normal = normalize(mix(normal,nonPerturbedNormal,longVane*.84));
          normal = normalize(normal+longVane*vec3(.10*strand,.08*side*strand,0.));
          diffuseColor.rgb = mix(diffuseColor.rgb,vaneDye*(1.14-.83*uP19Fire),longVane);
          vec3 glow = vec3(.43,.015,.001)*(.48+.54*tooth)
                    + pigment*vec3(2.26,1.01,.25)*(.26+tooth)*(.46+.54*max(0.,normal.y))
                    + vec3(3.25,1.23,.24)*(1.28*gleam*gleam+.20*shaft+.09*fringe+.08*rimCut)*(.78+.22*strand);
          totalEmissiveRadiance = mix(totalEmissiveRadiance,glow*(.62+.38*tooth),longVane*uP19Fire);
          }
          { ${lidShader} }
          #include <lights_physical_fragment>
        `);
    };
  }
  return (seconds, visible) => {
    blink.value = blinkClosure(seconds);
    coat.value = +visible;
  };
}
