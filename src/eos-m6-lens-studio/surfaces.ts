import * as T from 'three';
import { recover } from './archive';
import dataUrl from './assets/surfaces.bin?url';
import leatherUrl from './assets/pebble.png';
import metalUrl from './assets/satin.png';

/** Vite emits all three dependencies next to the studio chunk. The binary holds
 * delta-coded surface measurements, independent of the renderer and its materials.
 * Stream the gzip body so a route change can abort both transfer and decoding. */
async function readSurfaces(signal: AbortSignal) {
  const response = await fetch(dataUrl, { signal });
  if (!response.ok || !response.body) throw new Error('Missing EOS M6 surface data');
  const decoded = response.body.pipeThrough(new DecompressionStream('gzip'), { signal });
  const buffer = await new Response(decoded).arrayBuffer();
  signal.throwIfAborted();
  return recover(buffer);
}

async function finish(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error('Missing camera finish');
  const blob = await response.blob();
  signal.throwIfAborted();
  // Retain the source for WebGL context restoration, release the temporary URL.
  const objectUrl = URL.createObjectURL(blob);
  const image = new Image();
  try {
    image.src = objectUrl;
    await image.decode();
    signal.throwIfAborted();
    const texture = new T.Texture(image);
    texture.flipY = false;
    texture.wrapS = texture.wrapT = T.RepeatWrapping;
    texture.anisotropy = 4;
    texture.needsUpdate = true;
    return texture;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function loadSurfaces(signal: AbortSignal) {
  const [shop, pebble, satin] = await Promise.all([
    readSurfaces(signal),
    finish(leatherUrl, signal),
    finish(metalUrl, signal),
  ]);
  return { shop, pebble, satin };
}
