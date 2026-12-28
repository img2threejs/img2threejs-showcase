const CHUNK = 0x6000; // a multiple of three, so the base64 of the chunks joins without padding

/** Restores, character for character, the base64 stream `decodeSurfaces` reads from its gzip'd form. */
export async function unpackSurfaceStream(packed: string): Promise<string> {
  const binary = atob(packed);
  const zipped = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) zipped[i] = binary.charCodeAt(i);
  const unzipped = new Blob([zipped]).stream().pipeThrough(new DecompressionStream('gzip'));
  const bytes = new Uint8Array(await new Response(unzipped).arrayBuffer());
  const text: string[] = [];
  for (let at = 0; at < bytes.length; at += CHUNK) {
    text.push(btoa(String.fromCharCode(...bytes.subarray(at, at + CHUNK))));
  }
  return text.join('');
}
