/** Offline editor for the measured surfaces. Never included in the gallery bundle.
 * Keep full precision here so unchanged parts retain their exact quantisation grid. */
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { readPieces, type Finish } from '../../src/eos-m6-lens-studio/archive';
import { editorial } from '../../src/eos-m6-lens-studio/parts';

const original = fileURLToPath(
  new URL('../../src/eos-m6-lens-studio/assets/surfaces.bin', import.meta.url),
);
type Row = { key: number; finish: number; name: string };
type Manifest = { palette: Finish[]; pieces: Row[] };
interface Geometry {
  positionsMm: number[];
  normals: number[];
  uv?: number[];
  triangles: number[];
  occlusion: number[];
}

function unpack(dir: string, source: string) {
  const bytes = Uint8Array.from(gunzipSync(readFileSync(source)));
  const { palette, pieces } = readPieces(bytes.buffer, Float64Array);
  mkdirSync(dir);
  const rows = pieces.map(({ key, finish, p, n, uv, indices, light }, i) => {
    const name = String(i).padStart(3, '0') + '-' + editorial(key, finish).join('-') + '.json';
    const data: Geometry = {
      positionsMm: Array.from(p),
      normals: Array.from(n),
      uv: uv && Array.from(uv),
      triangles: Array.from(indices),
      occlusion: Array.from(light),
    };
    writeFileSync(join(dir, name), JSON.stringify(data) + '\n', { flag: 'wx' });
    return { key, finish, name };
  });
  writeFileSync(join(dir, 'index.json'), JSON.stringify({ palette, pieces: rows }, null, 2) + '\n', {
    flag: 'wx',
  });
  console.log(rows.length, 'surfaces in', dir);
}

function pack(dir: string, target: string) {
  const read = (name: string) => JSON.parse(readFileSync(join(dir, name), 'utf8'));
  const { palette, pieces }: Manifest = read('index.json');
  assert(pieces.length && palette.length >= 125 && palette.length <= 256, 'Check the shader palette');
  for (const p of palette)
    assert(
      p.length === 5 && p.every((v, i) => Number.isFinite(v) && v >= 0 && v <= (i < 3 ? 255 : 1)),
      'Invalid finish',
    );
  const blocks: Buffer[] = [];
  const list = pieces.map(({ name, key, finish }) => {
    assert(/^[a-z0-9-]+\.json$/i.test(name), 'Expected a local piece filename');
    assert(Number.isInteger(key) && key >= 0 && Number.isInteger(finish) && palette[finish], name);
    const { positionsMm: p, normals, uv, triangles, occlusion }: Geometry = read(name);
    const count = p.length / 3;
    assert(Number.isInteger(count) && count > 0 && count < 65536, name + ' vertex count');
    assert(
      normals.length === p.length && occlusion.length === count && (!uv || uv.length === count * 2),
      name + ' attributes',
    );
    assert(
      triangles.length &&
        triangles.length % 3 === 0 &&
        triangles.every((i) => Number.isInteger(i) && i >= 0 && i < count),
      name + ' triangle indices',
    );
    assert(
      occlusion.every((v) => Number.isInteger(v) && v >= 0 && v <= 255),
      name + ' occlusion',
    );
    const min = [Infinity, Infinity, Infinity],
      max = [-Infinity, -Infinity, -Infinity];
    p.forEach((x, i) => {
      assert(Number.isFinite(x), name + ' coordinate');
      min[i % 3] = Math.min(min[i % 3], x);
      max[i % 3] = Math.max(max[i % 3], x);
    });
    const span = max.map((v, j) => v - min[j]);

    // Each attribute column is stored as successive differences modulo 65536.
    function column(n: number, sample: (i: number) => number) {
      const bytes = Buffer.alloc(n * 2);
      let prev = 0;
      for (let i = 0; i < n; i++) {
        const cur = Math.round(sample(i));
        bytes.writeUInt16LE((cur - prev) & 65535, i * 2);
        prev = cur;
      }
      blocks.push(bytes);
    }
    for (let j = 0; j < 3; j++) column(count, (i) => ((p[3 * i + j] - min[j]) * 65535) / (span[j] || 1));
    assert(
      normals.every((v) => Number.isFinite(v) && Math.abs(v) <= 1),
      name + ' normals',
    );
    for (let j = 0; j < 3; j++) column(count, (i) => normals[3 * i + j] * 16383);
    if (uv) {
      assert(
        uv.every((v) => Number.isFinite(v) && v >= -32 && Math.round(v * 1024) < 32768),
        name + ' UV',
      );
      for (let j = 0; j < 2; j++) column(count, (i) => uv[2 * i + j] * 1024);
    }
    column(triangles.length, (i) => triangles[i]);
    const light = Buffer.alloc(count + (count & 1), 255);
    light.set(occlusion);
    blocks.push(light);
    return [key, finish, count, triangles.length, uv ? 1 : 0, ...min, ...span];
  });
  const total = blocks.reduce((sum, b) => sum + b.length, 0);
  const header = Buffer.from(JSON.stringify({ list, palette, total }));
  assert(header.length <= 200000, 'Too many pieces for the studio decoder');
  const prefix = Buffer.alloc(4);
  prefix.writeUInt32LE(header.length);
  const raw = Buffer.concat([prefix, header, Buffer.alloc(header.length & 1), ...blocks]);
  const result = gzipSync(raw, { level: 8 });
  writeFileSync(target, result, { flag: 'wx' });
  console.log(list.length, 'surfaces,', result.length, 'bytes in', target);
}

const [command, directory, file] = process.argv.slice(2);
if (command === 'unpack' && directory) unpack(directory, file || original);
else if (command === 'pack' && directory && file) pack(directory, file);
else throw Error('Use unpack <new-directory> [source] or pack <directory> <new-file>');
