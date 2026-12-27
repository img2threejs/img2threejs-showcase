// The hammer head: a roaring white tiger. One carved surface (headform.js), inlaid black stripes,
// amber eyes, fangs in front of the striking block, and the amber crystal set into the forehead.
import * as THREE from 'three';
import { smin, smax, ell, cone, surfaceNets, gradient, project, raycast, occlusion } from './sdf.js';
import { headSDF, eyeFrame, gemFrame, lockCurves, gape, upperLip, lowerLip, blockRoom, earCup, lockAcross } from './headform.js';
import { X, Y, P } from './px.js';
import { fur, gold, ivoryTooth, noseLeather, amber } from './mat.js';
import { sweep, merge, surf } from './lib/geo.js';
import { V } from './lib/math.js';
import { U } from './lib/mats.js';
import { baked } from './bake.js';

const hyp = (x, y, z = 0) => Math.sqrt(x * x + y * y + z * z);

export const eyePoint = eyeFrame.c.clone();
export const GEM = { p: gemFrame.p.clone().addScaledVector(gemFrame.n, .02), n: gemFrame.n, t: gemFrame.t };

// ---------------------------------------------------------------- stripes
// Flank stripes are drawn in the side view as [px, py] points and a half-width in px, and run straight
// through the form, so no lock or ridge can break them.
const FLANK = [
  [[790, 29], [806, 42], [824, 50], 5], [[818, 31], [848, 43], [880, 58], [912, 73], 5.5], [[836, 53], [858, 68], [879, 80], 4.5],
  [[842, 68], [816, 92], [793, 124], [760, 150], [734, 151], 11], [[814, 98], [822, 111], [836, 111], 4.5],
  [[868, 97], [850, 107], [830, 111], [813, 95], 5.5],
  [[850, 112], [834, 131], [820, 148], [800, 163], [797, 188], [808, 205], 9.5],
  [[880, 171], [856, 176], [830, 192], 5.5],
  [[944, 246], [920, 239], [896, 238], 3.5], [[776, 46], [752, 72], [722, 74], 6], [[878, 76], [866, 71], [850, 74], 3.2],
];
// In the mane the black runs down the valley along the lower edge of each lock.
for (const [i, from, to, k] of [[1, .12, .8, .7], [2, .1, .85, .72], [3, .08, .86, .75], [4, .08, .86, .75], [5, .1, .82, .72], [6, .15, .75, .6]]) {
  const L = lockCurves()[i];
  const pts = Array.from({ length: 6 }, (_, j) => {
    const t = from + (to - from) * j / 5, p = L.curve.getPointAt(t), T = L.curve.getTangentAt(t);
    return [(p.x - T.y * L.width(t) * k) * 100 + 836, 470 - (p.y + T.x * L.width(t) * k) * 100];
  });
  FLANK.push([...pts, L.w * .24]);
}
const flank = FLANK.map(s => {
  const w = s.at(-1) * .0092, pts = s.slice(0, -1).map(([a, b]) => V(X(a), Y(b), 0));
  const c = new THREE.CatmullRomCurve3(pts, false, 'centripetal'), n = 24;
  const samples = Array.from({ length: n + 1 }, (_, i) => { const t = i / n, p = c.getPoint(t); return [p.x, p.y, w * Math.pow(Math.sin(Math.PI * (.035 + .93 * t)), .8) * (1.12 - .34 * t)]; });
  const box = new THREE.Box2();
  for (const [x, y] of samples) box.expandByPoint(new THREE.Vector2(x, y));
  return { samples, box: box.expandByScalar(.22) };
});
function flankAt(x, y) {
  let best = .12;
  for (const s of flank) {
    if (x < s.box.min.x || x > s.box.max.x || y < s.box.min.y || y > s.box.max.y) continue;
    for (let i = 0; i < s.samples.length - 1; i++) {
      const [ax, ay, wa] = s.samples[i], [bx, by, wb] = s.samples[i + 1], ex = bx - ax, ey = by - ay;
      const t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey)));
      const d = hyp(x - ax - ex * t, y - ay - ey * t) - wa - (wb - wa) * t;
      if (d < best) best = d;
    }
  }
  return best;
}
// Marks on the forehead, bridge and muzzle are laid on the surface itself.
function faceStripes() {
  const list = [], down = V(0, -1, 0), ahead = V(-1, 0, 0);
  const onTop = (px, z) => raycast(headSDF, V(X(px), 7, z), down) ?? project(headSDF, V(X(px), Y(50), z));
  const onFace = (py, z) => raycast(headSDF, V(5, Y(py), z), ahead) ?? project(headSDF, V(X(860), Y(py), z));
  const onSide = (px, py) => raycast(headSDF, P(px, py, 2.4), V(0, 0, -1)) ?? project(headSDF, P(px, py, .45));
  const along = (pts, place, w, n = 26) => {
    const c = new THREE.CatmullRomCurve3(pts.map(([a, b]) => V(a, b, 0)), false, 'centripetal');
    list.push(Array.from({ length: n + 1 }, (_, i) => { const t = i / n, p = c.getPoint(t); return [place(p.x, p.y), w * Math.pow(Math.sin(Math.PI * (.05 + .9 * t)), .75) * (1.2 - .55 * t)]; }));
  };
  // The crown bars of the "king" mark, as (px along, z).
  along([[868, .02], [860, .22], [838, .46]], onTop, .044); along([[842, .02], [836, .3], [808, .66]], onTop, .052);
  along([[812, .02], [806, .34], [780, .70]], onTop, .048); along([[866, .0], [830, .01], [790, .0]], onTop, .030);
  along([[898, .17], [906, .24], [916, .31]], onTop, .022, 12); along([[916, .12], [924, .19], [934, .23]], onTop, .018, 12);
  // Above the brows and down the outer face.
  along([[56, .24], [50, .40], [46, .56]], onFace, .034); along([[200, .90], [212, .80], [224, .70]], onFace, .030);
  for (const [px, py] of [[944, 108], [955, 113], [937, 119], [950, 123], [927, 112], [933, 126], [961, 120]]) list.push([[onSide(px, py), .017]]);
  along([[926, 92], [910, 80], [890, 73], [866, 70], [846, 74]], onSide, .034, 16);
  // Tear line from the inner corner of the eye down beside the nose.
  along([[912, 93], [921, 101], [936, 103], [950, 98]], onSide, .028, 14);
  return list.map(samples => {
    const box3 = new THREE.Box3();
    for (const [p] of samples) box3.expandByPoint(p);
    return { samples, c: box3.getCenter(V()), r: box3.getSize(V()).length() / 2 + .2 };
  });
}
// Capsule chains, so a stripe has no scalloped edge. Mirrored across z.
export function stripeAt(stripes, x, y, z) {
  const a = Math.abs(z);
  let best = .12;
  for (const s of stripes) {
    const ex = x - s.c.x, ey = y - s.c.y, ez = a - s.c.z, reach = s.r + best;
    if (reach < 0 || ex * ex + ey * ey + ez * ez > reach * reach) continue;
    for (let i = 0; i < Math.max(1, s.samples.length - 1); i++) {
      const [p, wp] = s.samples[i], [q, wq] = s.samples[Math.min(i + 1, s.samples.length - 1)];
      const bx = q.x - p.x, by = q.y - p.y, bz = q.z - p.z, l = bx * bx + by * by + bz * bz;
      const t = l > 1e-9 ? Math.max(0, Math.min(1, ((x - p.x) * bx + (y - p.y) * by + (a - p.z) * bz) / l)) : 0;
      const d = hyp(x - p.x - bx * t, y - p.y - by * t, a - p.z - bz * t) - (wp + (wq - wp) * t);
      if (d < best) best = d;
    }
  }
  return best;
}

