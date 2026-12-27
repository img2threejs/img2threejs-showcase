// The lacquer body: flat-shaded facets, slightly hollow-ground so every ridge catches its own
// line of light, in deep black lacquer with gold dust suspended at two depths.
import * as THREE from 'three';
import { V, lerp, PI, bend } from './lib/math.js';
import { surf, mesh } from './lib/geo.js';
import { patch } from './mats.js';
import { join, withData } from './spirit/head.js';
import { ring, ry, rz } from './saya-section.js';
import { tube } from './saya-rope.js';

// One quad strip per facet of the section, joined into one geometry.
export function facets(s0, s1, k, nS = 240) {
  const list = [];
  for (let e = 0; e < ring.length; e++) {
    const a = ring[e];
    const b = ring[(e + 1) % ring.length];
    const g = surf(6, nS, (u, v) => {
      const s = lerp(s0, s1, v);
      const bulge = .025 * Math.sin(u * PI);
      const n = lerp(a[0], b[0], u);
      const z = lerp(a[1], b[1], u);
      const l = Math.hypot(n, z) || 1;
      const y = n * (ry(s) + k) + n / l * bulge;
      const w = z * (rz(s) + k) + z / l * bulge;
      return [s, y, w];
    });
    // Turn the facet outward if its normal points into the tube.
    const nm = g.attributes.normal;
    const p = g.attributes.position;
    const i = 7 * 20 + 3;
    if (nm.getY(i) * p.getY(i) + nm.getZ(i) * p.getZ(i) < 0) {
      const ix = g.index.array;
      for (let j = 0; j < ix.length; j += 3) { const t = ix[j]; ix[j] = ix[j + 1]; ix[j + 1] = t; }
      g.computeVertexNormals();
    }
    const data = (u, v) => [u, lerp(s0, s1, v), e, 0];
    list.push(withData(g, data));
  }
  return join(list);
}

// Deep lacquer: clear-coated black with gold dust at two depths, finer than the eye can resolve.
function lacquerMat() {
  const surface = `{
    // Deep lacquer with gold dust suspended at two depths.
    vec3 vd = normalize(vViewPosition);
    float f1 = step(.975, h31(floor((vObj + vd * .05) * 19.)));
    float f2 = step(.968, h31(floor((vObj + vd * .18) * 30.) + 7.));
    float fine = clamp(1. - length(fwidth(vObj)) * 11., 0., 1.);
    float cloud = smoothstep(.45, .8, fb(vObj * .23));
    vec3 base = vec3(.0028, .0028, .0042) * (.8 + .8 * fb(vObj * .6));
    base += vec3(.21, .14, .045) * (f1 * .45 + f2 * .22) * fine * (.15 + cloud);
    diffuseColor.rgb = base;
  }`;
  return patch(new THREE.MeshPhysicalMaterial({
    color: 0xffffff, metalness: 0, roughness: .14, clearcoat: 1, clearcoatRoughness: .02, envMapIntensity: .85,
  }), { gloss: 60, spirit: 2.4, surface });
}

// The scabbard's own body and the fine gold lines along its ridges.
export function buildLacquer(M, g) {
  const body = facets(1.5, 70.6, 0, 420);
  mesh(bend(body), M.lacquer, g);
  // Gold lines along the two shoulder ridges and the central ridges of both faces.
  for (const f of [1, -1]) {
    for (const [n, z, r] of [[.78, .8, .05], [-.78, .8, .05], [.06, 1.06, .028]]) {
      const line = Array.from({ length: 60 }, (_, i) => {
        const s = lerp(1.6, 70.6, i / 59);
        return V(s, n * ry(s), f * z * rz(s) + f * .02);
      });
      tube(line, r, M.gold, g, { n: 420, m: 8 });
    }
  }
}

export { lacquerMat };
