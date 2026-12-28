import * as T from 'three';
import { ExtrudeGeometry, UnmergedExtrudeGeometry } from '../extrude-r169.ts';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Workshop } from './archive';
import type { Ink } from './ink';
import type { Assembly, Joint, Point } from './parts';
import { rim, tau } from './turning';

export const stock = {
  foot: 143,
  graphite: 1,
  shell: 0,
  alloy: 6,
  steel: 15,
  nickel: 51,
  dark: 7,
  bright: 10,
  matte: 11,
  plate: 13,
  gold: 53,
  pcb: 128,
  mask: 129,
  solder: 130,
  copper: 131,
  cable: 132,
  blue: 133,
  porcelain: 134,
  optic: 135,
  amber: 136,
  silk: 137,
  teal: 138,
  steelInk: 139,
  screen: 140,
};
export function electronicsPalette(shop: Workshop) {
  const pal = shop.palette;
  pal[128] = [11, 66, 59, 0.48, 0.16];
  pal[129] = [16, 96, 72, 0.4, 0.17];
  pal[130] = [163, 170, 178, 0.31, 0.78];
  pal[131] = [206, 132, 60, 0.29, 0.71];
  pal[132] = [165, 81, 23, 0.43, 0.3];
  pal[133] = [25, 109, 220, 0.36, 0.24];
  pal[134] = [206, 202, 183, 0.42, 0.15];
  pal[135] = [28, 68, 80, 0.18, 0.52];
  pal[136] = [240, 119, 17, 0.49, 0.2];
  pal[137] = [227, 235, 238, 0.46, 0.06];
  pal[138] = [32, 136, 133, 0.46, 0.21];
  pal[139] = [128, 133, 140, 0.47, 0.58];
  pal[stock.foot] = [212, 215, 218, 0.37, 0.48];
  pal[142] = [32, 33, 36, 0.41, 0.23];
  pal[141] = [70, 74, 79, 0.44, 0.23];
  pal[140] = [40, 68, 75, 0.33, 0.39];
}
export function rounded(path: T.Path, x: number, y: number, w: number, h: number, r: number) {
  const a = x - w / 2,
    b = y - h / 2,
    c = x + w / 2,
    d = y + h / 2;
  path.moveTo(a + r, b);
  path.lineTo(c - r, b);
  path.quadraticCurveTo(c, b, c, b + r);
  path.lineTo(c, d - r);
  path.quadraticCurveTo(c, d, c - r, d);
  path.lineTo(a + r, d);
  path.quadraticCurveTo(a, d, a, d - r);
  path.lineTo(a, b + r);
  path.quadraticCurveTo(a, b, a + r, b);
  path.closePath();
  return path;
}
export function panel(w: number, h: number, r: number) {
  const shape = new T.Shape();
  rounded(shape, 0, 0, w, h, r);
  return shape;
}
export function hole(s: T.Shape, x: number, y: number, r: number) {
  const path = new T.Path();
  path.absarc(x, y, r, 0, tau, true);
  s.holes.push(path);
}
export function shell(s: T.Shape, depth: number, bevel = 0.065) {
  const Extruder = bevel ? UnmergedExtrudeGeometry : ExtrudeGeometry;
  const shape = new Extruder(s, {
    depth,
    bevelEnabled: !!bevel,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 14,
  });
  // Round the milled sidewalls while preserving the edge of each bevel.
  return toCreasedNormals(shape, Math.PI / 10);
}
export function blank(w: number, h: number, d: number, r = 0.08) {
  return r
    ? new RoundedBoxGeometry(w, h, d, r > 0.31 ? 3 : 1, Math.min(w / 2, h / 2, d / 2, r))
    : new T.BoxGeometry(w, h, d);
}
/** Build in the tangent frame of any face. Positive local Z is the outward
 * normal. All coordinates are baked into the machine's millimetre frame. */
export class Station {
  private frame = new T.Matrix4();
  constructor(
    readonly shop: Workshop,
    readonly ink: Ink,
    readonly assembly: Assembly,
    readonly joint: Joint,
    origin: Point = [0, 0, 0],
    angles: Point = [0, 0, 0],
  ) {
    this.frame.makeRotationFromEuler(new T.Euler(...angles)).setPosition(...origin);
  }
  place(x: number, y: number, z: number): Point {
    return new T.Vector3(x, y, z).applyMatrix4(this.frame).toArray();
  }
  add(name: string, finish: number, g: T.BufferGeometry) {
    this.shop.item(name, () =>
      this.shop.detail(this.assembly, this.joint, g.applyMatrix4(this.frame), finish),
    );
  }
  box(name: string, f: number, x: number, y: number, z: number, w: number, h: number, d: number, r = 0.05) {
    this.add(name, f, blank(w, h, d, r).translate(x, y, z));
  }
  ring(
    name: string,
    f: number,
    x: number,
    y: number,
    z: number,
    inner: number,
    outer: number,
    depth: number,
    edge = 0.036,
    n = 36,
  ) {
    this.add(name, f, rim(inner, outer, z, z + depth, edge, n).translate(x, y, 0));
  }
  text(
    name: string,
    f: number,
    t: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    angle = 0,
  ) {
    const c = Math.cos(angle),
      s = Math.sin(angle);
    this.shop.item(name, () =>
      this.ink.line(this.assembly, this.joint, f, t, w, h, (u, v) =>
        this.place(x + c * u - s * v, y + s * u + c * v, z),
      ),
    );
  }
}