// ---------------------------------------------------------------- the carved surface
// sdf: the surface to colour (the spirit wears a head with no block in its mouth)
export function baseMesh(h, sdf = headSDF) {
  const g = surfaceNets(sdf, [X(700), Y(318), -1.5], [X(992), Y(0), 1.5], h);
  const p = g.attributes.position, nor = g.attributes.normal, data = new Float32Array(p.count * 4), v = V(), n = V();
  const marks = faceStripes();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); n.fromBufferAttribute(nor, i);
    const a = Math.abs(v.z);
    // flank stripes fade out where the form (not each carved ridge) turns to the front or top
    let sd = flankAt(v.x, v.y) + Math.max(0, .3 - a) * .5;
    if (sd < .03) sd += Math.max(0, .34 - Math.abs(gradient(sdf, v, .14).z)) * .3;
    sd = Math.min(sd, stripeAt(marks, v.x, v.y, v.z));
    if (a > .35 && v.x < X(810)) sd = Math.min(sd, earCup(v.x, v.y, v.z) - .015);
    const g2 = gape(v.x, v.y), lip = Math.min(upperLip(v.x, v.y, a), lowerLip(v.x, v.y, a)), room = sdf === headSDF ? blockRoom(v.x, v.y, v.z) : 9;
    let mouth = 0;
    if (v.x > X(876) && a < 1) {
      if ((g2 < .03 && lip > .012) || (room < .035 && lip > .012)) mouth = 1;
      else sd = Math.min(sd, Math.max(lip - .022, g2 - .022)); // black lip margin
    }
    // inked skin around the nose leather, running down the split of the lip
    sd = Math.min(sd, v.x > X(950) && v.y < Y(100) && v.y > Y(136) ? a - .016 : 9);
    data[i * 4] = sd; data[i * 4 + 1] = mouth; data[i * 4 + 2] = a > .28 && v.x < X(930) && !mouth ? lockAcross(v.x, v.y) : -1;
    data[i * 4 + 3] = occlusion(sdf, v, n, .07) * (mouth ? .45 : 1);
  }
  g.setAttribute('aData', new THREE.BufferAttribute(data, 4));
  return g;
}

