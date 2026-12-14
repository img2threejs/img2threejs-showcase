import wordmark from './assets/wordmark.path?raw';
import * as T from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Workshop } from './archive';
import { evPivot, lenses, optics, type Assembly, type Joint, type Point } from './parts';

const tau = 2 * Math.PI;
type Row = [radius: number, z: number];
const turn = (profile: Row[], segments = 160) => {
  const g = new T.LatheGeometry(
    profile.map(([r, z]) => new T.Vector2(r, z)),
    segments,
  );
  return g.rotateX(Math.PI / 2);
};
function rim(inner: number, r: number, a: number, b: number, bev = 0.09, segments = 144) {
  const d = Math.min(bev, (b - a) * 0.45, (r - inner) * 0.42);
  return turn(
    [
      [inner + d, a],
      [r - d, a],
      [r - d * 0.22, a + d * 0.22],
      [r, a + d],
      [r, b - d],
      [r - d * 0.22, b - d * 0.22],
      [r - d, b],
      [inner + d, b],
      [inner, b - d],
      [inner, a + d],
      [inner + d, a],
    ],
    segments,
  );
}
// Build a continuous knurl, including faces between the peaks. Directions are
// local to the turned part, so the pattern follows the ring through a twist.
function knurl(r: number, start: number, stop: number, N: number, rows: number, depth: number) {
  const xyz = [],
    uv = [],
    tri = [];
  for (let j = 0; j <= rows * 2; j++) {
    for (let i = 0; i <= 2 * N; i++) {
      const h = (i * tau) / (2 * N),
        d = r - depth * ((j + i) % 2 === 0 ? 0 : 1);
      xyz.push(d * Math.cos(h), d * Math.sin(h), start + (j * (stop - start)) / (2 * rows));
      uv.push(i / N, j / rows);
      if (i === 2 * N || j === 2 * rows) continue;
      const a = j * (2 * N + 1) + i,
        b = a + 2 * N + 1;
      if ((j + i) % 2) tri.push(a, a + 1, b + 1, a, b + 1, b);
      else tri.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(xyz, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setIndex(tri);
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}
// Matte screen printing, generated at high resolution and wrapped around
// physical radii. No product photography is projected onto the geometry.
class Ink {
  surface = document.createElement('canvas');
  ctx = this.surface.getContext('2d')!;
  row = 0;
  constructor(private shop: Workshop) {
    this.surface.width = 2048;
    this.surface.height = 2048;
  }
  line(
    assembly: Assembly,
    joint: Joint,
    finish: number,
    caption: string,
    w: number,
    h: number,
    point: (s: number, t: number) => Point,
    segments = 1,
  ) {
    const ctx = this.ctx,
      base = this.row++ * 96;
    const len = Math.min(2024, Math.round((84 * w) / h));
    ctx.save();
    ctx.translate(8 + len / 2, base + 48);
    ctx.fillStyle = 'white';
    if (caption === '@') {
      const logo = new Path2D(wordmark);
      ctx.scale(len / 225, 78 / 52);
      ctx.translate(-112.5, -26);
      ctx.fill(logo, 'evenodd');
    } else {
      ctx.font = '600 93px Helvetica, Arial, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      const metrics = ctx.measureText(caption);
      ctx.scale(len / metrics.width, 0.98);
      ctx.fillText(caption, 0, 4);
    }
    ctx.restore();
    const xyz = [],
      uv = [],
      tri = [];
    for (let j = 0; j <= 1; j++)
      for (let i = 0; i <= segments; i++) {
        const u = i / segments;
        xyz.push(...point((u - 0.5) * w, (j - 0.5) * h));
        uv.push((8 + len * u) / 2048, 1 - (base + 48 + (j === 0 ? 43 : -43)) / 2048);
        if (j || i === segments) continue;
        tri.push(i, i + 1, i + segments + 1, i + 1, i + segments + 2, i + segments + 1);
      }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(xyz, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    g.setIndex(tri);
    g.computeVertexNormals();
    this.shop.detail(assembly, joint, g, finish, true);
  }
  texture() {
    const tex = new T.CanvasTexture(this.surface);
    tex.anisotropy = 8;
    return tex;
  }
}
// Measured against the silver EOS M6 front view, with the EF-M axis at (0,0).
// The bayonet, contact carrier and release travel with the socket.
function m6Hardware(shop: Workshop) {
  const plate = (finish: number, g: T.BufferGeometry) => shop.detail('camera', 'socket', g, finish);
  const frame = (finish: number, g: T.BufferGeometry) => shop.detail('camera', 'housing', g, finish);
  // A stepped flange and real notches for the bayonet tabs.
  plate(
    52,
    turn(
      [
        [23.42, -1.25],
        [28.95, -1.25],
        [29.01, -0.4],
        [28.82, -0.16],
        [28.6, -0.042],
        [28.4, -0.02],
        [28.3, -0.06],
        [28.22, 0],
        [23.72, 0],
        [23.47, -0.12],
        [23.42, -0.37],
        [23.42, -1.25],
      ],
      224,
    ),
  );
  plate(51, rim(22.98, 23.55, -1.31, -0.18, 0.07));
  plate(50, rim(28.94, 29.33, -1.27, -0.48, 0.07));
  plate(7, rim(22.04, 23.31, -3.11, -1.08, 0.13));
  const sector = (ri: number, ro: number, z0: number, z1: number, theta: number, arc: number) => {
    const sh = new T.Shape();
    sh.absarc(0, 0, ro, theta, theta + arc, false);
    sh.absarc(0, 0, ri, theta + arc, theta, true);
    sh.closePath();
    return new T.ExtrudeGeometry(sh, {
      depth: z1 - z0,
      bevelSize: 0.078,
      bevelThickness: 0.066,
      bevelSegments: 3,
      curveSegments: 32,
    }).translate(0, 0, z0);
  };
  for (const [start, span] of [
    [0.672, 0.931],
    [2.467, 0.817],
    [4.587, 0.908],
  ]) {
    plate(52, sector(21.62, 23.25, -1.07, -0.25, start, span));
  }
  for (const side of [1, -1])
    for (const row of [1, -1]) {
      const x = side * 20.96,
        y = row * 15.77;
      const at = (metal: number, g: T.BufferGeometry) => plate(metal, g.translate(x, y, 0));
      at(1, rim(0, 1.61, 0.004, 0.057, 0.018, 60));
      at(50, rim(1.39, 1.58, 0.043, 0.091, 0.022, 60));
      at(
        51,
        turn(
          [
            [0, 0.044],
            [1.39, 0.044],
            [1.39, 0.082],
            [1.26, 0.127],
            [0.62, 0.154],
            [0, 0.157],
          ],
          72,
        ),
      );
      for (const angle of [0.4, 1.9708]) {
        at(
          7,
          new RoundedBoxGeometry(1.75, 0.352, 0.063, 2, 0.028)
            .rotateZ(row * side * angle + 0.17 * side)
            .translate(0, 0, 0.161),
        );
        at(
          50,
          new T.BoxGeometry(1.65, 0.049, 0.012)
            .translate(0, 0.156, 0.204)
            .rotateZ(row * side * angle + 0.17 * side),
        );
      }
    }
  plate(55, rim(0, 1.18, 0.012, 0.118, 0.044, 64).translate(-9.88, 24.19, 0));
  plate(11, rim(0, 1.21, 0.002, 0.061, 0.022, 56).translate(26.16, -0.08, 0));
  plate(51, rim(0, 1.054, 0.061, 0.412, 0.134, 56).translate(26.16, -0.08, 0));
  // A curved nine-point electrical contact carrier sits inside the throat.
  plate(1, sector(16.94, 22.19, -6.22, -2.13, -2.304, 1.13));
  plate(11, sector(17.42, 19.89, -2.24, -2.04, -2.286, 1.09));
  for (let i = 0; i < 9; i++) {
    const a = -0.659 + i * 0.1222,
      x = 18.44 * Math.sin(a),
      y = -18.44 * Math.cos(a);
    plate(7, rim(0, 0.815, -2.098, -1.975, 0.042, 28).translate(x, y, 0));
    plate(53, rim(0, 0.411, -2.02, -1.64, 0.047, 32).translate(x, y, 0));
    plate(53, new T.SphereGeometry(0.411, 24, 11).scale(1, 1, 0.82).translate(x, y, -1.65));
  }
  // The two tapered lugs sit at different heights. The inner loops are open.
  const lug = (x: number, y: number, z: number, side: 1 | -1, reach: number) => {
    const sh = new T.Shape();
    sh.moveTo(-reach, -2.62);
    sh.lineTo(0.15, -1.88);
    sh.bezierCurveTo(2.67, -1.61, 2.68, 1.61, 0.15, 1.88);
    sh.lineTo(-reach, 2.62);
    sh.closePath();
    const hole = new T.Path();
    hole.absarc(0, 0, 1.305, 0, 2 * Math.PI, true);
    sh.holes.push(hole);
    const geom = new T.ExtrudeGeometry(sh, {
      depth: 1.91,
      curveSegments: 30,
      bevelSegments: 5,
      bevelThickness: 0.18,
      bevelSize: 0.165,
    });
    if (side < 0) geom.rotateZ(Math.PI);
    frame(15, geom.translate(x, y, z - 0.955));
    for (const d of [-1, 1])
      frame(15, new T.TorusGeometry(1.352, 0.121, 12, 56).translate(x, y, z + 1.112 * d));
    frame(15, new RoundedBoxGeometry(0.73, 5.5, 2.9, 3, 0.243).translate(x - side * (reach - 1.15), y, z));
  };
  lug(52.14, 27.06, -14.3, 1, 3.97);
  lug(-66.29, 21.75, -19.04, -1, 6.03);
  // A nickel insert and a thin gasket tie each eyelet into its recessed seat.
  const trim = (side: number, x: number, y: number, z: number, fall: number) => {
    const cheek = (metal: number, w: number, h: number, d: number, offset: number, dy = 0) =>
      frame(
        metal,
        new RoundedBoxGeometry(d, h, w, 4, Math.min(0.71, d * 0.466)).translate(
          x + side * offset,
          y + dy,
          z,
        ),
      );
    cheek(15, 10.74, 2.5, 0.61, 0.04);
    cheek(50, 7.76, 2.22, 0.68, 0.09);
    cheek(15, 3.84, 3.63 + fall, 0.83, 0.25, -fall / 2);
    for (const k of [-1, 1]) {
      frame(
        11,
        rim(0, 0.547, 0, 0.102, 0.024, 32)
          .rotateY((side * Math.PI) / 2)
          .translate(x + side * 0.32, y, z + 4.32 * k),
      );
      frame(
        51,
        rim(0, 0.389, 0.083, 0.12, 0.012, 32)
          .rotateY((side * Math.PI) / 2)
          .translate(x + side * 0.32, y, z + 4.32 * k),
      );
    }
  };
  trim(-1, -63.145, 25.11, -19.07, 3.44);
  trim(1, 49.63, 27.05, -14.31, 0);
  // The small receiver on the grip follows the curved cheek.
  const atGrip = (g: T.BufferGeometry) => g.rotateY(-0.253).rotateX(-0.179).translate(-51.58, 19.05, 9.09);
  const grip = (finish: number, g: T.BufferGeometry) => shop.detail('camera', 'grip', g, finish);
  grip(1, atGrip(rim(0, 2.19, -0.91, 0.195, 0.082, 64)));
  grip(
    127,
    atGrip(
      turn(
        [
          [0, 0.109],
          [1.981, 0.105],
          [1.95, 0.251],
          [1.68, 0.375],
          [0.91, 0.468],
          [0, 0.492],
        ],
        64,
      ),
    ),
  );
}
export function machine(shop: Workshop) {
  m6Hardware(shop);
  const ink = new Ink(shop);
  // The EF-M pancake. All these are radii in mm, not diameter.
  const add = (part: Joint, finish: number, g: T.BufferGeometry) => shop.detail('prime', part, g, finish);
  add('barrel', 15, rim(18.5, 27.8, 0, 1.15, 0.18));
  add('barrel', 7, rim(18.4, 28.5, 1.15, 1.9));
  add(
    'barrel',
    109,
    turn([
      [18.44, 1.86],
      [28, 1.86],
      [28.33, 2.13],
      [30.1, 4],
      [30.23, 4.28],
      [30.23, 10.65],
      [30.12, 10.74],
      [28.7, 10.74],
      [28.7, 10.89],
      [30.08, 10.89],
      [30.22, 11.04],
      [30.24, 16.61],
      [30.18, 16.8],
      [18, 16.8],
      [18, 2.2],
      [18.44, 1.86],
    ]),
  );
  add('barrel', 1, rim(27, 30.04, 10.64, 11.02));
  add('barrel', 3, rim(27, 30.08, 16.72, 16.99));
  add('ring', 109, rim(24.6, 30.17, 16.99, 20.17, 0.17));
  add('ring', 108, knurl(30.45, 17.35, 19.92, 214, 3, 0.3));
  add('ring', 39, rim(24.6, 30.19, 19.89, 20.61, 0.15));
  add('front', 7, rim(20.9, 29.87, 20.61, 21.1, 0.16));
  add('front', 108, rim(21.13, 29.62, 21.09, 21.46, 0.1));
  add('front', 1, rim(20.69, 28.04, 21.46, 21.68, 0.07));
  add('front', 39, rim(26.36, 27.51, 21.65, 21.87, 0.08));
  add('front', 109, rim(21.29, 26.12, 21.66, 21.82, 0.03));
  add('front', 1, rim(20.57, 21.28, 21.72, 23.67, 0.14));
  add('front', 7, rim(7.64, 20.63, 20.8, 22.2, 0.09));
  for (let i = 0; i < 14; i++) {
    const rr = 8.49 + i * 0.84;
    add('front', i % 3 === 1 ? 108 : 7, rim(rr, rr + 0.68, 22.16, 22.46 + i * 0.078, 0.21, 112));
  }
  add('front', 39, rim(7.67, 8.29, 21.66, 22.47, 0.14));
  add(
    'glass',
    102,
    turn(
      Array.from({ length: 23 }, (_, i) => [7.76 * (1 - i / 22), 22.64 - 1.18 * (1 - i / 22) ** 2]),
      128,
    ),
  );
  add('core', 7, rim(5.54, 18.48, 11, 21.54));
  add('core', 104, rim(0, 10.25, 7, 11.5, 0.25));
  add('core', 1, rim(8.3, 18.55, 0, 11));
  for (let i = 0; i < 3; i++) {
    const a = tau * (i / 3 + 0.07);
    add('barrel', 11, rim(0, 0.85, -0.02, 0.15, 0.03, 24).translate(23 * Math.cos(a), 23 * Math.sin(a), 0));
  }
  const arc = (str: string, w: number, a: number, dir = 1) =>
    ink.line(
      'prime',
      'front',
      10,
      str,
      w,
      2.19,
      (s, t) => [
        (23.7 + dir * t) * Math.sin(a + (dir * s) / 23.7),
        (23.7 + dir * t) * Math.cos(a + (dir * s) / 23.7),
        21.86,
      ],
      72,
    );
  arc('CANON LENS EF-M 22mm 1:2 STM', 58.4, 0);
  arc('Ø43mm', 11.4, Math.PI, -1);
  const barrelText = (caption: string, w: number, h: number, a: number, z: number) =>
    ink.line(
      'prime',
      'barrel',
      10,
      caption,
      w,
      h,
      (s, t) => [30.266 * Math.sin(a - s / 30.266), 30.266 * Math.cos(a - s / 30.266), z + t],
      42,
    );
  barrelText('@', 13.8, 3.26, 0, 7.58);
  barrelText('22mm', 8.6, 2.21, -0.6, 7.58);
  barrelText('MACRO  0.15m / 0.49ft', 19, 1.75, 1.12, 7.58);
  add('barrel', 55, new T.SphereGeometry(0.87, 24, 12).scale(1, 0.18, 1).translate(14.6, 26.54, 7.47));
  // These small projecting ears sit behind the register in the throat.
  // Front lengths are measured from the seating face, independently of them.
  for (const lens of lenses) {
    const a: Joint = lens === 'macro' ? 'adapter' : 'barrel';
    const put = (metal: number, geo: T.BufferGeometry) => shop.detail(lens, a, geo, metal);
    put(51, rim(20.77, 26.11, -0.056, 0.29, 0.044));
    put(11, rim(18.8, 20.76, -1.94, 0.155, 0.14));
    put(7, rim(15.2, 18.8, -1.03, 0.2, 0.12));
    put(1, rim(13.2, 15.4, -1.21, 0.14, 0.09));
    for (let i = 0; i < 3; i++) {
      const omega = (i * tau) / 3 + 0.195;
      const points = [
        new T.Vector2(20.6, -1.03),
        new T.Vector2(21.53, -1.03),
        new T.Vector2(21.74, -0.96),
        new T.Vector2(21.74, -0.39),
        new T.Vector2(20.6, -0.39),
      ];
      put(15, new T.LatheGeometry(points, 42, omega, 1.12).rotateX(Math.PI / 2));
      const x = 23.4 * Math.cos(omega),
        y = 23.4 * Math.sin(omega);
      put(7, rim(0, 1.17, -0.093, -0.032, 0.04, 28).translate(x, y, 0));
      put(15, rim(0, 0.96, -0.162, -0.082, 0.04, 28).translate(x, y, 0));
      for (let j = 0; j < 2; j++)
        put(
          1,
          new T.BoxGeometry(1.19, 0.21, 0.062).rotateZ(omega + (j * Math.PI) / 2).translate(x, y, -0.171),
        );
    }
    for (let i = 0; i < 9; i++) {
      const t = (i - 4) * 0.128;
      put(53, new RoundedBoxGeometry(0.99, 2.62, 0.31, 1, 0.11).translate(0, -17.45, -1.15).rotateZ(t));
    }
    if (lens === 'macro') {
      put(7, rim(13.1, 22.5, 23.65, 26.75, 0.3));
      for (let i = 0; i < 7; i++) put(39, rim(13.45 + i * 0.82, 13.93 + i * 0.82, 23.35, 23.88, 0.11, 94));
    }
    const d = lens === 'macro' ? 23.9 : 1.33;
    const joint: Joint = lens === 'macro' ? 'tail' : 'barrel';
    shop.detail(lens, joint, rim(0, 13.37, d, d + 0.59, 0.23, 118), 125);
  }
  // Each detachable hood has a different injection-moulded profile. The short
  // zoom uses a two-height petal cut to avoid vignetting at the wide end.
  for (const lens of lenses) {
    const s = optics[lens],
      z = s.end,
      r = s.hoodRadius,
      h = s.hoodDepth;
    const a = lens === 'macro' ? 38.2 : lens === 'kit' ? 26.44 : 22.82;
    const addH = (finish: number, g: T.BufferGeometry) => shop.detail(lens, 'hood', g, finish);
    addH(109, rim(a - 1.28, a + 0.83, z - 1.6, z + 2.27, 0.23));
    const shape = turn(
      [
        [a + 0.22, z],
        [a + 1.1, z + 0.56],
        [r - 0.32, z + h * 0.21],
        [r, z + h * 0.26],
        [r, z + h - 0.52],
        [r - 0.14, z + h - 0.18],
        [r - 0.46, z + h],
        [r - 1.16, z + h],
        [r - 1.48, z + h - 0.32],
        [r - 1.48, z + h * 0.27],
        [a - 0.72, z + 0.68],
        [a + 0.22, z],
      ],
      224,
    );
    if (lens === 'kit') {
      const p = shape.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const t = Math.atan2(p.getY(i), p.getX(i));
        const cut = 6.2 * Math.sin(2 * t) ** 4 + 5.9 * Math.cos(t) ** 2;
        if (p.getZ(i) > z + h * 0.7) p.setZ(i, p.getZ(i) - cut);
      }
      shape.computeVertexNormals();
    }
    addH(lens === 'macro' ? 113 : 109, shape);
    if (lens === 'macro') {
      addH(109, rim(r - 0.12, r + 0.12, z + 18.35, z + 18.7, 0.08));
      addH(7, rim(r - 1.63, r + 0.15, z + h - 1.9, z + h + 0.26, 0.26));
      ink.line(
        'macro',
        'hood',
        116,
        '@',
        16,
        3.9,
        (s, t) => [-(r + 0.03) * Math.sin(s / r), (r + 0.03) * Math.cos(s / r), z + h - 11 + t],
        30,
      );
    }
  }
  const body = (joint: Joint, finish: number, g: T.BufferGeometry) =>
    shop.detail('camera', joint, g, finish);
  const top = (g: T.BufferGeometry, at: Point) => g.rotateX(-Math.PI / 2).translate(...at);
  // Two concentric exposure wheels are characteristic of the original M6.
  body('ev', 11, top(rim(0, 9.35, 34.54, 37.57, 0.22), evPivot));
  body('ev', 17, top(knurl(9.82, 34.82, 37.08, 68, 2, 0.51), evPivot));
  body('ev', 5, top(rim(6, 9.59, 37.09, 37.37), evPivot));
  body('ev', 1, top(rim(7, 9.2, 37.36, 37.48), evPivot));
  const key = (x: number, y: number, label: string) => {
    body('buttons', 1, rim(0, 3.56, 0, 0.45, 0.18, 64).rotateY(Math.PI).translate(x, y, -29.4));
    body('buttons', 29, rim(0, 3.03, 0, 1, 0.4, 64).rotateY(Math.PI).translate(x, y, -29.67));
    ink.line('camera', 'buttons', 10, label, 3.3, 3.7, (s, t) => [x - s, y + t, -30.74]);
  };
  key(-52.72, 23.21, '✳');
  key(-52.72, 14.32, '⊞');
  ink.line('camera', 'buttons', 10, 'MF', 2.52, 1.34, (s, t) => [-36.97 - s, -10.21 + t, -32.17]);
  ink.line('camera', 'mode', 8, '●', 1.6, 1.55, (s, t) => [-21.86 + s, 37.49, -21.34 - t]);
  ink.line('camera', 'housing', 10, 'EOS M6', 7.19, 1.76, (s, t) => [25.69 + s, -31.99, -14.14 + t]);
  for (const x of [-18.43, 33.38]) {
    body('screen', 11, new RoundedBoxGeometry(6.36, 2.13, 3.26, 3, 0.39).translate(x, 25.39, -30.18));
    body(
      'screen',
      29,
      rim(0.33, 0.932, -3.23, 3.23, 0.107, 48)
        .rotateY(Math.PI / 2)
        .translate(x, 26, -29.79),
    );
    for (const side of [-1, 1]) {
      body(
        'housing',
        50,
        rim(0, 0.651, 0, 0.122, 0.046, 32)
          .rotateY((side * Math.PI) / 2)
          .translate(x + side * 6.04, 26, -29.79),
      );
    }
    body('housing', 11, new RoundedBoxGeometry(10.3, 4.1, 0.53, 2, 0.26).translate(x, 22.75, -29.07));
    for (const d of [-3.1, 3.1]) {
      body(
        'housing',
        7,
        rim(0.32, 1.05, 0, 0.36, 0.06, 32)
          .rotateY(Math.PI)
          .translate(x + d, 22.69, -29.28),
      );
      body('housing', 15, new T.BoxGeometry(1.01, 0.2, 0.35).translate(x + d, 22.69, -29.55));
    }
  }
  // Rear panel seal, visible in the tilted position.
  body('screen', 7, new RoundedBoxGeometry(71.55, 48.55, 0.54, 2, 0.25).translate(7.48, -1.81, -28.84));
  // Tiny machined index rivets and a recessed shoe contact strip.
  for (let i = 0; i < 8; i++)
    body(
      'shoe',
      25,
      new RoundedBoxGeometry(0.68, 0.24, 1.78, 1, 0.09).translate(-4.55 + i * 1.09, 36.99, -9.38),
    );
  // A second, reflective low-pass layer presents the silicon colour from
  // oblique angles. The measured silicon stays at the 18 mm flange distance.
  body('sensor', 1, new RoundedBoxGeometry(27.55, 20.47, 1.09, 3, 0.45).translate(0, 0, -6.56));
  body('sensor', 11, new RoundedBoxGeometry(24.24, 16.8, 0.55, 2, 0.2).translate(0, 0, -5.93));
  body('sensor', 3, new RoundedBoxGeometry(23.56, 15.96, 0.32, 1, 0.13).translate(0, 0, -5.59));
  body('sensor', 54, new T.PlaneGeometry(22.3, 14.9).translate(0, 0, -5.39));
  // Silver and graphite beads on the shallow bezel of the removable finder.
  body('finder', 63, new T.TorusGeometry(11.93, 0.177, 9, 162).translate(-0.205, 54.059, -7.49));
  body('finder', 11, new T.TorusGeometry(11.58, 0.082, 7, 160).translate(-0.205, 54.059, -5.55));
  // The polished throat and spring pads have a dark return behind them.
  for (let i = 0; i < 4; i++)
    body(
      'socket',
      i === 0 ? 11 : 7,
      new T.TorusGeometry(22.79 - i * 0.203, 0.081, 7, 144).translate(0, 0, -0.48 - i * 0.45),
    );
  for (let i = 0; i < 4; i++)
    body('socket', 7, new T.TorusGeometry(21.66 - i * 0.17, 0.083, 7, 134).translate(0, 0, -4 - i * 0.42));
  // Fine highlights on the turned retaining rings.
  for (const [r, z, b] of [
    [28.08, -0.69, 0.084],
    [26.7, -0.49, 0.081],
    [23.55, -0.21, 0.071],
  ]) {
    body('socket', 52, new T.TorusGeometry(r, b, 6, 192).translate(0, 0, z));
  }
  return ink.texture();
}
