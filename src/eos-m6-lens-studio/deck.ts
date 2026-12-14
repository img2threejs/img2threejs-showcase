import * as T from 'three';
import type { Workshop } from './archive';
import type { Ink } from './ink';
import { shell } from './fabrication';

// The two microphone apertures straddle the shoe. Height differs between
// the switch and flash shoulders.
export const microphones = [
  { x: -14.55, y: 34.54 },
  { x: 12.63, y: 35.31 },
];
export function micOutline(x: number) {
  const points = [];
  for (const half of [0, 1])
    for (let i = 0; i <= 8; i++) {
      const a = Math.PI * (half + i / 8 - 0.5);
      points.push(
        new T.Vector2(x + (half ? -0.41 : 0.41) + 0.361 * Math.cos(a), -7.89 + 0.361 * Math.sin(a)),
      );
    }
  return points;
}

export function deckMarks(shop: Workshop, ink: Ink) {
  shop.item('Magnesium deck', () => {
    for (const mic of microphones) {
      const opening = new T.Shape(micOutline(mic.x));
      const liner = shell(opening, 0.73, 0.009)
        .rotateX(Math.PI / 2)
        .translate(0, mic.y - 0.105, 0);
      shop.detail('camera', 'deck', liner, 1);
    }
    // The focal-plane glyph is printed on the sloping shoulder, level
    // with the sensor plane. Bend the line and circle to the local slope.
    const print = (g: T.BufferGeometry) => {
      const a = g.attributes.position;
      for (let i = 0; i < a.count; i++) {
        const x = a.getX(i) + 12.65,
          z = a.getY(i) - 18;
        const y = Math.min(
          35.3128 + 0.0873 * (x - 12.5) - 0.0014 * (z + 18),
          35.34 + 0.0302 * (x - 13) + 0.0016 * (z + 18),
          35.368 + 0.0066 * (x - 14),
        );
        a.setXYZ(i, x, y + 0.016, z);
      }
      g.computeVertexNormals();
      shop.detail('camera', 'deck', g, 29);
    };
    print(new T.RingGeometry(0.548, 0.89, 64).rotateX(Math.PI));
    print(new T.PlaneGeometry(3.22, 0.283, 32).rotateX(Math.PI));
  });
  ink.transfer('deck', 'Magnesium deck', 4, 8, [27.88, 30.9, -3.73], 21.1, 5.39);
  ink.transfer('finder', 'Finder cap', 62, 71, [-0.205, 54.059, -4.49], 13.05, 3.32);
  // The M-Fn cap is pitched forward. Its label travels with the button.
  shop.item('M-Fn button', () =>
    ink.line(
      'camera',
      'function',
      8,
      'M-Fn',
      4.59,
      2.13,
      (u, v) => [-54 - u, 33.57 - 0.05 * u - 0.24 * v - 0.005 * u * u, -4 + v],
      16,
    ),
  );
}
