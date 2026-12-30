import { gunzipSync } from 'three/examples/jsm/libs/fflate.module.js';

const CHUNK = 0x6000; // a multiple of three, so the base64 of the chunks joins without padding

function compressedBytes(packed: string): Uint8Array<ArrayBuffer> {
  const binary = atob(packed);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** For model factories whose build contract is synchronous. */
export function unpackSurfaceBytesSync(packed: string): Uint8Array {
  return gunzipSync(compressedBytes(packed));
}

/** Safari and iOS before 16.4 have WebGL2 but no DecompressionStream, so they use Three's own unzipper. */
export async function unpackSurfaceBytes(packed: string): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') return unpackSurfaceBytesSync(packed);
  const unzipped = new Blob([compressedBytes(packed)]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(unzipped).arrayBuffer());
}

/** Restores, character for character, the base64 stream `decodeSurfaces` reads from its gzip'd form. */
export async function unpackSurfaceStream(packed: string): Promise<string> {
  const bytes = await unpackSurfaceBytes(packed);
  const text: string[] = [];
  for (let at = 0; at < bytes.length; at += CHUNK) {
    text.push(btoa(String.fromCharCode(...bytes.subarray(at, at + CHUNK))));
  }
  return text.join('');
}
