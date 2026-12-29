import * as T from 'three';
import { UnmergedExtrudeGeometry } from '../extrude-r169.ts';
import type { Workshop } from './archive';
import type { Assembly, Joint, Point } from './parts';
import { rim, tau, turn } from './turning';
import { shoeScrews, shoeY, shoeZ } from './accessory-shoe';
import { pocket } from './flash-profile';

export type Drive = 'cross' | 'hex' | 'slot';
export type Screw = {
  assembly: Assembly;
  joint: Joint;
  carrier: string;
  name: string;
  seat: Point;
  normal: Point;
  radius: number;
  length: number;
  drive: Drive;
  finish: number;
  angle: number;
};
const down: Point = [0, -1, 0],
  front: Point = [0, 0, 1],
  rear: Point = [0, 0, -1];
export const soleY = -31.62;
export const rearHinges = [-18.43, 33.38];
function specs() {
  const rows: Screw[] = [];
  function bank(
    assembly: Assembly,
    joint: Joint,
    carrier: string,
    style: string,
    finish: number,
    drive: Drive = 'cross',
  ) {
    let n = 0;
    return (seat: Point, normal: Point, radius: number, length: number, host = carrier) => {
      const name = style + ' screw ' + ++n;
      rows.push({
        assembly,
        joint,
        carrier: host,
        name,
        seat,
        normal,
        radius,
        length,
        drive,
        finish,
        angle: 0.21 + ((rows.length * 1.3758) % Math.PI),
      });
    };
  }
  // Canon 1725C041, underside. The four silver feet are not screw holes.
  const bottom = bank('camera', 'sole', 'Sole plate', 'Base', 15);
  for (const x of [-6.61, 6.61]) for (const z of [-21.11, -12.42]) bottom([x, soleY, z], down, 1.32, 4.14);
  bottom([28.05, soleY, -22.65], down, 1.32, 4.14);
  bottom([41.92, soleY, -12.12], down, 1.32, 4.14);
  const screen = bank('camera', 'screen', 'Display surround', 'Display', 11);
  for (const x of [-18.43, 29.83]) screen([x, -29.465, -30.78], down, 1.14, 2.3);
  const pivot = bank('camera', 'rearPlate', 'Left hinge clamp', 'LCD hinge', 15, 'slot');
  for (const x of rearHinges)
    for (const d of [-3.1, 3.1])
      pivot([x + d, 22.69, -29.35], rear, 0.95, 3.2, x < 0 ? 'Left hinge clamp' : 'Right hinge clamp');
  const body = bank('camera', 'housing', 'Front casting', 'Shell', 11);
  body([48.92, 21.85, -18.72], [0.973, 0, -0.231], 1.37, 3.6);
  body([-61.824, 20.19, -14.12], [-0.99, 0.04, 0.16], 1.26, 3.6);
  body([-62.255, -23.1, -15.88], [-1, 0, 0.01], 1.26, 3.6);
  // The circled line on the silver shoulder is a focal-plane mark.
  // The actual shoe screws are inside the rails under the removable EVF.
  const shoe = bank('camera', 'shoe', 'Shoe bed', 'Shoe', 15);
  for (const x of shoeScrews) shoe([x, shoeY, shoeZ], [0, 1, 0], 1.212, 3.21);
  bank(
    'camera',
    'flashHead',
    'Flash housing',
    'Flash',
    13,
  )([pocket.right - 0.81, 31.74, -21.4], [1, 0, 0], 1.164, 2.91);
  const mount = bank('camera', 'socket', 'EF-M register', 'Mount', 51);
  for (const x of [-20.96, 20.96]) for (const y of [-15.77, 15.77]) mount([x, y, 0], front, 1.48, 4.8);
  const basePlate = bank('camera', 'board', 'Logic board', 'Logic', 15);
  for (const x of [-11.6, 37.1]) for (const y of [-19.4, 17.8]) basePlate([x, y, -23.46], rear, 0.96, 2.8);
  const sensor = bank('camera', 'board', 'Sensor backplane', 'CMOS', 15);
  for (const x of [-14.21, 14.21]) for (const y of [-10.68, 10.68]) sensor([x, y, -18.95], rear, 0.81, 2.1);
  for (const lens of ['prime', 'kit', 'macro'] as const) {
    const add = bank(lens, lens === 'macro' ? 'adapter' : 'barrel', 'EF-M plate', 'Lens mount', 15);
    for (let i = 0; i < 3; i++) {
      const a = tau * (i / 3 + 0.07);
      add([23 * Math.cos(a), 23 * Math.sin(a), -0.056], rear, 0.92, 2.9);
    }
  }
  // Use the local radial direction at the sleeve, not the camera's Z axis.
  const sleeve = bank('macro', 'adapter', 'Adapter bell', 'Adapter', 15, 'hex');
  const collar = bank('macro', 'tail', 'Collar', 'Collar', 114);
  const switchPlate = bank('macro', 'tail', 'Switch plate', 'Switch', 108);
  for (const t of [-0.88, 0.39, 1.98, 2.94, 4.546]) {
    const x = Math.cos(t),
      y = Math.sin(t);
    sleeve([33.28 * x, 33.28 * y, 18.55], [x, y, 0], 0.985, 3.4);
  }
  for (const t of [0.6663, 2.38098]) {
    const x = Math.cos(t),
      y = Math.sin(t);
    collar([38.925 * x, 38.925 * y, 70.113], [x, y, 0], 1.92, 5.4);
  }
  const a = 0.89361,
    x = Math.cos(a),
    y = Math.sin(a);
  switchPlate([40.29 * x, 40.29 * y, 80.17], [x, y, 0], 1.88, 4.72);
  return rows;
}
export const fasteners = specs();
export const fastenerKey = (a: Assembly, name: string) => a + '/' + name;
export const threads = new Map(fasteners.map((s) => [fastenerKey(s.assembly, s.name), s]));
export const boreRadius = (s: Screw) => s.radius * 1.151;

