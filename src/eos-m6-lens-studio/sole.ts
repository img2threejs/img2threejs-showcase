import * as T from 'three';
import type { Workshop } from './archive';
import type { Ink } from './ink';
import type { Joint } from './parts';
import { fasteners, boreRadius, soleY } from './fasteners';
import { soleProfile } from './profile';
import { Station, rounded, hole, panel, shell, stock } from './fabrication';
import { rim, tau, turn } from './turning';

export const doorPivot = [-16.27, soleY + 0.71, -14.93] as const;
export const latchCentre = [-41.67, soleY - 0.23, -11.64] as const;
const soleName = 'Sole plate',
  batt = 'Battery hatch',
  lock = 'Sliding lock',
  cell = 'LP-E17 pack',
  card = 'SD card';

// Trace the stepped grip-side hatch at the same scale as the sole. Make
// the pocket and the backing from this outline so the reveal follows the
// casting around the rounded corner and the two shoulders of the hinge.
function hatch(scale = 1) {
  const p = new T.Path();
  p.moveTo(-60.91, -19.51);
  p.lineTo(-60.72, -12.49);
  p.bezierCurveTo(-60.19, -5.6, -58.27, 3.14, -55.28, 6.96);
  p.bezierCurveTo(-52.21, 10.42, -48.98, 10.38, -46.7, 6.15);
  p.bezierCurveTo(-44.42, 1.08, -42.51, -2.72, -37.19, -2.98);
  p.lineTo(-24.13, -3.87);
  p.quadraticCurveTo(-23.58, -3.9, -23.58, -4.58);
  p.lineTo(-23.58, -6.18);
  p.quadraticCurveTo(-23.58, -6.71, -22.91, -6.71);
  p.lineTo(-17.56, -6.71);
  p.quadraticCurveTo(-16.9, -6.71, -16.9, -7.32);
  p.lineTo(-16.9, -22.09);
  p.quadraticCurveTo(-16.9, -22.84, -17.61, -22.84);
  p.lineTo(-26.32, -22.84);
  p.quadraticCurveTo(-26.99, -22.84, -26.99, -23.55);
  p.lineTo(-26.99, -24.22);
  p.quadraticCurveTo(-26.99, -24.72, -27.58, -24.72);
  p.lineTo(-54.36, -24.72);
  p.quadraticCurveTo(-55.46, -24.72, -57.23, -23.68);
  p.bezierCurveTo(-59.41, -22.74, -60.91, -21.14, -60.91, -19.51);
  return new T.Shape(
    p
      .getPoints(11)
      .map((v) => v.sub(new T.Vector2(-39, -11)).multiplyScalar(scale).add(new T.Vector2(-39, -11))),
  );
}
export function baseMachining(shop: Workshop, ink: Ink) {
  const station = (joint: Joint) =>
    new Station(shop, ink, 'camera', joint, [0, soleY, 0], [Math.PI / 2, 0, 0]);
  const plate = station('sole'),
    bay = station('bay'),
    door = station('door'),
    latch = station('latch');
  const shape = new T.Shape(soleProfile.map(([x, z]) => new T.Vector2(x, z)));
  shape.closePath();
  // On the grip side the door extends into the rim at the rear edge.
  shape.holes.push(hatch(1.022));
  for (const s of fasteners.filter((s) => s.joint === 'sole'))
    hole(shape, s.seat[0], s.seat[2], boreRadius(s) + 0.07);
  const tripod = -16.85;
  hole(shape, 0, tripod, 4.12);
  plate.add(soleName, 6, shell(shape, 3.39, 0.092).translate(0, 0, -3.483));
  const gasket = 'Tripod insulator',
    ferrule = 'Tripod insert';
  plate.ring(gasket, 11, 0, tripod, -3.5, 3.62, 4.09, 3.52, 0.09, 86);
  plate.ring(ferrule, 15, 0, tripod, -3.76, 2.93, 3.91, 3.84, 0.17, 90);
  plate.ring(ferrule, 51, 0, tripod, -0.3, 3.02, 3.79, 0.49, 0.128, 90);
  plate.ring(ferrule, 1, 0, tripod, -4.21, 0, 3.4, 0.48, 0.11, 60);
  const helix = Array.from(
    { length: 161 },
    (_, i) =>
      new T.Vector3(
        2.91 * Math.cos((tau * i) / 32),
        tripod + 2.91 * Math.sin((tau * i) / 32),
        -3.6 + i * 0.0207,
      ),
  );
  plate.add(ferrule, 13, new T.TubeGeometry(new T.CatmullRomCurve3(helix), 180, 0.177, 6, false));
  for (const x of [-6.66, 6.66])
    for (let i = -1; i <= 1; i++)
      plate.box(soleName, 139, x, tripod + i * 1.46, 0.029, 3.13, 0.61, 0.103, 0.043);
  for (const [i, [x, z]] of [
    [-53.3, 1.32],
    [-49.29, -26.08],
    [42.46, -8.1],
    [42.46, -21.75],
  ].entries()) {
    const foot = 'Base foot ' + (i + 1);
    const surface = i === 0 ? door : plate;
    const lift = i === 0 ? 0.091 : 0;
    surface.ring(i === 0 ? batt : soleName, 139, x, z, -0.1 + lift, 0, 1.134, 0.219);
    // The four raised pads have closed satin domes and no tool socket.
    surface.add(
      foot,
      stock.foot,
      turn(
        [
          [0, 0.078],
          [0.95, 0.078],
          [1.023, 0.109],
          [1.047, 0.186],
          [1.026, 0.263],
          [0.94, 0.328],
          [0.746, 0.378],
          [0.41, 0.404],
          [0, 0.412],
        ],
        48,
      ).translate(x, z, lift),
    );
  }
  plate.text(soleName, 141, 'ℕ', 27.38, -12.22, 0.033, 3.43, 4.08, Math.PI);
  // The door is solid on both faces. The lock travels in its own well and
  // unlocks before the complete casting slides and swings about its pin.
  const well = hatch(1.008);
  well.holes.push(rounded(new T.Path(), -38.26, -13.42, 34.1, 13.94, 0.64));
  well.holes.push(rounded(new T.Path(), -38.05, -22.42, 24.66, 2.64, 0.37));
  bay.add('Battery guide', 7, shell(well, 4.66, 0.07).translate(0, 0, -6.86));
  // Long faces enclose the pack, including when it has been pulled out.
  for (const z of [-20.44, -6.2]) bay.box('Battery guide', 11, -38.34, z, -26.85, 34.1, 0.47, 41.02, 0.073);
  for (const x of [-55.5, -21.03])
    bay.box('Battery guide', 11, x, -13.32, -26.85, 0.52, 14.74, 41.02, 0.07);
  bay.box('Battery guide', 1, -38.22, -13.33, -47.57, 34.61, 14.36, 0.76, 0.12);
  for (let i = 0; i < 5; i++)
    bay.box('Battery spring ' + (i + 1), 53, -49.16 + 2.57 * i, -10.2, -46.73, 1.11, 3.85, 1.57, 0.24);
  for (const z of [-24.14, -21.01]) bay.box('SD socket', 11, -37.82, z, -17.49, 25.57, 0.44, 29.61);
  const catches = station('catch');
  catches.box('Battery release', stock.amber, -20.26, -14.27, -1.88, 3.55, 4.58, 1.03, 0.17);
  for (let i = 0; i < 4; i++)
    catches.box('Battery release', stock.amber, -20.39, -15.73 + 0.96 * i, -1.33, 2.85, 0.43, 0.29, 0.09);
  bay.text('Battery guide', 10, 'PUSH', -22.29, -22.44, -2.065, 3.42, 1.1, Math.PI);
  const face = hatch();
  face.holes.push(rounded(new T.Path(), -41.67, -11.64, 18.52, 8.16, 4.05));
  door.add(batt, 12, shell(face, 1.08, 0.11).translate(0, 0, -1.11));
  door.add('Inner door', 11, shell(hatch(0.978), 0.47, 0.064).translate(0, 0, -1.54));
  door.box('Spring plate', 15, -39.54, -13.2, -1.52, 26.65, 10.13, 0.19, 0.088);
  for (const x of [-47, -30]) door.ring('Spring plate', 13, x, -13, -1.78, 0, 0.91, 0.33);
  door.add(
    'Lock socket',
    1,
    shell(panel(18.37, 8.01, 3.98), 0.269, 0.024).translate(-41.67, -11.64, -0.91),
  );
  door.add(
    'Lock socket',
    17,
    shell(panel(17.87, 7.46, 3.66), 0.049, 0.009).translate(-41.67, -11.64, -0.648),
  );
  const reveal = hatch(1.024);
  reveal.holes.push(hatch(0.985));
  plate.add(soleName, 29, shell(reveal, 0.115, 0).translate(0, 0, -0.36));
  latch.add(lock, 13, shell(panel(15.21, 7.56, 3.74), 0.65, 0.079).translate(-40.3, -11.64, -0.61));
  latch.add(lock, 17, shell(panel(14.77, 7.16, 3.56), 0.13, 0.047).translate(-40.34, -11.64, 0.01));
  for (let i = 0; i <= 6; i++) {
    const r = i === 6 ? 0 : 1.69;
    latch.ring(
      lock,
      50,
      -43.67 + r * Math.cos((tau * i) / 6),
      -11.64 + r * Math.sin((tau * i) / 6),
      0.133,
      0.31,
      0.56,
      0.088,
      0.039,
      18,
    );
  }
  door.text(batt, 141, 'CARD/BATT.', -40.6, -20.57, 0.135, 12.25, 1.5, Math.PI);
  door.text(batt, 141, 'OPEN', -44.13, -18.23, 0.135, 5.35, 1.38, Math.PI);
  door.text(batt, 141, '◀', -48.91, -18.16, 0.135, 1.87, 1.55);
  door.text(batt, 141, 'CE', -21.56, -19.65, 0.135, 5.09, 3.51, Math.PI);
  door.text(batt, 141, 'DC', -21.01, -10.42, 0.135, 3.83, 1.73, Math.PI);
  door.ring(batt, 139, -28.77, -11.94, 0.104, 1.94, 2.19, 0.072, 0.024);
  for (const x of [-29.36, -28.18]) door.box(batt, 139, x, -11.94, 0.135, 0.29, 1.38, 0.079, 0.021);
  for (const x of [-25.36, -24.37, -23.38]) door.box(batt, 139, x, -11.76, 0.135, 0.41, 3.58, 0.079, 0.026);
  // Alternating knuckles leave a physical hinge pin on the body.
  const axle = doorPivot;
  const pin = new Station(shop, ink, 'camera', 'bay'),
    hinge = new Station(shop, ink, 'camera', 'door');
  pin.add('Door pivot', 15, rim(0, 0.407, -9.79, 9.79, 0.051, 24).translate(...axle));
  for (let i = 0; i < 5; i++) {
    const z = -9.68 + i * 3.89;
    (i % 2 ? hinge : pin).add(
      i % 2 ? batt : 'Battery guide',
      i % 2 ? 12 : 13,
      rim(0.416, 0.709, z, z + 3.81, 0.04, 36).translate(...axle),
    );
  }
  const battery = station('cell');
  battery.box(cell, 29, -38.47, -13.29, -24.32, 32.27, 13.21, 44.26, 0.91);
  battery.box(cell, 3, -38.47, -13.29, -3.09, 32.13, 13.08, 1.31, 0.56);
  battery.box(cell, 11, -38.47, -13.29, -2.31, 31.66, 12.81, 0.83, 0.39);
  battery.text(cell, 10, 'LP-E17', -38.47, -13.29, -1.886, 9.28, 2.14, Math.PI);
  battery.text(cell, 139, '7.2 V', -47.42, -13.29, -1.882, 4.73, 1.12, Math.PI);
  for (let i = 0; i < 5; i++) battery.box(cell, 53, -49.16 + 2.57 * i, -10.2, -46.51, 1.46, 6.2, 0.15);
  const wide = new Station(shop, ink, 'camera', 'cell');
  wide.text(cell, 10, '@', -38.47, -11.58, -6.666, 20.74, 5.1);
  wide.text(cell, 139, 'BATTERY PACK  LP-E17', -38.47, -18.64, -6.657, 21.1, 1.49);
  wide.text(cell, 10, 'Li-ion   •   7.2 V', -38.47, -21.73, -6.657, 15, 1.45);
  const memory = new Station(shop, ink, 'camera', 'card');
  const shellCard = new T.Shape();
  shellCard.moveTo(-12, -16);
  shellCard.lineTo(12, -16);
  shellCard.lineTo(12, 12);
  shellCard.lineTo(8, 16);
  shellCard.lineTo(-12, 16);
  shellCard.closePath();
  memory.add(card, 11, shell(shellCard, 1.82, 0.11).translate(-37.82, -13.2, -23.47));
  memory.box(card, stock.pcb, -37.82, -15.3, -21.48, 21.43, 24.06, 0.17, 0.067);
  memory.box(card, 111, -37.82, -7.18, -21.35, 21.43, 6.72, 0.12, 0.058);
  memory.text(card, 10, 'SDXC', -37.82, -7.12, -21.24, 13.65, 3.68);
  memory.text(card, 10, '64 GB', -37.82, -16.37, -21.34, 16.62, 4.6);
  memory.text(card, 10, 'UHS-I    Ⅰ', -37.82, -23.95, -21.34, 13.34, 1.76);
  for (let i = 0; i < 9; i++)
    memory.box(card, 53, -47.63 + i * 2.36, -1.93, -23.65, 1.79, i < 2 ? 6 : 7, 0.27);
  memory.box(card, 10, -49.82, -8.14, -22.64, 0.45, 4.68, 1.14, 0.16);
}
