import * as T from 'three';
import type { Workshop } from './archive';
import type { Ink } from './ink';
import type { Point, Joint } from './parts';
import { Station, panel, rounded, shell, hole, stock, blank } from './fabrication';
import { rim } from './turning';

export const micHinge: Point = [48.29, -0.46, -22.74],
  hdmiHinge: Point = [-62.47, 7.93, -21.93];
const quarter = Math.PI / 2;
function port(shop: Workshop, ink: Ink, mic: boolean) {
  const side = mic ? 1 : -1;
  const center: Point = mic ? [49.41, -0.46, -16.42] : [-62.81, 7.93, -17.12];
  const frame = (j: Joint) => new Station(shop, ink, 'camera', j, center, [0, side * quarter, 0]);
  const base = frame(mic ? 'audio' : 'remote'),
    flap = frame(mic ? 'audioCap' : 'remoteCap');
  const seat = mic ? 'Audio bezel' : 'HDMI bezel',
    cap = mic ? 'Mic cover' : 'Terminal cover';
  const w = mic ? 13.23 : 9.38,
    h = mic ? 24.88 : 19.54;
  // Cut both apertures into the same inset. The liner continues to the
  // inner chassis, even when the rubber door and its lip have rotated away.
  const lip = panel(w + 0.64, h + 0.58, 1.12);
  lip.holes.push(rounded(new T.Path(), 0, 0, w - 0.29, h - 0.31, 1.33));
  base.add(seat, 1, shell(lip, 3.28, 0.064).translate(0, 0, -3.59));
  const inset = panel(w - 0.02, h - 0.13, 1.22);
  const cy = mic ? 5.02 : 5.81,
    jy = mic ? -5.74 : -3.11,
    r = mic ? 1.75 : 1.25;
  const width = mic ? 7.5 : 7.9,
    height = mic ? 2.92 : 3.38;
  hole(inset, 0, cy, r + 0.53);
  inset.holes.push(rounded(new T.Path(), 0, jy, mic ? width : height, mic ? height : width, 0.29));
  base.add(seat, 29, shell(inset, 0.67, 0.065).translate(0, 0, -3.31));
  base.box(seat, 1, 0, 0, -6.42, w, h, 1, 0.42);
  const tube = mic ? '3.5 mm jack' : 'Remote jack';
  base.ring(tube, 1, 0, cy, -4.21, r + 0.31, r + 1.25, 1.95, 0.14, 56);
  base.ring(tube, 13, 0, cy, -3.58, r + 0.08, r + 0.53, 1.49, 0.09, 56);
  base.ring(tube, stock.solder, 0, cy, -2.34, r, r + 0.37, 0.26, 0.078, 62);
  base.ring(tube, 1, 0, cy, -6.31, 0, r + 0.24, 0.31);
  for (let i = 0; i < 3; i++) {
    const contact = tube + ' band ' + (i + 1);
    base.ring(
      contact,
      i === 0 ? stock.copper : 53,
      0,
      cy,
      -3.28 - i * 1.13,
      r - 0.14,
      r + 0.21,
      0.42,
      0.066,
      40,
    );
  }
  base.text(
    seat,
    10,
    mic ? 'MIC' : 'REMOTE',
    0,
    cy + (mic ? 4.37 : 2.88),
    -2.53,
    mic ? 5.51 : 6.04,
    mic ? 1.85 : 1.12,
  );
  if (mic) base.text(seat, 10, 'USB', 0, jy - 3.54, -2.53, 5.39, 1.44);
  const connector = mic ? 'USB shell' : 'HDMI shell';
  function profile(shape: T.Path, W: number, H: number, corner: number) {
    const x = W / 2,
      y = H / 2;
    shape.moveTo(-x, y);
    shape.lineTo(x, y);
    shape.lineTo(x, -y + corner);
    shape.lineTo(x - corner, -y);
    shape.lineTo(-x + corner, -y);
    shape.lineTo(-x, -y + corner);
    shape.closePath();
  }
  const sh = new T.Shape();
  profile(sh, width - 0.13, height - 0.09, 0.61);
  const cut = new T.Path();
  profile(cut, width - 0.81, height - 0.72, 0.48);
  sh.holes.push(cut);
  const insert = (name: string, f: number, g: T.BufferGeometry) =>
    base.add(name, f, g.rotateZ(mic ? 0 : quarter).translate(0, jy, 0));
  insert(connector, stock.solder, shell(sh, 2.78, 0.05).translate(0, 0, -5.14));
  insert(connector, 1, blank(width - 0.47, height - 0.26, 0.72).translate(0, 0, -5.45));
  insert(connector, 11, blank(width - 2.06, 0.48, 2.46).translate(0, 0.21, -3.9));
  const pins = mic ? 5 : 10;
  for (let i = 0; i < pins; i++) {
    const shift = (i - (pins - 1) / 2) * (mic ? 0.93 : 0.52);
    insert(
      connector + ' pin ' + (i + 1),
      53,
      blank(mic ? 0.36 : 0.22, 0.095, 1.97, 0.021).translate(shift, -0.057, -3.79),
    );
    if (!mic && i < 9)
      insert(
        connector + ' pin ' + (11 + i),
        53,
        blank(0.206, 0.095, 1.95, 0.021).translate(shift + 0.26, 0.479, -3.78),
      );
  }
  // The positive side rolls around the camera cheek. Use a tangent slab
  // and project the pattern in millimetres so grain follows the flap.
  const pitch = mic ? -0.143 : 0.035;
  const stamp = (name: string, f: number, g: T.BufferGeometry) => {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        y = p.getY(i);
      p.setZ(i, p.getZ(i) + x * pitch);
      g.attributes.uv.setXY(i, x * 0.036, y * 0.036);
    }
    g.computeVertexNormals();
    flap.add(name, f, g);
  };
  stamp(cap, 1, shell(panel(w - 0.39, h - 0.37, 1.32), 1.53, 0.125).translate(0, 0, -1.71));
  stamp(cap, 0, shell(panel(w - 0.72, h - 0.82, 1.39), 0.39, 0.13).translate(0, 0, -0.221));
  stamp(cap, 7, blank(w - 2.3, h - 2.25, 0.64, 0.28).translate(0, 0, -1.94));
  const mark = (caption: string, x: number, y: number, W: number, H: number, a = 0) => {
    shop.item(cap, () =>
      ink.line('camera', flap.joint, 8, caption, W, H, (u, v) => {
        const xx = x + u * Math.cos(a) - v * Math.sin(a);
        return flap.place(xx, y + v * Math.cos(a) + u * Math.sin(a), 0.341 + xx * pitch);
      }),
    );
  };
  const edge = (side * w) / 2;
  stamp(cap, 11, blank(1.08, 7.68, 0.92, 0.42).translate(-edge + side * 0.52, 0, 0.05));
  flap.add(
    cap,
    11,
    rim(0, 0.38, -3.88, 3.88, 0.048, 26)
      .rotateX(quarter)
      .translate(edge - side * 0.31, 0, edge * pitch - 0.31),
  );
  if (mic) {
    mark('MIC', 0, 4.29, 5.57, 2.34);
    // The raised USB trident is a moulded feature of the rubber cap.
    const ridge = (x: number, y: number, l: number, a: number) =>
      stamp(cap, 8, blank(l, 0.212, 0.14).rotateZ(a).translate(x, y, 0.336));
    ridge(-0.27, -4, 5.01, 0);
    for (const d of [-1, 1]) {
      ridge(-0.07 + d * 0.52, -4 + d * 0.53, 1.58, d * 0.816);
      ridge(1.05 + d * 0.52, -4 + d * 1.07, 1.16, 0);
    }
    for (const [x, y, r] of [
      [-2.86, -4, 0.46],
      [2.1, -2.93, 0.293],
    ])
      stamp(cap, 8, rim(0, r, 0.243, 0.414, 0.043, 22).translate(x, y, 0));
    stamp(cap, 8, blank(0.6, 0.6, 0.19).translate(1.13, -5.07, 0.327));
    mark('▶', 2.78, -4, 1.19, 1.48);
  } else {
    mark('HDMI', 0, -2.19, 10, 1.83, -quarter);
    mark('◉─', 0, 5.62, 4.72, 1.83, Math.PI);
    const button = new Station(shop, ink, 'camera', 'wifi', [-62.24, -7.17, -16.02], [0, -quarter, 0]);
    base.add('Wireless gasket', 1, rim(2.28, 3.78, -0.91, 0.27, 0.22, 54).translate(1.1, -15.1, -0.42));
    button.ring('Wi-Fi button', 7, 0, 0, -0.8, 0, 2.97, 1.89, 0.62, 56);
    button.text('Wi-Fi button', 10, '((•))', 0, 0, 1.14, 3.78, 2.27);
  }
}

