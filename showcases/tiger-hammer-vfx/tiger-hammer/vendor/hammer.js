// Everything below and around the head: striking block, claw spikes, shaft, grip, cord and jade ring, paw pommel.
import * as THREE from 'three';
import { smin, smax, ell, cone, surfaceNets, raycast, project, occlusion } from './sdf.js';
import { X, Y, P } from './px.js';
import { fur, gold, iron, leather, ivoryTooth, amber, jadeMat, CHARGE } from './mat.js';
export { CHARGE };
import { patch } from './lib/mats.js';
import { surf, sweep, merge, extrude, rivet } from './lib/geo.js';
import { V, PI, TAU, ss } from './lib/math.js';
import { stripeAt } from './head.js';
import { BLOCK } from './block.js';
import { baked } from './bake.js';

const mesh = (g, m, parent) => { const o = new THREE.Mesh(g, m); parent.add(o); return o; };

function liveGold(chase = 0, rough = .42, scroll = 0) {
  const m = gold({ chase, rough, scroll });
  const before = m.onBeforeCompile;
  m.onBeforeCompile = s => {
    before(s);
    Object.assign(s.uniforms, CHARGE);
    s.fragmentShader = s.fragmentShader.replace('void main() {', 'uniform float uFront,uCharge;\nvoid main() {')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {float below=1.-smoothstep(uFront-.1,uFront+.1,vObj.y);float band=exp(-abs(vObj.y-uFront)*5.);totalEmissiveRadiance+=vec3(1.25,.66,.12)*uCharge*(below*.3+band*2.1)*(.35+.65*smoothstep(.35,.65,fb(vObj*9.+vec3(0.,-uTime*3.,0.))));}`);
  };
  m.customProgramCacheKey = () => 'live' + chase + ':' + rough + ':' + scroll;
  return m;
}

// Lathe around Y from [r, py] pairs listed top to bottom; every segment keeps its own normals so rims stay crisp.
function turned(profile, seg = 72) {
  const pts = profile.map(([r, py]) => [r, Y(py)]).reverse();
  return merge(pts.slice(1).map((p, i) => {
    const q = pts[i];
    return new THREE.LatheGeometry([new THREE.Vector2(q[0], q[1]), new THREE.Vector2(p[0], p[1])], seg);
  }));
}
const bandRing = (r, y0, y1) => turned([[r - .09, y0], [r - .02, y0 + 1], [r, y0 + 4], [r - .012, y0 + 6.5], [r - .045, y0 + 8], [r - .045, y1 - 8], [r - .012, y1 - 6.5], [r, y1 - 4], [r - .02, y1 - 1], [r - .09, y1]]);

// Two raised strands crossing round a band: the knotwork on the gold.
function knot(py, r, h, waves, t = .014) {
  return [0, 1].map(k => sweep(Array.from({ length: waves * 12 }, (_, i) => {
    const a = i / (waves * 12) * TAU, w = Math.sin(a * waves / 2 + k * PI), k2 = r + .006 * Math.cos(a * waves + k * PI);
    return V(Math.sin(a) * k2, Y(py) + w * h, Math.cos(a) * k2);
  }), { n: waves * 24, m: 8, a: t, closed: true, side: V(0, 1, 0) }));
}

// ---------------------------------------------------------------- striking block
function blockGeo() {
  const { x0, x1, y0, y1, hz, step, seatY0, seatY1, seatZ } = BLOCK;
  const oct = (s, c, lo = y0, hi = y1, wide = hz) => {
    const cy = (lo + hi) / 2, a = (hi - lo) / 2 - s, b = wide - s;
    return [[a - c, b], [a, b - c], [a, -b + c], [a - c, -b], [-a + c, -b], [-a, -b + c], [-a, b - c], [-a + c, b]].map(([y, z]) => [cy + y, z]);
  };
  const seat = oct(0, .05, seatY0, seatY1, seatZ);
  const rings = [[x0, seat], [step - .02, seat], [step, oct(.035, .045)], [step + .035, oct(0, .055)], [x1 - .2, oct(0, .055)], [x1 - .175, oct(-.022, .06)], [x1 - .13, oct(-.022, .06)], [x1 - .12, oct(0, .06)], [x1, oct(.12, .05)]];
  const tri = [];
  const q = (x, p) => [x, p[0], p[1]];
  for (let r = 0; r < rings.length - 1; r++) {
    const [xa, A] = rings[r], [xb, B] = rings[r + 1];
    for (let i = 0; i < 8; i++) { const j = (i + 1) % 8; tri.push(q(xa, A[i]), q(xb, B[i]), q(xa, A[j]), q(xa, A[j]), q(xb, B[i]), q(xb, B[j])); }
  }
  for (const [x, R, flip] of [[x1, rings.at(-1)[1], false], [x0, rings[0][1], true]])
    for (let i = 1; i < 7; i++) { const t = [q(x, R[0]), q(x, R[i + 1]), q(x, R[i])]; if (flip) t.reverse(); tri.push(...t); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(tri.flat(), 3));
  g.computeVertexNormals();
  const p = g.attributes.position;
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(p.count * 2), 2));
  return g;
}
function shapeFrom(pts) { const s = new THREE.Shape(); pts.forEach(([x, y], i) => i ? s.lineTo(x, y) : s.moveTo(x, y)); return s; }
function frame(x0, x1, y0, y1, w) {
  const s = shapeFrom([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
  s.holes.push(shapeFrom([[x0 + w, y0 + w], [x0 + w, y1 - w], [x1 - w, y1 - w], [x1 - w, y0 + w]]));
  return extrude(s, .05, .012, 2);
}
const curl = (cx, cy, r, turns, dir, z) => Array.from({ length: 22 }, (_, i) => { const t = i / 21, a = dir + t * turns * TAU, k = r * (1 - .75 * t); return V(cx + Math.cos(a) * k, cy + Math.sin(a) * k, z); });
const BOLT = [[1058, 132], [1012, 176], [1032, 178], [996, 212], [1056, 170], [1036, 167], [1074, 134]].map(([a, b]) => [X(a), Y(b)]);
function inlay() {
  const side = [];
  // One frame to the eye from the side: its mouth end is laid on the narrower seat, the rest on the full face.
  const half = (from, to) => extrude(shapeFrom([[X(to), Y(219)], [X(from), Y(219)], [X(from), Y(127)], [X(to), Y(127)], [X(to), Y(127) - .045],
    [X(from) + (from < to ? .045 : -.045), Y(127) - .045], [X(from) + (from < to ? .045 : -.045), Y(219) + .045], [X(to), Y(219) + .045]]), .05, .012, 2);
  side.push(half(1096, 982));
  const seat = [half(953, 983)];
  side.push(extrude(shapeFrom(BOLT), .06, .016, 2));
  const wire = (pts, r = .023) => sweep(pts.map(([a, b]) => V(X(a < 1030 ? a + 38 : a + 6), Y(b), 0)), { n: 40, m: 8, a: t => r * (.45 + .8 * Math.sin(Math.PI * t)) });
  side.push(wire([[948, 168], [962, 154], [974, 160], [990, 146], [1004, 150], [1018, 140]]));
  side.push(wire([[954, 194], [970, 184], [980, 192], [996, 180], [1012, 186]]));
  side.push(wire([[1036, 200], [1050, 190], [1060, 196], [1072, 184], [1082, 188]]));
  for (const [px, py, d] of [[1080, 136, 0], [1080, 206, PI], [1008, 206, PI]]) side.push(sweep(curl(X(px), Y(py), .08, 1.35, d, 0), { n: 40, m: 8, a: .02 }));
  const one = merge(side), inner = merge(seat), list = [one.clone().translate(0, 0, BLOCK.hz), one.clone().translate(0, 0, -BLOCK.hz),
    inner.clone().translate(0, 0, BLOCK.seatZ), inner.clone().translate(0, 0, -BLOCK.seatZ)];
  // The striking face: a squared frame and a bolt, built flat then turned to face +x.
  const cy = (BLOCK.y0 + BLOCK.y1) / 2;
  const face = merge([frame(-.29, .29, -.45, .45, .045), extrude(shapeFrom([[.1, .3], [-.19, -.04], [-.04, -.04], [-.14, -.32], [.2, .07], [.04, .07], [.19, .3]]), .06, .016, 2)]);
  face.rotateY(PI / 2); face.translate(BLOCK.x1, cy, 0); list.push(face);
  // Top and underside bands.
  for (const s of [1, -1]) { const f = frame(X(992), X(1096), -.29, .29, .03); f.rotateX(-PI / 2 * s); f.translate(0, s > 0 ? BLOCK.y1 : BLOCK.y0, 0); list.push(f); }
  return merge(list);
}

function blockIron() {
  const m = iron({ veins: .5, dent: .8, color: 0x5e5e66 }), B = BLOCK, before = m.onBeforeCompile;
  const cy = (B.y0 + B.y1) / 2, a = (B.y1 - B.y0) / 2, n = v => v.toFixed(4);
  m.onBeforeCompile = s => {
    before(s);
    s.fragmentShader = s.fragmentShader.replace('#include <lights_physical_fragment>', `{
      vec3 p=vObj;float wide=p.x<${n(B.step)}?${n(B.seatZ)}:${n(B.hz)};
      float ey=abs(abs(p.y-${n(cy)})-${n(a)}),ez=abs(abs(p.z)-wide),ex=min(abs(p.x-${n(B.x1)}),abs(p.x-${n(B.step)}));
      // near an edge means near two faces at once
      float e=min(max(ey,ez),min(max(ex,ey),max(ex,ez)));
      float bite=e-fb(p*13.)*.11-vn(p*41.)*.03+.035;
      float chip=1.-smoothstep(.0,.018,bite),worn=1.-smoothstep(.02,.07,bite);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.36,.27,.17)*(.6+.8*fb(p*23.)),max(chip,worn*.3));
      roughnessFactor=mix(roughnessFactor,.28,chip);
      // the panel the gold is laid into lies below the face, with its own shadowed lip
      float side=step(.9,abs(normalize(vObjN).z));
      vec2 q=vec2(p.x-${n((X(982) + X(1096)) / 2)},p.y-${n((Y(127) + Y(219)) / 2)});
      vec2 d=abs(q)-vec2(${n((X(1096) - X(982)) / 2 - .05)},${n((Y(127) - Y(219)) / 2 - .05)});
      float in_=max(d.x,d.y);float sunk=side*(1.-smoothstep(-.004,.004,in_));
      float lip=side*(1.-smoothstep(.0,.045,abs(in_+.02)))*sunk;
      diffuseColor.rgb*=1.-.42*sunk-.4*lip;roughnessFactor=mix(roughnessFactor,.62,sunk);
      normal=bump(normal,-sunk*.022-chip*.012+sunk*fb(p*19.)*.004,1.);}
      #include <lights_physical_fragment>`);
  };
  m.customProgramCacheKey = () => 'block';
  return m;
}

