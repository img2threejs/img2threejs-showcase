import * as T from 'three';
export const tau = 2 * Math.PI;
type Row = [radius: number, z: number];
export const turn = (profile: Row[], segments = 160) => {
  const g = new T.LatheGeometry(
    profile.map(([r, z]) => new T.Vector2(r, z)),
    segments,
  );
  return g.rotateX(Math.PI / 2);
};
export function rim(inner: number, r: number, a: number, b: number, bev = 0.09, segments = 144) {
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
