// Stores an encoded surface or mesh stream compressed, without changing a byte of what the model reads.
// To regenerate the Warrior payload, fetch its original commit if it is not present locally:
//   git fetch --depth=1 origin c513a4acbaca8cc71aeda085c15d0be2b05ca7ec
//   git show c513a4acbaca8cc71aeda085c15d0be2b05ca7ec:src/demos/warrior/surfaceData.ts > surface-original.ts
//   node scripts/pack-warrior-surfaces.mjs surface-original.ts src/demos/warrior/surfaceData.ts
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';

const [input, output] = process.argv.slice(2);
if (!input || !output) throw new Error('Usage: pack-warrior-surfaces.mjs <original stream module> <output>');
const source = readFileSync(input, 'utf8');
const stream = /\nexport const (SURFACE_STREAM|MESH_STREAM) =\s*'([A-Za-z0-9+/=]+)';\s*$/.exec(source);
assert.ok(stream, 'expected a single base64 surface or mesh stream at the end of the module');
const [, name, text] = stream;

const raw = Buffer.from(text, 'base64');
assert.equal(raw.toString('base64'), text, 'the stream does not survive base64');
const packed = gzipSync(raw, { level: 9 });
assert.ok(gunzipSync(packed).equals(raw), 'the packed stream does not restore the original');

const text64 = packed.toString('base64');
const line = /base64 in this file {3}[\d.]+ MB/;
const head = source.slice(0, stream.index + 1).replace(line, `gzip'd base64 here    ${(text64.length / 1e6).toFixed(2)} MB`);
writeFileSync(output, `${head}/** Gzip of the original stream, in base64. See scripts/pack-warrior-surfaces.mjs. */
export const ${name}_GZIP =
  '${text64}';
`);
console.log(`${raw.length} bytes unpacked; ${packed.length} bytes packed`);
