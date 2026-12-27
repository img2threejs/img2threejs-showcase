// Join several geometries into one, keeping every attribute and re-basing the indices.
import * as THREE from 'three';

export function joinGeo(list) {
  const names = Object.keys(list[0].attributes), g = new THREE.BufferGeometry(), I = [];
  let base = 0;
  for (const k of names) {
    const s = list[0].attributes[k].itemSize;
    const a = new Float32Array(list.reduce((n, x) => n + x.attributes[k].count * s, 0));
    let o = 0;
    for (const x of list) { a.set(x.attributes[k].array, o); o += x.attributes[k].count * s; }
    g.setAttribute(k, new THREE.BufferAttribute(a, s));
  }
  for (const x of list) {
    for (const i of x.index.array) I.push(i + base);
    base += x.attributes.position.count;
  }
  g.setIndex(I);
  return g;
}
