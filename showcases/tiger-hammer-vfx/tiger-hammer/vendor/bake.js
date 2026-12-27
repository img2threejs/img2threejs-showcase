// Forms sculpted from distance fields take seconds to mesh, so build.mjs makes them once and ships them
// in the page. Without a pack (as inside the bake itself) they are simply made on the spot.
import * as THREE from 'three';

export const baked = (key, make) => {
  const store = globalThis.__BAKED;
  if (store && key in store) return store[key];
  const value = make();
  globalThis.__RECORD?.(key, value);
  return value;
};

const KINDS = { Float32Array, Int8Array, Uint8Array, Int16Array, Uint16Array, Int32Array };

// Geometry -> compact typed arrays: positions in 16 bits over the bounds, the rest in 8 or 16, indices as steps.
export function pack(geometries) {
  const meta = {}, chunks = [];
  let at = 0;
  const put = array => {
    const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
    const entry = [array.constructor.name, at, array.length];
    chunks.push(bytes); at += bytes.length;
    const pad = (4 - at % 4) % 4;
    if (pad) { chunks.push(new Uint8Array(pad)); at += pad; }
    return entry;
  };
  for (const [key, g] of Object.entries(geometries)) {
    const m = meta[key] = { attrs: {} }, p = g.attributes.position;
    g.computeBoundingBox();
    const min = g.boundingBox.min.toArray(), step = g.boundingBox.getSize(new THREE.Vector3()).toArray().map(s => (s || 1) / 65535);
    const q = new Uint16Array(p.count * 3);
    for (let i = 0; i < p.count; i++) for (let k = 0; k < 3; k++) q[i * 3 + k] = Math.round((p.getComponent(i, k) - min[k]) / step[k]);
    m.min = min; m.step = step; m.position = put(q);
    for (const [name, Kind, scale, normalized] of [['normal', Int8Array, 127, true], ['aData', Int16Array, 32767, true], ['skinIndex', Uint8Array, 1, false], ['skinWeight', Uint8Array, 255, true]]) {
      const a = g.attributes[name];
      if (!a) continue;
      const out = new Kind(a.count * a.itemSize);
      for (let i = 0; i < out.length; i++) out[i] = Math.round((scale === 1 ? a.array[i] : Math.max(-1, Math.min(1, a.array[i]))) * scale);
      m.attrs[name] = [put(out), a.itemSize, normalized];
    }
    if (g.index) {
      const I = g.index.array, d = new Int32Array(I.length);
      for (let i = 0; i < I.length; i++) d[i] = I[i] - (i ? I[i - 1] : 0);
      m.index = put(d);
    }
  }
  const bytes = new Uint8Array(at);
  let o = 0;
  for (const c of chunks) { bytes.set(c, o); o += c.length; }
  return { meta, bytes };
}

export async function unpack() {
  const tag = document.getElementById('geo');
  if (!tag) return;
  const text = atob(tag.textContent), zipped = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) zipped[i] = text.charCodeAt(i);
  const buffer = await new Response(new Blob([zipped]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const view = ([kind, at, length]) => new KINDS[kind](buffer, at, length);
  for (const [key, m] of Object.entries(globalThis.__PACK)) {
    const g = new THREE.BufferGeometry(), q = view(m.position), p = new Float32Array(q.length);
    for (let i = 0; i < q.length; i++) p[i] = m.min[i % 3] + q[i] * m.step[i % 3];
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    for (const [name, [entry, size, normalized]] of Object.entries(m.attrs)) g.setAttribute(name, new THREE.BufferAttribute(view(entry), size, normalized));
    if (m.index) {
      const d = view(m.index), I = new Uint32Array(d.length);
      for (let i = 0, v = 0; i < d.length; i++) I[i] = v += d[i];
      g.setIndex(new THREE.BufferAttribute(I, 1));
    }
    g.computeBoundingSphere();
    globalThis.__BAKED[key] = g;
  }
  tag.remove();
}