// ---------------------------------------------------------------- claw spikes
const CLAWS = [
  { py: 82, path: [[724, 82], [686, 80], [638, 83], [592, 95], [547, 121]], h: [25, 25, 20, 13, 0] },
  { py: 148, path: [[724, 147], [686, 145], [638, 146], [589, 160], [545, 186]], h: [27, 27, 23, 15, 0] },
  { py: 208, path: [[724, 207], [686, 207], [642, 209], [599, 217], [555, 239]], h: [25, 25, 20, 13, 0] },
];
function claws(group) {
  const blades = [], sleeves = [], trim = [];
  for (const c of CLAWS) {
    const pts = c.path.map(([a, b]) => P(a, b));
    const half = t => { const x = t * (c.h.length - 1), i = Math.min(c.h.length - 2, x | 0), f = x - i; return Math.max(.004, (c.h[i] + (c.h[i + 1] - c.h[i]) * f) / 100); };
    blades.push(sweep(pts, { n: 90, m: 40, a: half, b: t => half(t) * .8, exp: 1.55,
      mod: (v, u) => {
        const spine = Math.pow(Math.max(0, -Math.cos(u * TAU)), 10), flank = Math.pow(Math.abs(Math.sin(u * TAU)), 40), body = 1 - ss(.7, .95, v);
        const nick = Math.pow(Math.max(0, Math.sin(v * 41 + Math.sin(v * 13 + c.py) * 3.2)), 14) * (.5 + .5 * Math.sin(v * 17 + c.py * .7));
        return .026 * flank * body - .05 * nick * spine * body + .006 * Math.sin(v * 23 + u * 31) * body * (1 - flank);
      } }));
    // Gold sleeve whose leading edge comes to a point on both flanks.
    const cy = Y(c.py), ry = .315, rz = .27;
    const edge = u => X(694) - .24 * Math.max(0, 1 - Math.acos(Math.min(1, Math.abs(Math.sin(u * TAU)))) / .95);
    const shell = (u, v) => {
      const x = edge(u) + (X(724) - edge(u)) * v, k = .93 + .07 * ss(0, .06, v) + .045 * (Math.exp(-(((v - .16) / .035) ** 2)) + Math.exp(-(((v - .9) / .045) ** 2)));
      const s = Math.sin(u * TAU), q = Math.cos(u * TAU), e = x2 => Math.sign(x2) * Math.pow(Math.abs(x2), .5);
      return [x, cy + e(q) * ry * k, e(s) * rz * k];
    };
    sleeves.push(surf(64, 24, shell, { closed: true, flip: false }));
    for (const v of [.02, .985]) trim.push(sweep(Array.from({ length: 40 }, (_, i) => V(...shell(i / 40, v))), { n: 120, m: 8, a: .019, closed: true, side: V(1, 0, 0) }));
    for (const s of [1, -1]) {
      const r = rivet(.068); if (s < 0) r.rotateY(PI); r.translate(X(702), cy, s * (rz * 1.0)); trim.push(r);
    }
  }
  mesh(merge(blades), iron({ veins: .15, dent: .7, color: 0x6e717c }), group);
  const sm = gold({ scroll: .3 }); sm.side = THREE.DoubleSide;
  mesh(merge(sleeves), sm, group);
  mesh(merge(trim), gold({ rough: .36 }), group);
  // The mounting plate the three spikes grow from, half buried in the ruff.
  const plate = new THREE.Shape();
  const w = .31, y0 = Y(238), y1 = Y(52), r = .2;
  plate.moveTo(-w + r, y0); plate.lineTo(w - r, y0); plate.quadraticCurveTo(w, y0, w, y0 + r); plate.lineTo(w, y1 - r); plate.quadraticCurveTo(w, y1, w - r, y1);
  plate.lineTo(-w + r, y1); plate.quadraticCurveTo(-w, y1, -w, y1 - r); plate.lineTo(-w, y0 + r); plate.quadraticCurveTo(-w, y0, -w + r, y0);
  const pg = extrude(plate, .42, .06, 3); pg.rotateY(PI / 2); pg.translate(X(740), 0, 0);
  mesh(pg, iron({ veins: .5, dent: .4 }), group);
  const studs = [];
  for (const py of [62, 115, 178, 228]) for (const s of [1, -1]) { const g = rivet(.05); g.rotateY(-PI / 2); g.translate(X(719), Y(py), s * .2); studs.push(g); }
  mesh(merge(studs), gold(), group);
}

