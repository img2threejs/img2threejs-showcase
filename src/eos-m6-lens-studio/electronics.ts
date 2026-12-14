import type { Workshop } from './archive';
import type { Ink } from './ink';
import { Station, blank, stock, panel, shell, hole } from './fabrication';
import { fasteners, boreRadius } from './fasteners';

// An illustrated internal stack. The carriers, pads and screw registers use
// the same metric frame as the exterior. Routing is illustrative, not a PCB
// layout for manufacture. A component package remains one removable object.
export function electronics(shop: Workshop, ink: Ink) {
  const C = stock;
  function laminate(name: string, x: number, y: number, z: number, w: number, h: number) {
    const face = new Station(shop, ink, 'camera', 'board', [x, y, z], [0, Math.PI, 0]);
    const outline = panel(w, h, 1.14);
    for (const s of fasteners.filter((f) => f.carrier === name)) {
      const a = x - s.seat[0],
        b = s.seat[1] - y,
        r = boreRadius(s);
      hole(outline, a, b, r + 0.104);
      face.ring(name, 53, a, b, -0.18, r + 0.029, r + 0.49, 0.21, 0.027, 28);
      face.ring(name, C.copper, a, b, -1.04, r, r + 0.16, 0.95, 0.06, 26);
    }
    face.add(name, C.pcb, shell(outline, 0.92, 0.06).translate(0, 0, -0.98));
    return face;
  }
  const main = 'Logic board',
    cam = 'Sensor backplane';
  const board = laminate(main, 12.75, -0.8, -23.46, 53.7, 41.85);
  const back = laminate(cam, 0, 0, -18.95, 32.64, 25.17);
  back.box('Readout shield', C.solder, 0, 0, 0.51, 24, 17, 0.99, 0.37);
  back.box('Readout shield', 11, 0, 0, 1.012, 23.21, 16.5, 0.22);
  back.text('Readout shield', 139, 'APS-C', 0, 0.7, 1.15, 10.72, 2.21);
  for (const side of [-1, 1])
    for (let i = 0; i < 27; i++)
      back.box(cam, 53, -11.48 + i * 0.88, side * 10.19, 0.076, 0.43, 1.32, 0.13, 0);
  function trace(points: number[][]) {
    for (let i = 1; i < points.length; i++) {
      const [a, b] = points[i - 1],
        [c, d] = points[i];
      const line = blank(Math.hypot(c - a, d - b) + 0.05, 0.113, 0.026, 0);
      board.add(
        main,
        C.mask,
        line.rotateZ(Math.atan2(d - b, c - a)).translate((a + c) * 0.5, (b + d) * 0.5, 0.012),
      );
    }
  }
  for (let i = 0; i < 21; i++) {
    const k = i * 0.484;
    trace([
      [-22.5, 9 - k],
      [-18.14 - k * 0.5, 9 - k],
      [-11.2 - k * 0.5, 2.06 - k],
      [9, 2.06 - k],
      [19.18, 12.24 - k],
      [22, 12.24 - k],
    ]);
    trace([
      [-17.44 + k * 0.54, 18.76],
      [-17.44 + k * 0.54, 11.63 - k * 0.8],
      [-8.6 + k * 0.54, 2.79 - k * 0.8],
      [-8.6 + k * 0.54, -18.44],
    ]);
  }
  for (let i = 0; i < 14; i++) {
    const k = 0.474 * i;
    trace([
      [2 + k, -19],
      [2 + k, -13.38],
      [17 + k, -0.18],
      [17 + k, 16.2],
    ]);
  }
  function chip(
    name: string,
    mark: string,
    serial: string,
    x: number,
    y: number,
    w: number,
    h: number,
    n: number,
  ) {
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2,
        dx = Math.cos(a),
        dy = Math.sin(a);
      const side = i % 2 ? h : w,
        span = i % 2 ? w : h;
      for (let j = 0; j < n; j++) {
        const k = ((j - (n - 1) / 2) * span * 0.88) / n;
        const px = x + dx * (side / 2 + 0.39) - dy * k,
          py = y + dy * (side / 2 + 0.39) + dx * k;
        board.add(main, C.copper, blank(0.96, 0.227, 0.061, 0).rotateZ(a).translate(px, py, 0.034));
        board.add(
          name,
          C.solder,
          blank(0.84, 0.168, 0.154, 0)
            .rotateZ(a)
            .translate(px - 0.111 * dx, py - 0.111 * dy, 0.147),
        );
      }
    }
    board.box(name, 7, x, y, 0.51, w, h, 0.93, 0.201);
    board.ring(name, 1, x - w * 0.39, y + h * 0.39, 0.95, 0, 0.256, 0.054, 0.01, 12);
    board.text(name, 139, mark, x, y + h * 0.087, 1.009, w * 0.78, h * 0.157);
    board.text(name, 139, serial, x, y - h * 0.12, 1.01, w * 0.59, h * 0.076);
  }
  chip('Image processor', 'DIGIC 7', 'CANON', 0, 2.43, 13.26, 13.26, 23);
  chip('Buffer memory', 'SDRAM', 'M6', -13.96, 3.01, 7.67, 10.62, 13);
  chip('Timing IC', 'CTRL', 'CMOS', 14.27, 1.68, 6.89, 6.89, 9);
  chip('Power IC', 'DC', '7.2V', -15.66, -9.77, 7.7, 5.01, 9);
  board.box('RF shield', C.solder, 12.66, -11.74, 0.413, 12.94, 10.26, 0.81, 0.23);
  board.box('RF shield', 15, 12.66, -11.74, 0.894, 12.42, 9.76, 0.22, 0.107);
  board.text('RF shield', 139, 'WLAN', 12.66, -11.74, 1.046, 7.4, 1.92);
  for (let i = 0; i < 4; i++)
    board.ring('RF shield', 50, 7.65 + i * 3.34, -15.11, 1, 0.18, 0.36, 0.049, 0.016, 14);
  // Individual packages can be removed. Solder lands stay on the board.
  let id = 0;
  for (const [x, y, count, dx, dy] of [
    [-4.7, -7.53, 7, 1.43, 0],
    [-4.7, -10.83, 7, 1.43, 0],
    [9.58, 8.22, 8, 1.38, 0],
    [-18.56, 11.72, 9, 1.26, 0],
    [21.57, -14.94, 8, 0, 1.42],
    [-22.53, -12.39, 7, 0, 1.46],
    [-7.41, 13.41, 9, 1.42, 0],
  ]) {
    for (let j = 0; j < count; j++) {
      const px = x + j * dx,
        py = y + j * dy;
      const name = (id % 3 ? 'Capacitor C' : 'Resistor R') + ++id;
      const part = (l: string, f: number, z: number, w: number, h: number, d: number, t = 0) =>
        board.add(
          l,
          f,
          blank(w, h, d, 0)
            .rotateZ(dy ? Math.PI / 2 : 0)
            .translate(px - (dy ? t : 0), py + (dy ? 0 : t), z),
        );
      part(name, id % 3 === 1 ? 11 : C.porcelain, 0.39, 0.85, 1.39, 0.61);
      for (const k of [-1, 1]) {
        part(main, 53, 0.064, 0.96, 0.64, 0.12, k * 0.8);
        part(name, C.solder, 0.41, 0.85, 0.31, 0.61, k * 0.841);
      }
    }
  }
  for (let i = 0; i < 21; i++) {
    const x = -17.8 + 1.59 * i;
    board.ring(main, 53, x, -18.48, 0.041, 0.19, 0.374, 0.044, 0.018, 12);
    board.ring(main, 1, x, -18.48, 0.043, 0, 0.192, 0.044, 0.018, 10);
  }
  for (const [i, [x, y, n]] of [
    [11.83, 16.24, 18],
    [-3.24, 17.36, 13],
    [-1.84, -14.97, 12],
  ].entries()) {
    const name = 'Flex latch ' + (i + 1),
      cable = 'Ribbon ' + (i + 1),
      w = n * 0.493;
    board.box(name, C.porcelain, x, y, 0.418, w + 1.31, 2.29, 0.79, 0.146);
    board.box(name, 29, x, y - 0.61, 0.849, w + 0.971, 1.27, 0.41);
    const sign = y > 0 ? 1 : -1;
    board.box(cable, C.cable, x, y + 2.61 * sign, 0.546, w, 5.21, 0.162);
    for (let k = 0; k < n; k++) {
      const xx = x + (k - (n - 1) / 2) * 0.492;
      board.box(cable, C.copper, xx, y + 2.7 * sign, 0.638, 0.21, 4.97, 0.062, 0);
      board.box(name, 53, xx, y + 0.41, 0.88, 0.267, 0.86, 0.23, 0);
    }
  }
  board.text(main, C.silk, 'EOS  M6', -14.22, -15.02, 0.044, 8.9, 1.76);
  board.text(main, C.silk, 'J1', 21.33, 15.86, 0.042, 1.7, 0.97);
  const front = new Station(shop, ink, 'camera', 'board');
  for (const s of [-1, 1]) {
    front.box('Shutter rail ' + (s === 1 ? 'R' : 'L'), 7, s * 13.41, 0.16, -5.43, 1.31, 18.25, 0.9, 0.18);
    front.box('Shutter rail ' + (s === 1 ? 'R' : 'L'), 13, s * 13.41, 0.16, -4.942, 0.51, 17.96, 0.19);
  }
  const shutter = new Station(shop, ink, 'camera', 'curtain');
  for (let i = 0; i < 5; i++) {
    const leaf = 'Shutter leaf ' + (i + 1);
    shutter.box(leaf, 11, 0, 14.23 + i * 3.44, -5.01 + i * 0.049, 25.74, 3.57, 0.093, 0.023);
    shutter.box(leaf, 1, 0, 12.55 + i * 3.44, -4.964 + i * 0.049, 25.69, 0.13, 0.088, 0.022);
  }
}
