import type { Workshop } from './archive';
import type { Ink } from './ink';
import { Station, panel, shell, hole } from './fabrication';

// The EVF foot slides in from the display side. The tongue is 15.24 mm
// wide, the inner slider is 12.97 mm wide. Keep both guideways clear.
// The outer rails stand about 1.4 mm proud of the silver shoulder
// in the frontal M6 photograph. The shoe and the foot share this seat.
export const shoeInset = 0.76;
const axis = -0.73;
export const shoeScrews = [axis - 3.63, axis + 3.63];
export const shoeY = 36.07;
export const shoeZ = -11.43;
export function accessoryShoe(shop: Workshop, ink: Ink) {
  const shoe = new Station(shop, ink, 'camera', 'shoe', [axis, 0, 0], [-Math.PI / 2, 0, 0]);
  const frame = 'Accessory shoe',
    bed = 'Shoe bed';
  shoe.box(frame, 1, 0, 16.35, 35.014, 21.66, 22.44, 1.07, 0.29);
  shoe.box(frame, 13, 0, 16.39, 35.544, 21.41, 22.26, 0.205, 0.086);
  // Pressed retaining plate surrounding the dark trigger terminal.
  const cover = panel(15.92, 20.97, 0.42);
  hole(cover, 0, 1.55, 4.22);
  shoe.add(bed, 13, shell(cover, 0.348, 0.041).translate(0, 16.58, 35.681));
  shoe.ring('Centre contact', 1, 0, 18.13, 35.649, 0, 4.178, 0.387);
  shoe.ring('Centre contact', 7, 0, 18.13, 35.977, 1.969, 4.026, 0.112);
  shoe.ring('Centre contact', 13, 0, 18.13, 36.022, 0, 1.914, 0.154);
  // Keep the retainer fingers below the slide path of the finder.
  for (let i = 0; i < 8; i++)
    shoe.box('Shoe contact ' + (i + 1), 25, -3.54 + i * 1.011, 7.89, 36.183, 0.607, 1.16, 0.176, 0.05);
  shoe.box(frame, 1, 0, 7.97, 36.217, 9.06, 1.46, 0.064, 0.026);
  shoe.box(frame, 23, 0, 6.513, 36.228, 20.95, 2.075, 1.226, 0.127);
  shoe.box(frame, 5, 0, 5.747, 36.814, 20.94, 0.58, 0.126, 0.053);
  shoe.box(bed, 7, 0, 22.65, 36.042, 7.65, 8.85, 0.103, 0.041);
  shoe.ring(bed, 1, 0, 11.72, 36.082, 0, 1.175, 0.062);
  shoe.ring(bed, 13, 0, 11.72, 36.14, 0.97, 1.166, 0.041, 0.014);
  for (const side of [-1, 1]) {
    const rail = (side < 0 ? 'Left' : 'Right') + ' guide rail',
      leaf = (side < 0 ? 'Left' : 'Right') + ' spring';
    const x = side * 8.98;
    shoe.box(rail, 13, x, 16.81, 36.334, 2.101, 21.536, 1.453, 0.133);
    shoe.box(rail, 23, side * 8.534, 16.847, 37.289, 3.84, 21.54, 0.522, 0.161);
    shoe.box(rail, 5, side * 10.343, 16.85, 36.45, 0.415, 21.51, 1.99, 0.17);
    shoe.box(leaf, 51, side * 7.371, 16.77, 36.997, 1.21, 18.77, 0.104, 0.048);
    shoe.box(leaf, 5, side * 6.668, 16.856, 37.246, 0.147, 21.19, 0.286, 0.06);
    shoe.box(rail, 23, side * 8.48, 7.015, 37.096, 3.805, 1.608, 0.66, 0.199);
    shoe.box(bed, 1, side * 4.996, 21.401, 36.106, 1.084, 2.206, 0.132, 0.066);
    for (let row = 0; row < 2; row++) {
      const pin = 'Sync pin ' + (1 + (side === 1 ? 2 : 0) + row);
      const px = side * 2.146,
        py = 21.64 + row * 3.53;
      shoe.ring(pin, 1, px, py, 36.073, 0, 1.266, 0.089);
      shoe.ring(pin, 23, px, py, 36.148, 0, 0.969, 0.184, 0.061);
    }
  }
}
