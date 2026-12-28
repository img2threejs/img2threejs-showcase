// The blade's geometry: four surfaces a side (the ji, the flat, the groove, the roof), a separate
// point plane, then everything joined and bent onto the sword's arc.
import * as THREE from 'three';
import { V, lerp, bend } from './lib/math.js';
import { surf } from './lib/geo.js';
import { L, LK, GROOVE, section, grooveAt, shoulder } from './blade-section.js';

export function bladeGeo() {
  const parts = [];
  // One surface, twice: the near side of the blade and the far side, mirrored in z.
  const add = (nu, nv, s0, s1, dense, region, shape) => {
    for (const side of [1, -1]) {
      // The point is sampled more densely: its planes change quickly there.
      const sampleS = u => lerp(s0, s1, dense ? 1 - Math.pow(1 - u, 1.6) : u);
      const surface = surf(nu, nv, (u, v) => {
        const s = sampleS(u), e = section(s), [n, z] = shape(e, v, s);
        return [s, n, side * z];
      }, {
        flip: side < 0,
        attr: (u, v) => {
          const s = sampleS(u), e = section(s), [n] = shape(e, v, s);
          // aData: s, height over the edge, region, height over the ridge.
          return [s, n - e.nE, region === 2 && grooveAt(s).d < .004 ? 1 : region, n - e.nR];
        },
      });
      parts.push(surface);
    }
  };
  // The four regions: 0 the ji (lower plane), 1 the flat, 2 the groove, 3 the roof.
  // The blade is built in two spans: the long body, then the point, sampled more densely.
  const SPANS = [[0, LK, 460, false, .18], [LK, L, 110, true, .3]];
  for (const [s0, s1, nu, dense, c] of SPANS) {
    add(nu, 16, s0, s1, dense, 0, (e, k) => [lerp(e.nE, e.nR, k), e.t * shoulder(k, c)]);
    const flatPlane = (e, k) => [lerp(e.nR, e.nM, k), lerp(e.t, e.tm, k)];
    if (s1 === LK) {
      // The flat is split either side of the groove.
      add(nu, 2, s0, s1, dense, 1, (e, v, s) => flatPlane(e, v * (GROOVE.centre - grooveAt(s).w)));
      const grooveBed = (e, v, s) => {
        const g = grooveAt(s), across = v * 2 - 1, [n, z] = flatPlane(e, GROOVE.centre + across * g.w);
        return [n, z - g.d * Math.sqrt(Math.max(0, 1 - across * across))];
      };
      add(nu, 14, s0, s1, dense, 2, grooveBed);
      add(nu, 2, s0, s1, dense, 1, (e, v, s) => {
        const a = GROOVE.centre + grooveAt(s).w;
        return flatPlane(e, a + v * (1 - a));
      });
    } else add(nu, 3, s0, s1, dense, 1, flatPlane);
    const roofPlane = (e, k) => [lerp(e.nM, e.nM + e.peak, k), e.tm * (1 - k)];
    add(nu, 1, s0, s1, dense, 3, roofPlane);
  }
  // The point is its own plane: tilt its normals so the yokote is a real change of plane, not a line.
  for (const g of parts) {
    const dat = g.attributes.aData, nor = g.attributes.normal, v = V();
    if (dat.getX(dat.count - 1) <= LK + .01) continue;
    for (let i = 0; i < nor.count; i++) {
      if (dat.getZ(i) > .5) continue;
      v.fromBufferAttribute(nor, i); v.x += .17; v.y -= .05; v.normalize(); nor.setXYZ(i, v.x, v.y, v.z);
    }
  }
  // Join the surfaces into one geometry, then bend it onto the arc.
  const pos = [], nor = [], uv = [], dat = [], idx = [];
  let base = 0;
  for (const g of parts) {
    pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array);
    uv.push(...g.attributes.uv.array); dat.push(...g.attributes.aData.array);
    for (const i of g.index.array) idx.push(i + base);
    base += g.attributes.position.count;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('aData', new THREE.Float32BufferAttribute(dat, 4));
  geo.setIndex(idx);
  return bend(geo);
}
