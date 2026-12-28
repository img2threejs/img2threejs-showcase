// Repacks the Serpent Katana's baked head without changing a byte of what the model reads.
//   git show 51c59fd6f045e55a73c5d4bc48a85e4208b8185e:src/serpent-katana/data/head.bin > head-original.bin
//   node scripts/pack-serpent-head.mjs head-original.bin src/serpent-katana/data/head.bin
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { STRIDES, WIDTHS, restoreBytes } from '../src/serpent-katana/head-filter.js';
import { SIZES } from '../src/serpent-katana/model/god/clay-data-unpack.js';

const [input, output] = process.argv.slice(2);
if (!input || !output) throw new Error('Usage: pack-serpent-head.mjs <original head.bin> <output>');
const raw = gunzipSync(readFileSync(input));
const filtered = Buffer.from(raw);
const VIEWS = { 1: Uint8Array, 2: Uint16Array, 4: Uint32Array };

let offset = 0;
SIZES.forEach((length, i) => {
  const width = WIDTHS[i % 7];
  const stride = STRIDES[i % 7];
  const count = length / stride;
  assert.ok(Number.isInteger(count), 'array length does not fit its stride');
  offset = Math.ceil(offset / 4) * 4;
  const values = new VIEWS[width](raw.buffer.slice(raw.byteOffset + offset, raw.byteOffset + offset + length * width));
  const bits = 8 * width;
  for (let part = 0; part < stride; part++) {
    let previous = 0;
    for (let j = 0; j < count; j++) {
      const value = values[j * stride + part];
      // The difference in the array's own width, as a signed number.
      const difference = ((value - previous) << (32 - bits)) >> (32 - bits);
      previous = value;
      const folded = (difference << 1) ^ (difference >> 31);
      for (let byte = 0; byte < width; byte++) filtered[offset + byte * length + part * count + j] = folded >>> (8 * byte);
    }
  }
  offset += length * width;
});
assert.equal(offset, raw.length, 'the file holds exactly these arrays');

const restored = Buffer.from(restoreBytes(filtered.buffer.slice(filtered.byteOffset, filtered.byteOffset + filtered.length), SIZES));
assert.ok(restored.equals(raw), 'the filtered bytes do not restore the original');
const packed = gzipSync(filtered, { level: 9 });
writeFileSync(output, packed);
console.log(`${raw.length} bytes unpacked; ${packed.length} bytes packed`);
