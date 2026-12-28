import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { test } from 'node:test';
import { decodeSurfaces } from '../../src/demos/girl-character/surfaceCodec';
import { SURFACE_NODES, SURFACE_STREAM_GZIP } from '../../src/demos/warrior/surfaceData';
import { unpackSurfaceStream } from '../../src/demos/warrior/surfaceStream';

// Recorded from the uncompressed 51,812,662-byte surfaceData.ts before packing, at commit
// c513a4acbaca8cc71aeda085c15d0be2b05ca7ec (a shallow clone must fetch it).
const APPROVED_STREAM = 'cc74a96c0ae912a6405fbb2df2cb2f2e2ba624b984ebbf5682fccf06e0c8106c';
const APPROVED_ARRAYS = '71a6d1355c88b8dfb8ec3f5d81bd3ce1698b12432e9d822f76c7af4cd19b2a8e';

test('the packed surfaces restore the published stream and every array the model reads', async () => {
  const stream = await unpackSurfaceStream(SURFACE_STREAM_GZIP);
  assert.equal(createHash('sha256').update(stream).digest('hex'), APPROVED_STREAM);

  const surfaces = decodeSurfaces(stream, SURFACE_NODES);
  assert.equal(surfaces.length, 47);
  const hash = createHash('sha256');
  for (const { node, region, material, cellMillimetres, position, colour, index } of surfaces) {
    hash.update(JSON.stringify([node, region, material, cellMillimetres]));
    for (const array of [position, colour, index]) {
      hash.update(`${array.constructor.name}:${array.length};`);
      hash.update(Buffer.from(array.buffer, array.byteOffset, array.byteLength));
    }
  }
  assert.equal(hash.digest('hex'), APPROVED_ARRAYS);
});

test('a browser without DecompressionStream restores the same stream', async () => {
  const native = globalThis.DecompressionStream;
  Reflect.deleteProperty(globalThis, 'DecompressionStream');
  try {
    assert.equal(typeof DecompressionStream, 'undefined');
    const stream = await unpackSurfaceStream(SURFACE_STREAM_GZIP);
    assert.equal(createHash('sha256').update(stream).digest('hex'), APPROVED_STREAM);
  } finally {
    globalThis.DecompressionStream = native;
  }
});

test('the surface module stays under 25 MB', async () => {
  const { size } = await stat(new URL('../../src/demos/warrior/surfaceData.ts', import.meta.url));
  assert.ok(size < 25_000_000, `surfaceData.ts is ${size} bytes`);
});