export const flashPivot: Point = [26.45, 27.79, -22.23],
  legLength = 11.65;
function flash(shop: Workshop, ink: Ink) {
  const station = (joint: Joint) => new Station(shop, ink, 'camera', joint);
  const bed = station('flashBase'),
    light = station('flashHead'),
    leg = station('flashLeg'),
    arm = station('flashArm');
  const frame = 'Flash well',
    head = 'Flash housing';
  const x = 26.45,
    z = -16.38;
  bed.box(frame, 11, x, 26.92, z, 26.08, 0.86, 15.53);
  for (const side of [-1, 1]) {
    bed.box(frame, 1, x + side * 12.84, 30.98, z, 0.4, 8.4, 15.65);
    bed.box(frame, 1, x, 30.98, z + 7.68 * side, 25.65, 8.4, 0.4);
    const xx = x + side * 10.64;
    const lever = 'Flash link ' + (side < 0 ? 'L' : 'R');
    leg.box(lever, 11, xx, flashPivot[1], flashPivot[2] + legLength / 2, 1.47, 1.31, legLength, 0.34);
    arm.box(
      'Flash yoke',
      11,
      xx - side * 1.42,
      flashPivot[1] + 0.4,
      flashPivot[2] + legLength / 2,
      1.33,
      1.4,
      legLength,
      0.39,
    );
    arm.add(
      'Flash yoke',
      15,
      rim(0, 0.659, -1.1, 1.1, 0.063, 26)
        .rotateY(quarter)
        .translate(xx - side * 1.42, flashPivot[1] + 0.4, flashPivot[2]),
    );
    for (const [j, d] of [0, legLength].entries()) {
      leg.add(
        lever,
        7,
        rim(0.46, 1.18, -0.86, 0.86, 0.13, 32)
          .rotateY(quarter)
          .translate(xx, flashPivot[1], flashPivot[2] + d),
      );
      leg.add(
        lever + ' pin ' + (j + 1),
        15,
        rim(0, 0.46, -1.36, 1.36, 0.09, 32)
          .rotateY(quarter)
          .translate(xx, flashPivot[1], flashPivot[2] + d),
      );
    }
  }
  light.box(head, 11, x, 31.56, z, 24.99, 6.97, 14.67, 0.89);
  light.box(head, 1, x, 35.16, z, 26.31, 0.43, 16.08, 0.18);
  light.box('Flash cap', 6, x, 35.361, z, 26.14, 0.51, 15.91, 0.23);
  light.add(head, 13, rim(0, 0.42, -9.4, 9.4, 0.07, 36).rotateY(quarter).translate(x, 35.14, -24.05));
  light.box('Reflector', 15, x, 31.39, -9.036, 21.9, 5.04, 0.69, 0.32);
  light.box('Xenon tube', stock.porcelain, x, 31.39, -8.679, 20.96, 4.43, 0.2, 0.093);
  for (let i = 0; i < 64; i++)
    light.box(
      'Fresnel lens',
      i % 2 ? stock.silk : stock.steelInk,
      x - 10.14 + i * 0.322,
      31.39,
      -8.556,
      0.263,
      4.28,
      0.18,
      0.081,
    );
  for (let i = 0; i < 3; i++)
    light.box('Fresnel lens', stock.silk, x, 30.43 + i * 0.95, -8.414, 20.44, 0.096, 0.144, 0.034);
}
export function serviceHardware(shop: Workshop, ink: Ink) {
  port(shop, ink, true);
  port(shop, ink, false);
  flash(shop, ink);
}
