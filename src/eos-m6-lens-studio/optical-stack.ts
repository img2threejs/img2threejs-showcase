import * as T from 'three';
import type { Workshop } from './archive';
import type { Ink } from './ink';
import { lenses, type Lens } from './parts';
import { Station, stock, blank, shell } from './fabrication';
import { turn, tau } from './turning';

// Section studies, not optical prescriptions. The measured front elements,
// field stops and rear windows are counted once. Radii are in millimetres.
type Cell = [z: number, radius: number, thickness: number];
const trains: Record<Lens, Cell[]> = {
  macro: [
    [39, 12.48, 4.38],
    [46.7, 13.25, 6.4],
    [54.73, 13.58, 4.82],
    [74.8, 11.63, 6.42],
    [89.63, 16.21, 5.1],
    [100.45, 16.73, 4.11],
    [128.45, 16.82, 8.68],
    [141.87, 17.26, 4.25],
    [159.52, 18.41, 6.71],
    [168, 17.21, 4.49],
  ],
  kit: [
    [5.55, 8.88, 2.61],
    [12.13, 8.67, 3.17],
    [19.02, 9.93, 3.28],
    [23.29, 8.38, 2.91],
    [28.83, 10.08, 3.33],
    [32.14, 10.44, 2.39],
  ],
  prime: [
    [3.22, 7.9, 1.68],
    [5.32, 7.25, 1.59],
    [8.92, 7.89, 2.18],
    [13.13, 5.43, 2.1],
    [18.45, 5.26, 1.98],
  ],
};
function meniscus(z: number, r: number, t: number, i: number) {
  const profile: [number, number][] = [];
  for (let j = 0; j <= 9; j++) {
    const f = j / 9;
    profile.push([f * r, z - t * (0.5 - f * f * (i % 2 ? 0.204 : 0.29))]);
  }
  for (let j = 9; j >= 0; j--) {
    const f = j / 9;
    profile.push([f * r, z + t * (0.5 - f * f * (i % 3 ? 0.32 : 0.17))]);
  }
  const g = turn(profile, 64);
  const p = g.attributes.position;
  // Coating coordinates stay with the glass on the bench.
  for (let j = 0; j < p.count; j++) g.attributes.uv.setXY(j, p.getX(j) / r, p.getY(j) / r);
  return g;
}
export function opticalStack(shop: Workshop, ink: Ink) {
  for (const lens of lenses) {
    const large = lens === 'macro',
      short = lens === 'prime';
    const frame = new Station(shop, ink, lens, large ? 'tail' : 'barrel');
    const motor = large ? 'USM' : 'STM',
      z = large ? 83 : short ? 4.76 : 9.69,
      r = large ? 27.18 : short ? 19.74 : 20.12;
    frame.ring(motor + ' rotor', stock.copper, 0, 0, z, r, r + 2.04, 1.28, 0.11, 82);
    frame.ring(motor + ' stator', 13, 0, 0, z + 1.35, r + 0.32, r + 3.57, 1.71, 0.14, 89);
    const board = 'Lens board';
    frame.ring(board, stock.pcb, 0, 0, z - 1.37, r - 1.97, r + 4.03, 0.85, 0.16, 88);
    for (let i = 0; i < 29; i++) {
      const a = (tau * i) / 29;
      const tab = (w: number, h: number, d: number, f: number, name: string, level: number) =>
        frame.add(
          name,
          f,
          blank(w, h, d, 0.016)
            .translate(0, r + 1.09, z + level)
            .rotateZ(a),
        );
      tab(1.19, 3.71, 0.11, 53, board, -1.38);
      tab(1.9, 3.12, 0.52, stock.copper, motor + ' stator', 2.99);
      if (i % 3 === 2) tab(1.01, 2.35, 0.76, 11, 'Lens IC ' + Math.ceil(i / 3), -1.81);
    }
    trains[lens].forEach(([at, rad, t], i) => {
      const n = i + 2;
      frame.add('Element ' + n, stock.optic, meniscus(at, rad, t, n));
      const name = 'Cell ' + n;
      frame.ring(
        name,
        7,
        0,
        0,
        at - t * 0.36,
        rad - 0.014,
        rad + (short ? 0.54 : 1.61),
        t * 0.72,
        0.103,
        62,
      );
      frame.ring(
        name,
        13,
        0,
        0,
        at + t * 0.29,
        rad + 0.16,
        rad + (short ? 0.55 : 1.63),
        t * 0.09,
        0.034,
        62,
      );
    });
    if (large) continue; // the EF 180mm already has eight individually measured leaves
    const z0 = short ? 10.72 : 36.55,
      scale = short ? 0.57 : 1;
    frame.ring('Iris carrier', 7, 0, 0, z0 - 0.32, 7.3 * scale, 14.66 * scale, 0.84, 0.067, 72);
    for (let i = 0; i < 7; i++) {
      const a = (i * tau) / 7;
      const leaf = new T.Shape();
      leaf.moveTo(3.93, -0.81);
      leaf.quadraticCurveTo(5.43, -5.64, 10.82, -5.61);
      leaf.bezierCurveTo(14.18, -3.41, 11.68, 1.13, 8.45, 1.83);
      leaf.quadraticCurveTo(6.01, 2.4, 3.87, 3.66);
      leaf.closePath();
      const id = 'Iris leaf ' + (i + 1);
      frame.add(
        id,
        47,
        shell(leaf, 0.13, 0.019)
          .scale(scale, scale, 1)
          .rotateZ(a)
          .translate(0, 0, z0 + 0.033 * i),
      );
      frame.ring(
        'Iris pin ' + (i + 1),
        stock.solder,
        scale * 10.16 * Math.cos(a),
        scale * 10.16 * Math.sin(a),
        z0 + 0.12,
        0,
        0.57 * scale,
        0.31,
        0.055,
        16,
      );
    }
  }
}
