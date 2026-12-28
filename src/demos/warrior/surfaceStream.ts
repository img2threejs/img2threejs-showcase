const CHUNK = 0x6000; // a multiple of three, so the base64 of the chunks joins without padding

/** Safari and iOS before 16.4 have WebGL2 but no DecompressionStream, so they load Three's own unzipper. */
async function gunzip(zipped: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    const { gunzipSync } = await import('three/examples/jsm/libs/fflate.module.js');
    return gunzipSync(zipped);
  }
  const unzipped = new Blob([zipped]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(unzipped).arrayBuffer());
}

/** Restores, character for character, the base64 stream `decodeSurfaces` reads from its gzip'd form. */
export async function unpackSurfaceStream(packed: string): Promise<string> {
  const binary = atob(packed);
  const zipped = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) zipped[i] = binary.charCodeAt(i);
  const bytes = await gunzip(zipped);
  const text: string[] = [];
  for (let at = 0; at < bytes.length; at += CHUNK) {
    text.push(btoa(String.fromCharCode(...bytes.subarray(at, at + CHUNK))));
  }
  return text.join('');
}
