import { wingCoordinates } from './vane-field.js';
import * as THREE from 'three';
import { FEATHER_TYPES as T } from './guides.js';
import { cardVertex, featherRandom, GUIDE_ROWS } from './guides.js';
import { CLIP_SECONDS } from './motion.js';

const PAIRS = [27, 22, 12, 41];
const SEGMENTS = 4;
const VERTICES = (SEGMENTS + 1) * 2;
const HZ = 60;
const SAMPLES = HZ * CLIP_SECONDS;
const TRAIL = 3; // The wing's preceding 50 ms, sampled across the cyclic Fly seam.
const EDGE_FIBRES = 7;

export const isFlightVane = card => card.type <= T.tail;

// Keep the vane's fitted camber, including its continuation past a thin silhouette.
function pointOnVane(card, u, v, out, other) {
  const last = GUIDE_ROWS - 1;
  const y = Math.min(v, 1) * last;
  const row = Math.min(Math.floor(y), last - 1);
  cardVertex(card, u, v, row, out);
  return out.lerp(cardVertex(card, u, v, row + 1, other), y - row);
}

async function geometryFor(source, proxy, cards, sampleColour, bindTail, yieldToView) {
  const { position: shell, normal, uv, skinIndex, skinWeight } = proxy.attributes;
  const { bones, boneInverses } = source.skeleton;
  const unbind = source.bindMatrix.clone().invert();
  const matrix = new THREE.Matrix4();
  const pivots = boneInverses.map(inverse => new THREE.Vector3().setFromMatrixPosition(matrix.copy(inverse).invert()).applyMatrix4(unbind));
  const isTail = bones.map(bone => bone.name.startsWith('Plume'));
  const spines = pivots.map((p, i) => {
    if (!isTail[i]) return null;
    const end = bones[i].name.endsWith('_11');
    return end ? p.clone().sub(pivots[i - 1]).normalize() : pivots[i + 1].clone().sub(p).normalize();
  });
  const edges = [];
  const { vane } = proxy.attributes;
  const seen = new Set();
  const random = featherRandom(0xba2b5);
  for (let i = 0; i < shell.count; i++) {
    const tail = isTail[skinIndex.getX(i)];
    if (Math.abs(vane.getW(i)) < .65) continue;
    const sign = Math.sign(shell.getZ(i));
    const facing = tail ? normal.getY(i) : .8*normal.getY(i)-.6*sign*normal.getZ(i);
    if (Math.abs(facing) > .72) continue;
    const key = `${shell.getX(i)},${shell.getY(i)},${shell.getZ(i)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    edges.push({ i, tail });
  }
  const counts = { primary: 0, secondary: 0, covert: 0, tail: 0 };
  for (const kind of Object.keys(counts)) {
    for (const card of cards) if (card.type === T[kind]) counts[kind] += PAIRS[T[kind]] * 2;
  }
  for (const { i, tail } of edges) {
    const type = tail ? 'tail' : vane.getX(i) > 500 ? 'primary' : 'secondary';
    counts[type] += EDGE_FIBRES;
  }
  const n = Object.values(counts).reduce((sum, count) => sum + count, 0);
  const positions = new Float32Array(n * VERTICES * 3);
  const normals = new Float32Array(positions.length);
  const colours = new Float32Array(positions.length);
  const fibre = new Float32Array(n * VERTICES * 4);
  const joints = new Uint16Array(n * VERTICES * 4);
  const weights = new Float32Array(joints.length);
  const indices = new Uint32Array(n * SEGMENTS * 6);
  const p = new THREE.Vector3(), q = new THREE.Vector3(), tangent = new THREE.Vector3();
  const root = new THREE.Vector3(), delta = new THREE.Vector3(), nrm = new THREE.Vector3();
  const forward = new THREE.Vector3(), across = new THREE.Vector3(), widthAxis = new THREE.Vector3();
  const anchorJoints = new Uint16Array(4), anchorWeights = new Float32Array(4);
  let vertex = 0, index = 0;
  function attach(i) {
    root.fromBufferAttribute(shell, i);
    if (!bindTail(root.x, root.z, skinIndex, skinWeight, i, anchorJoints, anchorWeights, 0)) {
      for (let j = 0; j < 4; j++) {
        anchorJoints[j] = skinIndex.getComponent(i, j);
        anchorWeights[j] = skinWeight.getComponent(i, j);
      }
    }
    nrm.fromBufferAttribute(normal, i).normalize();
    root.addScaledVector(nrm, .00022);
    return sampleColour(uv.getX(i), uv.getY(i));
  }
  function addSection(tail, colour, shade, s, k, width) {
    for (const edge of [-1, 1]) {
      const i3 = vertex * 3, i4 = vertex * 4;
      q.copy(p).addScaledVector(widthAxis, edge * width).toArray(positions, i3);
      nrm.toArray(normals, i3);
      colours[i3] = colour[0] * shade; colours[i3 + 1] = colour[1] * shade; colours[i3 + 2] = colour[2] * shade;
      fibre[i4] = edge; fibre[i4 + 1] = s; fibre[i4 + 2] = (tail ? .55 : 1) * s * s; fibre[i4 + 3] = tail ? 1 : 0;
      for (let j = 0; j < 4; j++) {
        joints[i4 + j] = anchorJoints[j];
        weights[i4 + j] = anchorWeights[j];
      }
      vertex++;
    }
    if (k < SEGMENTS) {
      const a = vertex - 2;
      indices[index++] = a; indices[index++] = a + 1; indices[index++] = a + 2;
      indices[index++] = a + 1; indices[index++] = a + 3; indices[index++] = a + 2;
    }
  }
  // Building the strands can span many frames. Leave the camera and
  // playback responsive on the preview while the ribbons are prepared.
  let deadline = performance.now() + 12;
  for (const card of cards) {
    if (performance.now() > deadline) {
      await yieldToView();
      deadline = performance.now() + 12;
    }
    if (!isFlightVane(card)) continue;
    const tail = card.type === T.tail;
    const pairs = PAIRS[card.type];
    for (let pair = 0; pair < pairs; pair++) for (const side of [-1, 1]) {
      const rootV = .055 + .88 * (pair + .15 + .7 * random()) / pairs;
      const row = Math.round(rootV * (GUIDE_ROWS - 1));
      let nearest = row;
      while (card.strandAnchors[nearest] === undefined) nearest--;
      const anchor = card.strandAnchors[nearest];
      const colour = attach(anchor);
      const taper = Math.sin(Math.PI * (rootV * .9 + .035)) ** .72;
      const span = taper * (tail ? .43 : .37) * (.75 + .56 * random());
      const sweep = (tail ? .17 : .18) * (.75 + .43 * random()) * (1 - .65 * rootV);
      const halfWidth = (tail ? .000092 : .00010) * (.74 + .55 * random());
      const shade = .72 + .48 * random();
      const lift = (tail ? .00083 : .00065) * (.65 + random());
      tangent.copy(card.direction).multiplyScalar(sweep * card.length).addScaledVector(card.across, side * span * card.width);
      widthAxis.crossVectors(tangent, card.normal).normalize();
      pointOnVane(card, .5, rootV, p, q);
      delta.subVectors(root, p);
      for (let k = 0; k <= SEGMENTS; k++) {
        const s = k / SEGMENTS;
        pointOnVane(card, .5 + side * span * (1.3 * s - .3 * s * s), rootV + sweep * (s * s * .6 + s * .4), p, q);
        p.add(delta).addScaledVector(nrm, lift * s * s);
        addSection(tail, colour, shade, s, k, halfWidth * (1 - .92 * s));
      }
    }
  }
  // The narrow transition from dorsal to ventral surface is the actual
  // free rim of each vane. Fans progressively turn along the shaft as they
  // leave the web. Do not bridge the gap to an adjacent feather.
  for (const { i: anchor, tail } of edges) {
    const colour = attach(anchor);
    if (tail) {
      forward.copy(spines[skinIndex.getX(anchor)]);
    } else {
      const { angle } = wingCoordinates(root.x,root.y,root.z);
      forward.set(-Math.sin(angle),.6*Math.cos(angle),Math.sign(root.z)*.8*Math.cos(angle));
    }
    across.copy(nrm).addScaledVector(forward,-nrm.dot(forward)).normalize();
    const extent = (.65+.55*random())*(tail ? .008 : .007);
    const curl = random()-.5;
    for (let i = 0; i < EDGE_FIBRES; i++) {
      const fan = (i+random())/EDGE_FIBRES;
      const glide = extent*(.47+.52*fan);
      const width = .000082+.000070*random();
      const shade = .74+.46*random();
      const sweep = extent*(.085+.31*fan);
      widthAxis.copy(across).addScaledVector(forward,-.38).normalize();
      for (let k = 0; k <= SEGMENTS; k++) {
        const s = k / SEGMENTS;
        p.copy(root).addScaledVector(forward,glide*s*(.62+.38*s))
          .addScaledVector(across,sweep*s*(1.43-.43*s)+extent*curl*.26*s*s);
        addSection(tail,colour,shade,s,k,width*(1-.91*s));
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  for (const [name, data, size] of [
    ['position', positions, 3], ['normal', normals, 3], ['color', colours, 3],
    ['fibre', fibre, 4], ['skinIndex', joints, 4], ['skinWeight', weights, 4],
  ]) geometry.setAttribute(name, new THREE.BufferAttribute(data, size));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  return { geometry, counts };
}

// Bone displacement in model space, not elapsed-time noise. The skeleton still poses every
// vertex at the current time; only the free tips sample the damped backward displacement.
function boneTrail(mesh, mixer) {
  const { bones } = mesh.skeleton;
  const trunk = bones.find(bone => bone.name === 'Trunk_05');
  const stride = bones.length * 4;
  const poses = new Float32Array(stride * SAMPLES);
  const lag = new Float32Array(poses.length);
  const p = new THREE.Vector3(), origin = new THREE.Vector3(), inverse = new THREE.Matrix4();
  for (let t = 0; t < SAMPLES; t++) {
    mixer.setTime(t / HZ);
    mesh.updateWorldMatrix(true, false);
    mesh.skeleton.bones[0].updateWorldMatrix(true, true);
    inverse.copy(mesh.matrixWorld).invert();
    origin.setFromMatrixPosition(trunk.matrixWorld).applyMatrix4(inverse);
    for (const [i, bone] of bones.entries()) {
      p.setFromMatrixPosition(bone.matrixWorld).applyMatrix4(inverse).sub(origin).toArray(poses, t * stride + i * 4);
    }
  }
  mixer.setTime(0);
  for (let t = 0; t < SAMPLES; t++) {
    const before = (t + SAMPLES - TRAIL) % SAMPLES;
    for (let i = 0; i < stride; i += 4) {
      p.fromArray(poses, before * stride + i).sub(origin.fromArray(poses, t * stride + i));
      p.multiplyScalar(.045).clampLength(0, .0032).toArray(lag, t * stride + i);
    }
  }
  const texture = new THREE.DataTexture(lag, bones.length, SAMPLES, THREE.RGBAFormat, THREE.FloatType);
  texture.needsUpdate = true;
  return texture;
}

export async function buildFlightBarbs(source, proxy, mixer, cards, sampleColour, burning, bindTail, yieldToView) {
  const { geometry, counts } = await geometryFor(source, proxy, cards, sampleColour, bindTail, yieldToView);
  const lag = boneTrail(source, mixer);
  const phase = { value: 0 };
  const material = new THREE.MeshStandardMaterial({
    name: 'Flight barb ribbons', side: THREE.DoubleSide, vertexColors: true,
    roughness: .88, transparent: true, depthWrite: false, forceSinglePass: true,
  });
  material.onBeforeCompile = shader => {
    shader.uniforms.uFibreLag = { value: lag };
    shader.uniforms.uFibreFrame = phase;
    shader.uniforms.uFibreFire = burning;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
      attribute vec4 fibre;
      varying vec3 vFibre;
      uniform sampler2D uFibreLag;
      uniform float uFibreFrame;
      vec3 trail(int joint, int tick, int nextTick, float blend) {
        return mix(texelFetch(uFibreLag, ivec2(joint, tick), 0).xyz,
                   texelFetch(uFibreLag, ivec2(joint, nextTick), 0).xyz, blend);
      }`).replace('#include <skinning_vertex>', `#include <skinning_vertex>
      vFibre = fibre.xyw;
      int tick = int(uFibreFrame) % ${SAMPLES};
      int nextTick = (tick + 1) % ${SAMPLES};
      float blend = fract(uFibreFrame);
      vec3 drag = trail(int(skinIndex.x), tick, nextTick, blend) * skinWeight.x
                + trail(int(skinIndex.y), tick, nextTick, blend) * skinWeight.y
                + trail(int(skinIndex.z), tick, nextTick, blend) * skinWeight.z
                + trail(int(skinIndex.w), tick, nextTick, blend) * skinWeight.w;
      transformed += drag * fibre.z;
    `);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vFibre;
      uniform float uFibreFire;
    `).replace('#include <color_fragment>', `#include <color_fragment>
      float edges = 1.0 - smoothstep(.30, 1.0, abs(vFibre.x));
      float tip = 1.0 - smoothstep(.44, 1.0, vFibre.y);
      diffuseColor.a *= edges * tip * mix(.83, .87, vFibre.z);
    `).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      vec3 rootTint = diffuseColor.rgb;
      // Thin keratin reads in backlight without a clearcoat or an opaque flame-coloured edge.
      totalEmissiveRadiance += rootTint * mix(.11, .07, vFibre.z)
        + uFibreFire * (rootTint * vec3(.89, .36, .14) + vec3(.066,.012,.002));
      diffuseColor.rgb *= mix(1.0, .70, uFibreFire);
    `);
    // The pixel centre often lies outside these narrow triangles. Sample
    // the lit normal, colour and width together inside the covered area.
    shader.vertexShader = '#undef varying\n#define varying centroid out\n' + shader.vertexShader;
    shader.fragmentShader = '#undef varying\n#define varying centroid in\n' + shader.fragmentShader;
  };
  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.name = 'Skinned tail and wing barbs';
  mesh.bind(source.skeleton, source.bindMatrix);
  mesh.bindMode = source.bindMode;
  mesh.frustumCulled = false;
  return {
    mesh, counts, lag,
    setTime(seconds,pixelsPerMetre = Infinity) {
      phase.value = seconds * HZ;
      // Below ~0.14 px the web shader already integrates the vane.
      material.opacity = THREE.MathUtils.smoothstep(pixelsPerMetre,780,1680);
      geometry.setDrawRange(0,material.opacity === 0 ? 0 : Infinity);
    },
  };
}
