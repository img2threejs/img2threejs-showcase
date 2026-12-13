import * as THREE from 'three';
const clamp = THREE.MathUtils.clamp;

export function featherRandom(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

const offset = (x, size) => clamp(x, 0, size - 1);
function bilinear(data, w, h, stride, channel, u, v, decode) {
  const x = u * w - .5, y = v * h - .5;
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const col0 = offset(x0, w), col1 = offset(x0 + 1, w);
  const row0 = offset(y0, h) * w, row1 = offset(y0 + 1, h) * w;
  const a = decode(data[(row0 + col0) * stride + channel]);
  const b = decode(data[(row0 + col1) * stride + channel]);
  const c = decode(data[(row1 + col0) * stride + channel]);
  const d = decode(data[(row1 + col1) * stride + channel]);
  return THREE.MathUtils.lerp(THREE.MathUtils.lerp(a, b, fx), THREE.MathUtils.lerp(c, d, fx), fy);
}

/** Read the same UV orientation and linear colour that the model's material uses. */
export function baseColourSampler(texture) {
  const image = texture.image;
  const { width, height } = image;
  let data = image.data;
  if (!data) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' });
    ctx.drawImage(image, 0, 0);
    data = ctx.getImageData(0, 0, width, height).data;
  }
  const colour = new THREE.Color();
  const lut = Float32Array.from({ length: 256 }, (_, i) => colour.setRGB(i / 255, i / 255, i / 255, texture.colorSpace || THREE.LinearSRGBColorSpace).r);
  const decode = value => lut[value];
  const temp = new THREE.Vector2();
  texture.updateMatrix();
  return (u, v) => {
    texture.transformUv(temp.set(u, v));
    return [0, 1, 2].map(channel => bilinear(data, width, height, 4, channel, temp.x, temp.y, decode));
  };
}
export const GUIDE_ROWS = 9;
export function cardVertex(card, u, v, row, out) {
  const x = u - .5;
  const cup = card.cup ?? .10;
  const arch = card.cup ? .042 : .014;
  let height = card.heights?.[row] ?? 0;
  return out.copy(card.root)
    .addScaledVector(card.direction, card.length * v)
    .addScaledVector(card.across, card.width * (x + card.bend * v * v))
    .addScaledVector(card.normal, height + card.length * (card.lift * v * v + arch * Math.sin(Math.PI * v))
      - card.width * cup * x * x * Math.sin(Math.PI * v));
}
export const FEATHER_TYPES = Object.freeze({ primary: 0, secondary: 1, covert: 2, tail: 3, crest: 4, contour: 5 });
