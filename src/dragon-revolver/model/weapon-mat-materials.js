import * as THREE from 'three';
import { bake } from './weapon-tex.js';
import { patch } from './weapon-mat-patch.js';
import { dressHead } from './weapon-mat-head.js';
import { moltenCore, emberGlass, eyeMaterial } from './weapon-mat-glow.js';

const physical = o => new THREE.MeshPhysicalMaterial(o);

// Every metal shares one 1024 px steel tile, repeated 1.6 times per unit.
const TILE_PX = 1024, TILE_REPEAT = 1.6;
const STEEL_BASE = [92, 96, 108], BRIGHT_BASE = [168, 172, 182], GOLD_BASE = [255, 190, 92];

// Repeat every map in a set by the same amount.
const tiled = (m, x, y = x) => { for (const t of Object.values(m)) t.repeat.set(x, y); return m; };

export function materials() {
  const steelT = tiled(bake(TILE_PX, TILE_PX, null, { base: STEEL_BASE, rough: .33 }), TILE_REPEAT);
  const brightT = tiled(bake(TILE_PX, TILE_PX, null, { base: BRIGHT_BASE, rough: .24, brush: .9 }), TILE_REPEAT);
  const goldT = tiled(bake(TILE_PX, TILE_PX, null, { base: GOLD_BASE, rough: .22, brush: .25, scratch: .6, cloudAmp: .22 }), TILE_REPEAT);
  const M = {
    steel: physical({ ...steelT, metalness: 1, clearcoat: .25, clearcoatRoughness: .3 }),
    bright: physical({ ...brightT, metalness: 1 }),
    gold: physical({ ...goldT, metalness: 1 }),
    dark: physical({ color: 0x0b0a0a, metalness: .6, roughness: .7 }),
    leather: physical({ color: 0x5e0b10, roughness: .42, metalness: 0, clearcoat: .55, clearcoatRoughness: .28, sheen: .4, sheenColor: 0xff4030 }),
    bone: physical({ color: 0xd8c4a0, roughness: .32, metalness: 0, clearcoat: .6, clearcoatRoughness: .2 }),
    horn: physical({ color: 0xffffff, roughness: .3, metalness: .1, clearcoat: .8, clearcoatRoughness: .18, vertexColors: true }),
    scale: physical({ ...steelT, metalness: 1, vertexColors: true, clearcoat: .35, clearcoatRoughness: .25 }),
    head: physical({ color: 0xffffff, metalness: 1, roughness: .36, clearcoat: .3, clearcoatRoughness: .25 }),
  };
  // Leather: fine pebble grain from object-space fbm.
  patch(M.leather, { surface: `{float e=.0012;vec3 q=vObj*95.;float a=fb(q),b=fb(q+vec3(.35,0,0)),c=fb(q+vec3(0,.35,0)),d=fb(q+vec3(0,0,.35));vec3 g=vec3(b-a,c-a,d-a)*1.6;vec3 no=normalize(vObjN);g-=no*dot(g,no);normal=normalize(normal-normalMatrix*g);diffuseColor.rgb*=.55+.8*a;}` });
  // Scales: hot edges glow along the rim attribute.
  patch(M.scale, { attr: '@ float aEdge;varying float vEdge;', vert: 'vEdge=aEdge;', glow: `{float n=fb(vec3(gl_FragCoord.xy*.0,0.)+vObj*9.+vec3(0.,0.,uTime*.4));float k=smoothstep(.75,1.5,vEdge)*smoothstep(.62-.22*uHeat,.80-.2*uHeat,n)*sqrt(uHeat);totalEmissiveRadiance+=vec3(1.,.20,.015)*k*2.6+vec3(1.,.5,.1)*k*k*1.1;}` });
  dressHead(M);
  M.core = moltenCore();
  M.ember = emberGlass(M.core);
  M.eye = eyeMaterial();
  return M;
}
