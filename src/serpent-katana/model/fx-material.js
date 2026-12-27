// The three kinds of particle geometry the effects draw, and the additive look they share.
// Every one of them is a pure function of its count: no random calls, no state.
import * as THREE from 'three';
import { V } from './lib/math.js';
import { U } from './mats.js';

// Transparent, additive, double-sided and depth-tested: how every particle is drawn.
export const ADDITIVE = {
  transparent: true,
  depthWrite: false,
  depthTest: true,
  blending: THREE.AdditiveBlending,
  side: THREE.DoubleSide,
};

// Camera-facing tapering streaks.
// aData = (across, brightness, heat); across runs -1..1 from edge to edge.
export function makeStreaks(max) {
  const g = new THREE.BufferGeometry();
  const idx = [];
  for (let i = 0; i < max; i++) {
    const a = i * 4;
    idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
  }
  for (const [k, s] of [['position', 3], ['aData', 3]]) {
    const attr = new THREE.BufferAttribute(new Float32Array(max * 4 * s), s);
    attr.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute(k, attr);
  }
  g.setIndex(idx);
  const m = new THREE.ShaderMaterial({
    ...ADDITIVE,
    vertexShader: `
      attribute vec3 aData;
      varying vec3 vD;
      void main() {
        vD = aData;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec3 vD;
      void main() {
        float a = max(0., 1. - abs(vD.x));
        float h = clamp(vD.z, 0., 1.);
        vec3 c = mix(vec3(.10, .30, .95),
          mix(vec3(.45, .85, 1.7), vec3(3.6, 4.2, 4.8), a * a * h), h);
        gl_FragColor = vec4(c * a * a * max(vD.y, 0.), 1.);
      }`,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 9;
  const p = g.attributes.position.array;
  const d = g.attributes.aData.array;
  const side = V(), dir = V(), eye = V();
  let n = 0;
  return {
    mesh,
    begin() { n = 0; },
    // One streak from a to b, wa wide at a and w at b, as bright as alphaA/alphaB.
    push(
      a, b, lens, w, alphaA, alphaB, hot = 1, wa = w,
    ) {
      if (n >= max) return;
      dir.subVectors(b, a);
      eye.subVectors(lens, b);
      side.crossVectors(dir, eye);
      if (side.lengthSq() < 1e-12) return;
      side.normalize();
      const k = n * 12;
      for (let i = 0; i < 4; i++) {
        const q = i < 2 ? a : b;
        const s = i % 2 ? -1 : 1;
        const r = (i < 2 ? wa : w) / 2 * s;
        const j = k + i * 3;
        p[j] = q.x + side.x * r;
        p[j + 1] = q.y + side.y * r;
        p[j + 2] = q.z + side.z * r;
        d[j] = s;
        d[j + 1] = i < 2 ? alphaA : alphaB;
        d[j + 2] = hot;
      }
      n++;
    },
    end() {
      g.setDrawRange(0, n * 6);
      g.attributes.position.needsUpdate = g.attributes.aData.needsUpdate = true;
      mesh.visible = n > 0;
    },
  };
}

// Round soft points: glints of ice in the air, and hot beads.
export function makePoints(max) {
  const g = new THREE.BufferGeometry();
  for (const [k, s] of [['position', 3], ['aData', 2]]) {
    const attr = new THREE.BufferAttribute(new Float32Array(max * s), s);
    attr.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute(k, attr);
  }
  const m = new THREE.ShaderMaterial({
    ...ADDITIVE,
    uniforms: { uRes: U.uRes, uTan: { value: .2 } },
    vertexShader: `
      attribute vec2 aData;
      uniform vec2 uRes;
      uniform float uTan;
      varying float vA;
      void main() {
        vec4 m = modelViewMatrix * vec4(position, 1.);
        gl_Position = projectionMatrix * m;
        float s = aData.y * uRes.y / (2. * uTan * max(-m.z, .1));
        gl_PointSize = clamp(s, 1.6, uRes.y * .03);
        float q = min(1., s / 1.6);
        vA = aData.x * q * q * smoothstep(2., 9., -m.z);
      }`,
    fragmentShader: `
      varying float vA;
      void main() {
        vec2 p = gl_PointCoord * 2. - 1.;
        float r = dot(p, p);
        if (r > 1.) discard;
        float k = exp(-r * 5.) * (1. - r);
        gl_FragColor = vec4(
          mix(vec3(.18, .42, 1.), vec3(1.5, 1.9, 2.3), exp(-r * 9.)) * k * vA, 1.);
      }`,
  });
  const o = new THREE.Points(g, m);
  o.frustumCulled = false;
  o.renderOrder = 9;
  return {
    o, m,
    pos: g.attributes.position.array,
    dat: g.attributes.aData.array,
    dirty() {
      g.attributes.position.needsUpdate = g.attributes.aData.needsUpdate = true;
    },
  };
}

// Splinters of ice: real faceted solids that catch the lamps
// as they tumble through the air.
export function makeShards(max) {
  const g = new THREE.OctahedronGeometry(1, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    p.setXYZ(i, x * (x > 0 ? 1 : .55), y * .30 + .10 * x, z * .19);
  }
  g.computeVertexNormals();
  const m = new THREE.MeshPhysicalMaterial({
    color: 0x9fc4e6, roughness: .08, metalness: .1, clearcoat: 1, flatShading: true,
    envMapIntensity: 1.7, transparent: true, opacity: .72,
    emissive: 0x3c86d8, emissiveIntensity: .06,
  });
  const o = new THREE.InstancedMesh(g, m, max);
  o.frustumCulled = false;
  o.renderOrder = 7;
  o.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  return o;
}
