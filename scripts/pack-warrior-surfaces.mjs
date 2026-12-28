// Stores the Warrior's encoded surfaces compressed, without changing a byte of what the model reads.
// The original is in the commit before this script; a shallow clone must fetch that commit first:
//   git fetch --depth=1 origin c513a4acbaca8cc71aeda085c15d0be2b05ca7ec
//   git show c513a4acbaca8cc71aeda085c15d0be2b05ca7ec:src/demos/warrior/surfaceData.ts > surface-original.ts
//   node scripts/pack-warrior-surfaces.mjs surface-original.ts src/demos/warrior/surfaceData.ts
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';

const [input, output] = process.argv.slice(2);
if (!input || !output) throw new Error('Usage: pack-warrior-surfaces.mjs <original surfaceData.ts> <output>');
const source = readFileSync(input, 'utf8');
const mark = 'export const SURFACE_STREAM =';
const at = source.indexOf(mark);
assert.ok(at > 0, 'no SURFACE_STREAM in the original');
const [, text] = source.slice(at + mark.length).match(/^\s*'([A-Za-z0-9+/=]+)';\s*$/) ?? [];
assert.ok(text, 'SURFACE_STREAM is not one base64 string');

const raw = Buffer.from(text, 'base64');
assert.equal(raw.toString('base64'), text, 'the stream does not survive base64');
const packed = gzipSync(raw, { level: 9 });
assert.ok(gunzipSync(packed).equals(raw), 'the packed stream does not restore the original');

const text64 = packed.toString('base64');
const line = /base64 in this file {3}[\d.]+ MB/;
assert.match(source.slice(0, at), line);
const head = source.slice(0, at).replace(line, `gzip'd base64 here    ${(text64.length / 1e6).toFixed(2)} MB`);
writeFileSync(output, `${head}/** The stream, gzip'd and then base64; unpackSurfaceStream restores it. See scripts/pack-warrior-surfaces.mjs. */
export const SURFACE_STREAM_GZIP =
  '${text64}';
`);
console.log(`${raw.length} bytes unpacked; ${packed.length} bytes packed`);