// A head with a real socket, a dark floor and vertical flanks. The tool slot,
// thread helix and the fixed counterbore are built in a single local frame.
function head(drive: Drive, angle: number) {
  const path = new T.Path();
  const pts: [number, number][] =
    drive === 'hex'
      ? Array.from({ length: 6 }, (_, i) => [0.47 * Math.cos((tau * i) / 6), 0.47 * Math.sin((tau * i) / 6)])
      : drive === 'slot'
        ? [
            [-0.76, -0.12],
            [0.76, -0.12],
            [0.76, 0.12],
            [-0.76, 0.12],
          ]
        : [
            [-0.14, -0.64],
            [0.14, -0.64],
            [0.14, -0.21],
            [0.23, -0.14],
            [0.64, -0.14],
            [0.64, 0.14],
            [0.23, 0.14],
            [0.14, 0.21],
            [0.14, 0.64],
            [-0.14, 0.64],
            [-0.14, 0.21],
            [-0.23, 0.14],
            [-0.64, 0.14],
            [-0.64, -0.14],
            [-0.23, -0.14],
            [-0.14, -0.21],
          ];
  const face = new T.Shape();
  face.absarc(0, 0, 0.879, 0, tau, false);
  path.setFromPoints(pts.map(([x, y]) => new T.Vector2(x, y)));
  path.closePath();
  face.holes.push(path);
  return new UnmergedExtrudeGeometry(face, {
    depth: 0.198,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.019,
    bevelSegments: 1,
    curveSegments: 24,
  })
    .translate(0, 0, 0.044)
    .rotateZ(angle);
}
function thread(length: number) {
  const turns = Math.max(3, Math.min(10, Math.round(length / 0.39)));
  const pts = Array.from({ length: turns * 12 + 1 }, (_, i) => {
    const t = i / (turns * 12),
      a = turns * tau * t;
    return new T.Vector3(0.401 * Math.cos(a), 0.401 * Math.sin(a), -0.48 - (length - 0.63) * t);
  });
  return new T.TubeGeometry(new T.CatmullRomCurve3(pts), turns * 13, 0.064, 4, false);
}
export function installScrews(shop: Workshop) {
  for (const s of fasteners) {
    if (s.joint !== 'sole' && s.joint !== 'board')
      shop.drill(s.assembly, s.joint, s.carrier, s.seat, s.normal, s.radius);
  }
  for (const s of fasteners) {
    const { assembly, joint, seat, normal, radius: r, length, drive, finish, angle } = s;
    const q = new T.Quaternion().setFromUnitVectors(
      new T.Vector3(0, 0, 1),
      new T.Vector3(...normal).normalize(),
    );
    const detail = (f: number, g: T.BufferGeometry) =>
      shop.detail(
        assembly,
        joint,
        g
          .scale(r, r, r)
          .applyQuaternion(q)
          .translate(...seat),
        f,
      );
    // Leave the receiving bore on the host when the screw is unwound.
    shop.item(s.carrier, () => {
      detail(1, rim(0.446, 1.162, -0.53, 0.031, 0.018, 40));
      detail(finish === 11 ? 29 : 13, rim(1.036, 1.168, 0.021, 0.073, 0.021, 48));
      detail(1, rim(0, 0.49, -0.74, -0.65, 0.015, 32));
    });
    shop.item(s.name, () => {
      const h = length / r;
      detail(
        finish,
        turn(
          [
            [0, -h],
            [0.28, -h],
            [0.39, -h + 0.105],
            [0.39, -0.49],
            [0.83, -0.19],
            [0.985, -0.073],
            [0.985, 0.115],
            [0.95, 0.208],
            [0.884, 0.262],
            [0.871, 0.262],
            [0.871, 0.018],
            [0, 0.018],
          ],
          44,
        ),
      );
      detail(finish, head(drive, angle));
      detail(8, rim(0, 0.86, 0.019, 0.042, 0.006, 32));
      detail(finish, thread(h));
    });
  }
}