// ---------------------------------------------------------------- shaft
function weave(py0, py1, r) {
  const K = 8, y0 = Y(py1), len = Y(py0) - Y(py1), f = K / (TAU * r) * .92;
  const col = [];
  // a strap: flat across, with a shallow seam down its middle and soft shoulders
  const strap = x => Math.pow(Math.max(0, Math.min(1, Math.min(x, 1 - x) / .16)), .6) - .16 * Math.exp(-(((x - .5) / .06) ** 2));
  const h = (u, y) => {
    const p = u * K + y * f, q = u * K - y * f, i = Math.floor(p), j = Math.floor(q), turn = (((i + j) % 4) + 4) % 4;
    const over = turn < 2, run = over ? turn + (q - j) : turn - 2 + (p - i), across = over ? p - i : q - j;
    // it dives where it passes under
    const dive = ss(0, .42, run) * (1 - ss(1.58, 2, run));
    return strap(across) * (.42 + .58 * dive);
  };
  const g = surf(360, Math.round(len * 190), (u, v) => {
    const y = y0 + len * v, k = r - .022 + .036 * h(u, y);
    return [Math.sin(u * TAU) * k, y, Math.cos(u * TAU) * k];
  }, { closed: true });
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const c = .22 + 1.05 * Math.max(0, Math.min(1, (Math.hypot(p.getX(i), p.getZ(i)) - r + .022) / .036)); col.push(c, c, c); }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  // surf winds for a sheet; flip if it faces inwards.
  const n = g.attributes.normal;
  if (n.getX(0) * p.getX(0) + n.getZ(0) * p.getZ(0) < 0) {
    const I = g.index.array; for (let i = 0; i < I.length; i += 3) { const t = I[i + 1]; I[i + 1] = I[i + 2]; I[i + 2] = t; }
    g.computeVertexNormals();
  }
  return g;
}
function shaft(group) {
  const steel = iron({ veins: .12, dent: .3, color: 0x434650 });
  mesh(turned([[.228, 318], [.232, 512]]), steel, group);
  const wires = [];
  const y0 = Y(512), y1 = Y(318), pitch = .98;
  for (const ph of [0, PI]) {
    const pts = Array.from({ length: 80 }, (_, i) => { const y = y0 + (y1 - y0) * i / 79, a = y / pitch * TAU + ph; return V(Math.sin(a) * .236, y, Math.cos(a) * .236); });
    wires.push(sweep(pts, { n: 160, m: 10, a: .022, side: V(0, 1, 0) }));
  }
  mesh(merge(wires), liveGold(), group);
  // Head collar: two engraved tiers.
  mesh(merge([
    turned([[.34, 254], [.40, 260], [.435, 263], [.445, 268], [.43, 272], [.405, 274], [.405, 292], [.43, 294], [.445, 298], [.435, 301], [.31, 302]]),
    turned([[.31, 301], [.345, 304], [.35, 308], [.33, 310], [.33, 316], [.35, 318], [.34, 322], [.23, 325]]),
  ]), liveGold(0, .4, .42), group);
  const beads = [];
  for (const [py, r, n, s] of [[313, .336, 30, .016]]) for (let i = 0; i < n; i++) {
    const a = i / n * TAU; beads.push(new THREE.SphereGeometry(s, 10, 8).translate(Math.sin(a) * r, Y(py), Math.cos(a) * r));
  }
  mesh(merge(beads), liveGold(), group);
  mesh(merge([bandRing(.315, 509, 536), bandRing(.33, 616, 644), bandRing(.33, 741, 769)]), liveGold(0, .4, .32), group);
  mesh(merge([...knot(283, .41, .062, 14, .018), ...knot(522.5, .275, .045, 12), ...knot(630, .29, .045, 12), ...knot(755, .29, .045, 12)]), liveGold(), group);
  const lips = [];
  for (const [r, a, b] of [[.305, 509, 536], [.32, 616, 644], [.32, 741, 769]]) for (const py of [a + 4, b - 4]) lips.push(new THREE.TorusGeometry(r, .018, 10, 80).rotateX(PI / 2).translate(0, Y(py), 0));
  mesh(merge(lips), liveGold(), group);
  const lm = leather(); lm.vertexColors = true;
  mesh(merge2([weave(534, 618, .268), weave(642, 743, .268)]), lm, group);
}
function merge2(list) {
  const g = new THREE.BufferGeometry(), count = list.reduce((n, q) => n + q.attributes.position.count, 0);
  for (const [name, size] of [['position', 3], ['normal', 3], ['color', 3], ['uv', 2]]) {
    const all = new Float32Array(count * size);
    list.reduce((at, q) => { all.set(q.attributes[name].array, at); return at + q.attributes[name].array.length; }, 0);
    g.setAttribute(name, new THREE.BufferAttribute(all, size));
  }
  const I = new Uint32Array(list.reduce((n, q) => n + q.index.count, 0));
  let at = 0, base = 0;
  for (const q of list) { for (const k of q.index.array) I[at++] = k + base; base += q.attributes.position.count; }
  g.setIndex(new THREE.BufferAttribute(I, 1)); return g;
}

