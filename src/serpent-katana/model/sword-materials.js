// The sword's materials: worked metals, carved iron, silk, ray skin and the blue stones.
import * as THREE from 'three';
import { patch, gold, silver, iron, horn, bamboo, silk, silkWrap } from './mats.js';
import { habakiMat } from './blade.js';

const phys = o => new THREE.MeshPhysicalMaterial(o);

// Chiselled carving with gilt edges: aData.x is 0 at a scale's heart, 1 at its rim.
function carving(color, rough, edge, gild = .8, start = .72) {
  const c = new THREE.Color(edge);
  return patch(
    new THREE.MeshPhysicalMaterial({
      color, metalness: 1, roughness: rough, clearcoat: .35, side: THREE.DoubleSide,
    }),
    {
      data: true,
      surface: `{
        float e = vData.x;
        float c = fb(vObj * 3.);
        diffuseColor.rgb *= .72 + .42 * c + .25 * (1. - smoothstep(.0, .5, e));
        diffuseColor.rgb = mix(diffuseColor.rgb,
          vec3(${c.r.toFixed(3)}, ${c.g.toFixed(3)}, ${c.b.toFixed(3)}),
          smoothstep(${start.toFixed(2)}, .97, e) * ${gild.toFixed(2)});
        roughnessFactor = clamp(roughnessFactor + (c - .5) * .2, .08, 1.);
        float fine = clamp(1. - length(fwidth(vObj)) * 14., 0., 1.);
        normal = bump(normal, (vn(vObj * 24.) - .5) * .006 * fine, 1.);
      }`,
    },
  );
}

export function swordMaterials() {
  return {
    iron: iron(), gold: gold(.24), silver: silver(.2),
    horn: horn(), bamboo: bamboo(),
    bambooEnd: patch(phys({ color: 0x9c7a44, roughness: .5, clearcoat: .6 }), {
      // The peg's cut end: tight fibres and a few dark pores.
      surface: `{
        vec2 q = vObj.xy * 16.;
        float id = h31(vec3(floor(q), 2.)), d = length(fract(q) - .5);
        float ring = .5 + .5 * sin(length(vObj.xy * vec2(1., 1.3)) * 70.);
        diffuseColor.rgb *= .55 + .5 * smoothstep(.2, .42, d) + .25 * (id - .5) + .18 * ring;
        normal = bump(normal, smoothstep(.15, .4, d) * .006, 1.);
      }`,
    }),
    habaki: habakiMat(0xbc9450, 1),
    habaki2: habakiMat(0xc9a662, -1),
    carved: patch(phys({ color: 0x31343c, metalness: 1, roughness: .34, clearcoat: .4 }), {
      // Carved flowing waves in the iron.
      surface: `{
        float w = fb(vObj * .8) * 5.;
        float a = (vObj.y * 1.3 + vObj.z * .9 + sin(vObj.x * 3.2 + w) * .45 + w * .3) * 3.4;
        float aa = clamp(1. - fwidth(a) * 1.6, 0., 1.);
        float l = smoothstep(.0, .45, abs(fract(a) - .5));
        normal = bump(normal, l * .05 * aa, 1.);
        diffuseColor.rgb *= .75 + .5 * l * aa + (fb(vObj * 3.) - .5) * .4;
        roughnessFactor += (1. - l) * .12;
      }`,
    }),
    menuki: carving(
      0x7d5e2a, .34, 0xd9b566, .6,
    ),
    tsubaSerpent: carving(
      0x99a2b6, .24, 0xf0c878, .9,
    ),
    sayaSerpent: carving(
      0x454c5c, .2, 0xeec06a, 1, .5,
    ),
    eyeStone: patch(
      phys({
        color: 0x1d4f8f, metalness: .2, roughness: .05, clearcoat: 1,
        emissive: 0x2a7fe0, emissiveIntensity: .9,
      }),
      { glow: 'totalEmissiveRadiance *= .15 + .85 * uStudio;' },
    ),
    silk: silkWrap(),
    sageo: silk(
      0x6f5828, { sheen: 0xe8d39a, rough: .52, pitch: 3.2 },
    ),
    paper: phys({ color: 0xcfc9bb, roughness: .7, side: THREE.DoubleSide, vertexColors: true }),
    rayskin: patch(phys({ color: 0x827a63, roughness: .3, clearcoat: 1, clearcoatRoughness: .08 }), {
      surface: '{ diffuseColor.rgb *= .7 + .6 * fb(vObj * 6.); }',
    }),
    nodule: phys({ color: 0xc9c0a6, roughness: .2, clearcoat: 1, clearcoatRoughness: .06 }),
    void: new THREE.MeshBasicMaterial({
      color: 0x020203,
    }),
  };
}