// ---------------------------------------------------------------- features
function fang(pts, r) {
  return sweep(pts, { n: 28, m: 18, a: t => r * Math.pow(Math.max(0, 1 - t), .68) + .003, b: t => r * .82 * Math.pow(Math.max(0, 1 - t), .68) + .003 });
}
// The four fangs seen from the front: the canines again, shorter and close to the middle of the maw, so
// that from the side they hide behind the outer pair.
export function innerCanines(z = .2) {
  const list = [];
  for (const s of [1, -1]) {
    const q = (px, py) => P(px, py, s * z);
    list.push(fang([q(934, 136), q(942, 148), q(942, 159), q(935, 170)], .082));
    list.push(fang([q(933, 232), q(942, 220), q(942, 210), q(936, 201)], .068));
  }
  return merge(list);
}
export function teeth() {
  const list = [];
  for (const s of [1, -1]) {
    const q = (px, py, z) => P(px, py, s * z);
    // canines: thick at the root, only gently hooked
    list.push(fang([q(934, 132, .40), q(942, 146, .50), q(942, 162, .53), q(933, 179, .51)], .128));
    list.push(fang([q(933, 238, .37), q(942, 222, .46), q(942, 207, .485), q(934, 191, .465)], .108));
    for (const [px, py, l, r, z] of [[919, 143, 17, .05, .52], [906, 152, 18, .052, .53], [897, 166, 14, .04, .52], [955, 138, 12, .036, .42], [968, 134, 11, .032, .24]])
      list.push(fang([q(px, py - 8, z), q(px + 1.5, py + l * .5, z), q(px - 3, py + l, z - .02)], r));
    for (const [px, py, l, r, z] of [[916, 222, 20, .052, .46], [903, 211, 16, .044, .48], [941, 237, 11, .038, .24], [949, 240, 9, .03, .08]])
      list.push(fang([q(px, py + 9, z), q(px + 1.5, py - l * .5, z), q(px - 3, py - l, z - .02)], r));
  }
  return merge(list);
}
function nose() {
  const f = (x, y, z) => {
    const a = Math.abs(z);
    let d = cone(x, y, a, [X(970), Y(95), 0], [X(962), Y(93), .17], .11, .08);
    d = smin(d, cone(x, y, a, [X(964), Y(95), .15], [X(977), Y(108), .02], .072, .05), .09);
    d = smin(d, cone(x, y, z, [X(975), Y(97), 0], [X(978), Y(108), 0], .105, .055), .06);
    // nostrils: comma-shaped hollows under the wings
    d = smax(d, -cone(x, y, a, [X(982), Y(101), .075], [X(969), Y(95), .23], .046, .02), .016);
    d = smax(d, -cone(x, y, z, [X(986), Y(100), 0], [X(980), Y(113), 0], .008, .008), .012);
    return d;
  };
  return surfaceNets(f, [X(936), Y(128), -.46], [X(1010), Y(64), .46], .011);
}
// Narrow slanted eyes: an almond dome sunk under the brow, with black lids.
function eyes(group) {
  const E = eyeFrame, lids = [];
  const mat = new THREE.ShaderMaterial({
    uniforms: { uHeat: U.uHeat, uEyes: U.uEyes },
    side: THREE.DoubleSide,
    vertexShader: 'varying vec2 q;void main(){q=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `uniform float uHeat,uEyes;varying vec2 q;
      void main(){vec2 p=vec2(q.x*2.-1.,q.y*2.-1.);
        float r=length(vec2((p.x+.08)*1.5,p.y));
        vec3 col=mix(vec3(1.0,.72,.06),vec3(.86,.20,.0),smoothstep(.15,1.05,r))*1.7;
        col*=1.-.55*smoothstep(.35,1.,p.y);col*=.22+.78*smoothstep(.07,.2,length(vec2(p.x*2.6+.2,p.y*.9)));
        col+=vec3(1.)*smoothstep(.16,.06,length(vec2((p.x-.14)*1.8,p.y-.28)))*1.2;
        gl_FragColor=vec4(col*(1.+uHeat*2.6)*uEyes,1.);}`,
  });
  const half = E.len / 2;
  const height = (up, u) => (up > 0 ? .082 : .054) * Math.pow(Math.max(0, 1 - u * u), up > 0 ? .62 : .8) - .012 * u * (up > 0 ? 1 : 0);
  for (const s of [1, -1]) {
    const mz = v => (v.z *= s, v);
    const at = (u, v, lift) => mz(E.c.clone().addScaledVector(E.along, u).addScaledVector(E.up, v).addScaledVector(E.n, lift));
    const dome = surf(32, 16, (a, b) => {
      const u = a * 2 - 1, lo = -height(-1, u), hi = height(1, u), v = lo + (hi - lo) * b;
      return at(u * half, v, -.035 + .045 * (1 - u * u) * (1 - (b * 2 - 1) ** 2)).toArray();
    });
    group.add(new THREE.Mesh(dome, mat));
    for (const up of [1, -1]) {
      const pts = Array.from({ length: 11 }, (_, i) => { const u = i / 5 - 1; return at(u * half * 1.04, up * height(up, u), up > 0 ? .006 : -.008); });
      lids.push(sweep(pts, { n: 40, m: 10, a: t => .006 + (up > 0 ? .019 : .009) * Math.sin(Math.PI * t) }));
    }
    // inner duct drawing down towards the nose
    lids.push(sweep([at(-half * .92, .004, .0), at(-half * 1.2, -.028, .0), at(-half * 1.38, -.066, -.012)], { n: 14, m: 8, a: t => .016 * (1 - t) + .003 }));
  }
  group.add(new THREE.Mesh(merge(lids), new THREE.MeshPhysicalMaterial({ color: 0x0b0a0c, roughness: .4, clearcoat: .5 })));
}
// Gold whiskers lying back along the cheek.
function whiskers() {
  const list = [], paths = [
    [[936, 105], [906, 98], [868, 97], [824, 108]], [[934, 112], [902, 112], [866, 118], [826, 134]],
    [[932, 120], [906, 124], [882, 134], [854, 142]], [[930, 127], [910, 134], [886, 146], [858, 164]],
  ];
  for (const s of [1, -1]) for (const [k, path] of paths.entries()) {
    const pts = path.map(([px, py], i) => {
      const hit = raycast(headSDF, P(px, py, 2.4 * s), V(0, 0, -s));
      return P(px, py, s * (Math.abs(hit?.z ?? .7) + .008 + i * (.022 + k * .004)));
    });
    list.push(sweep(pts, { n: 44, m: 8, a: t => .015 * (1 - t) + .0035 }));
  }
  return merge(list);
}
// Amber cabochon sunk into the forehead, held by a flat scrollwork mount that hugs the skull.
function mountGeometry() {
  const { p, n, t } = gemFrame, side = V(0, 0, 1);
  const onHead = (u, v, lift = .008) => project(headSDF, p.clone().addScaledVector(t, u).addScaledVector(side, v).addScaledVector(n, .09), lift);
  const oval = (ru, rv, lift) => Array.from({ length: 36 }, (_, i) => { const a = i / 36 * Math.PI * 2; return onHead(Math.cos(a) * ru, Math.sin(a) * rv, lift); });
  // the flange: a thin gold band lying on the bone
  const inner = oval(.235, .185, .045), outer = oval(.33, .26, .014);
  const band = surf(36, 1, (a, b) => { const i = Math.round(a * 36) % 36; return inner[i].clone().lerp(outer[i], b).toArray(); }, { closed: true });
  const parts = [band, sweep(inner, { n: 96, m: 10, a: .024, closed: true }), sweep(outer, { n: 96, m: 8, a: .012, closed: true })];
  // every curl ends in a bead, so no tube is left open
  const scroll = (pts, r0 = .022) => {
    const path = pts.map(([u, v]) => onHead(u, v, .012)), end = path[path.length - 1];
    parts.push(sweep(path, { n: 40, m: 8, a: a => r0 * (1 - .65 * a) + .002 }), new THREE.SphereGeometry(r0 * .72, 14, 10).translate(end.x, end.y, end.z), new THREE.SphereGeometry(r0 * 1.02, 14, 10).translate(path[0].x, path[0].y, path[0].z));
  };
  for (const s of [1, -1]) {
    scroll([[-.02, s * .23], [.05, s * .31], [.15, s * .33], [.21, s * .28], [.17, s * .23], [.13, s * .26]]);
    scroll([[-.04, s * .23], [-.13, s * .31], [-.23, s * .30], [-.27, s * .23], [-.21, s * .20], [-.18, s * .24]]);
    scroll([[.27, s * .10], [.36, s * .12], [.42, s * .08], [.40, s * .03], [.36, s * .055]], .019);
    scroll([[-.29, s * .09], [-.39, s * .13], [-.47, s * .08], [-.45, s * .02], [-.40, s * .05]], .019);
  }
  scroll([[.29, 0], [.38, 0], [.49, 0]], .028); scroll([[-.30, 0], [-.44, 0], [-.56, 0]], .024);
  return merge(parts);
}
function crystal(group) {
  const { p, n, t } = gemFrame;
  const stone = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2), amber(.55));
  stone.scale.set(.215, .15, .165); stone.position.copy(p).addScaledVector(n, .025);
  stone.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(t, n, V().crossVectors(t, n)));
  const m = gold(); m.side = THREE.DoubleSide;
  group.add(stone, new THREE.Mesh(baked('mount', mountGeometry), m));
  return stone;
}

export function createHead({ h = .0225 } = {}) {
  const group = new THREE.Group(); group.name = 'head';
  const base = new THREE.Mesh(baked('head', () => baseMesh(h)), fur({ smooth: true })); group.add(base);
  eyes(group);
  const teethMesh = new THREE.Mesh(teeth(), ivoryTooth()); group.add(teethMesh);
  const noseMesh = new THREE.Mesh(baked('nose', nose), noseLeather()), whiskerMesh = new THREE.Mesh(baked('whiskers', whiskers), gold({ rough: .34 }));
  noseMesh.position.y = .022;
  group.add(noseMesh, whiskerMesh);
  const stone = crystal(group);
  return { group, base, teethMesh, stone, nose: noseMesh, whiskers: whiskerMesh };
}