// ---------------------------------------------------------------- cord and jade ring
// fixed: the hammer itself, which keeps the stub the cord's ring is mounted on
function cord(group, ring, fixed) {
  const strands = [], g1 = gold();
  const braid = (from, to, turns) => {
    for (let k = 0; k < 3; k++) {
      const pts = Array.from({ length: 40 }, (_, i) => { const t = i / 39, a = t * turns * TAU + k * TAU / 3; return from.clone().lerp(to, t).add(V(Math.cos(a) * .038, 0, Math.sin(a) * .038)); });
      strands.push(sweep(pts, { n: 80, m: 10, a: .04, side: V(0, 0, 1) }));
    }
  };
  braid(P(903, 298), P(904, 362), 3.2); braid(P(904, 374), P(905, 401), 1.4);
  strands.push(new THREE.TorusGeometry(.075, .042, 10, 32).rotateY(PI / 2).translate(X(905), Y(400), 0));
  mesh(merge(strands), leather(), group);
  const metal = [];
  metal.push(new THREE.TorusGeometry(.095, .028, 12, 40).translate(X(890), Y(293), 0));
  mesh(new THREE.CylinderGeometry(.075, .09, .16, 24).rotateZ(PI / 2).translate(X(876), Y(287), 0), g1, fixed);
  mesh(merge(metal), g1, group);
  mesh(turned([[.04, 356], [.09, 359], [.1, 362], [.085, 364], [.125, 368], [.085, 373], [.1, 375], [.09, 378], [.04, 380]], 40).translate(X(904), 0, 0), gold({ chase: 40 }), group);
  const jade = new THREE.TorusGeometry(.195, .08, 28, 72); jade.scale(1, 1, .85); jade.translate(X(905), Y(418), 0);
  mesh(jade, jadeMat(), ring);
}

