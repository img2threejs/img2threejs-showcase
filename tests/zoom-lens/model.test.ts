import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { detailPose, lensParts, zoomRepeat } from '../../src/demos/zoom-lens/parts';
import reference from './reference.json';

const near = (actual: number, expected: number, label: string) =>
  assert(Math.abs(actual - expected) <= 1e-5, `${label}: expected ${expected}, got ${actual}`);

function compare(actual: unknown, expected: unknown, label: string) {
  if (typeof expected === 'number') {
    assert.equal(typeof actual, 'number', label);
    near(actual as number, expected, label);
  } else if (expected !== null && typeof expected === 'object') {
    assert(actual !== null && typeof actual === 'object', label);
    assert.equal(Array.isArray(actual), Array.isArray(expected), label);
    assert.deepEqual(Object.keys(actual).sort(), Object.keys(expected).sort(), label);
    for (const [key, value] of Object.entries(expected)) compare(Reflect.get(actual, key), value, `${label}.${key}`);
  } else assert.equal(actual, expected, label);
}

test('section and repeat geometry', () => {
  assert(process.env.ZOOM_PIN, 'ZOOM_PIN must point to the independently generated pin directory');
  const source = readFileSync(`${process.env.ZOOM_PIN}/lens-parts.mjs`, 'utf8');
  assert.equal(Buffer.byteLength(source), 8365);
  assert.equal(createHash('sha256').update(source).digest('hex'), reference.sha256['lens-parts.mjs']);
  const oracle = JSON.parse(source.slice('export default '.length, source.lastIndexOf(';')));
  const zoomRibs = zoomRepeat(48);
  const actual = { ...lensParts, repeats: { ...lensParts.repeats, zoomRibs } };
  if (process.env.ZOOM_NEGATIVE === 'half-pitch') {
    actual.repeats.zoomRibs = { ...zoomRibs, placement: { ...zoomRibs.placement, radius: zoomRibs.placement.radius / 2 } };
  }
  compare(actual, oracle, 'pinned descriptors');
  for (const count of [48, 72, 108]) {
    const repeat = zoomRepeat(count);
    assert.equal(repeat.count, count);
    near(repeat.placement.radius / 2, 33.94, 'pitch');
    near(repeat.instanceScale[2], 0.385 * Math.PI * 2 * (33.94 - 1.76 / 2) / count, 'tangential width');
    assert.deepEqual(repeat.instanceScale.slice(0, 2), [1.76, 22.2]);
  }
  for (const bad of [47, 109, 48.5, NaN, Infinity, -Infinity]) assert.throws(() => zoomRepeat(bad), RangeError);
});

test('absolute cap pose', () => {
  const ramp = (t: number, min: number, max: number) => {
    const f = Math.min(1, Math.max(0, (t - min) / (max - min)));
    return f * f * (3 - 2 * f);
  };
  const samples = [0, .22, .43, .56, .72, .929, .93, 1];
  for (const t of [...samples, ...samples.reverse()]) {
    const actual = detailPose(t);
    if (process.env.ZOOM_NEGATIVE === 'swap-lift') [actual.y, actual.z] = [actual.z, actual.y];
    compare(actual, {
      pinch: .86 * (ramp(t, 0, .22) - ramp(t, .43, .72)),
      y: 62 * ramp(t, .45, .9), z: 19 * ramp(t, .14, .56), visible: t < .93,
    }, `detail(${t})`);
  }
  for (const bad of [-.01, 1.01, NaN, Infinity, -Infinity]) assert.throws(() => detailPose(bad), RangeError);
});