// ---------------------------------------------------------------- paw pommel
const ORB = P(836, 878), ORBR = .365;
const TOES = [-66, -23, 23, 66, 148, -148].map(a => a * PI / 180);
const dirOf = a => V(Math.sin(a), 0, Math.cos(a));
function pawSDF(x, y, z) {
  let d = cone(x, y, z, [0, Y(762), 0], [0, Y(820), 0], .26, .39);
  d = smin(d, ell(x, y, z, 0, Y(830), 0, .50, .40, .47), .16);
  for (const a of TOES) {
    const s = Math.sin(a), c = Math.cos(a);
    let t = cone(x, y, z, [s * .27, Y(826), c * .27], [s * .42, Y(858), c * .42], .165, .14);
    t = smin(t, ell(x, y, z, s * .43, Y(856), c * .43, .15, .15, .15), .05);
    d = smin(d, t, .035);
  }
  return smax(d, -(Math.hypot(x - ORB.x, y - ORB.y, z - ORB.z) - ORBR - .006), .02);
}
function pawFur() {
  // Stripes as [angle from the front in degrees, py], mirrored to the far side by stripeAt.
  const paths = [
    [[-82, 788], [-52, 796], [-22, 816]], [[80, 778], [46, 788], [16, 810]], [[-26, 770], [-6, 784], [0, 802]],
    [[-84, 826], [-66, 832], [-46, 848]], [[82, 816], [62, 828], [45, 846]],
  ];
  const stripes = paths.map((path, k) => {
    const c = new THREE.CatmullRomCurve3(path.map(([a, py]) => V(a, py, 0))), samples = [];
    for (let i = 0; i <= 24; i++) {
      const t = i / 24, q = c.getPoint(t), d = dirOf(q.x * PI / 180);
      const o = V(d.x * 1.6, Y(q.y), Math.abs(d.z) * 1.6);
      const dir = V(-o.x, 0, -o.z).normalize();
      samples.push([raycast(pawSDF, o, dir) ?? project(pawSDF, o), .056 * Math.pow(Math.sin(PI * (.06 + .88 * t)), .8)]);
    }
    const b = new THREE.Box3(); samples.forEach(([p]) => b.expandByPoint(p));
    return { samples, c: b.getCenter(V()), r: b.getSize(V()).length() / 2 + .15 };
  });
  const g = surfaceNets(pawSDF, [-.75, Y(905), -.75], [.75, Y(745), .75], .018);
  const p = g.attributes.position, nor = g.attributes.normal, data = new Float32Array(p.count * 4), v = V(), n = V();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); n.fromBufferAttribute(nor, i);
    data[i * 4] = stripeAt(stripes, v.x, v.y, v.z); data[i * 4 + 2] = -1; data[i * 4 + 3] = occlusion(pawSDF, v, n, .05);
  }
  g.setAttribute('aData', new THREE.BufferAttribute(data, 4));
  return g;
}
function paw(group) {
  mesh(baked('paw', pawFur), fur(), group);
  const claws = [], sockets = [];
  for (const a of TOES) {
    const d = dirOf(a), at = (r, py) => V(d.x * r, Y(py), d.z * r);
    claws.push(sweep([at(.47, 852), at(.55, 868), at(.50, 892), at(.34, 904)], { n: 30, m: 16, a: t => .078 * Math.pow(1 - t, .65) + .003, b: t => .062 * Math.pow(1 - t, .65) + .003 }));
    sockets.push(new THREE.TorusGeometry(.082, .022, 8, 24).rotateX(PI / 2.6).rotateY(a).translate(d.x * .488, Y(859), d.z * .488));
  }
  mesh(merge(claws), gold({ rough: .3 }), group);
  mesh(merge(sockets), gold(), group);
  const orb = new THREE.SphereGeometry(ORBR, 64, 48).translate(ORB.x, ORB.y, ORB.z);
  const om = amber(.42); mesh(orb, om, group);
}

export function createHammer() {
  const group = new THREE.Group(); group.name = 'hammer';
  mesh(blockGeo(), blockIron(), group);
  mesh(inlay(), liveGold(0, .4), group);
  claws(group); shaft(group); paw(group);
  // the cord hangs from its ring, so it can swing under its own weight
  const hung = new THREE.Group(), ring = new THREE.Group(); cord(hung, ring, group); hung.add(ring); group.add(hung);
  return { group, cord: hung, cordPivot: P(890, 293), ring, ringPivot: P(905, 400) };
}
