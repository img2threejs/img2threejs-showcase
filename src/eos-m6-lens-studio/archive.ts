import * as T from 'three';
import { serviceOpenings, bore } from './cutouts';
import { measuredItem, replaced } from './inventory';
import { acceleratedRaycast, computeBoundsTree, CENTER } from 'three-mesh-bvh';
import { type Point, type Joint, type Assembly, type Part, editorial, groups } from './parts';

export type Finish = [number, number, number, number, number];
export interface Primitive {
  p: ArrayLike<number>;
  n: ArrayLike<number>;
  uv?: ArrayLike<number>;
  indices: ArrayLike<number>;
  finish: number;
  light?: Uint8Array;
  atlas?: boolean;
}
export interface Article {
  name: string;
  start: number;
  count: number;
  bounds: T.Box3;
}
export interface Component {
  articles: Article[];
  assembly: Assembly;
  joint: Joint;
  part: Part;
  mesh: T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
  samples: Float32Array;
  vertices: number;
  triangles: number;
}
type Header = { list: number[][]; palette: Finish[]; total: number };
/** Component batches share one surface shader. Each joint is a separate indexed
 * mesh. Picking and mechanical motion use the same mesh. */
export class Workshop {
  readonly palette: Finish[];
  private bins = new Map<string, { assembly: Assembly; joint: Joint; items: Map<string, Primitive[]> }>();
  private current?: string;
  item(label: string, build: () => void) {
    const prior = this.current;
    this.current = label;
    try {
      build();
    } finally {
      this.current = prior;
    }
  }
  constructor(palette: Finish[]) {
    this.palette = palette;
  }
  insert(
    assembly: Assembly,
    joint: Joint,
    piece: Primitive,
    label = this.current ?? measuredItem(-1, joint),
  ) {
    const key = assembly + '.' + joint;
    if (!this.bins.has(key)) this.bins.set(key, { assembly, joint, items: new Map() });
    const { items } = this.bins.get(key)!;
    if (!items.has(label)) items.set(label, []);
    items.get(label)!.push(piece);
  }
  detail(assembly: Assembly, joint: Joint, g: T.BufferGeometry, finish: number, atlas = false) {
    if (!g.attributes.normal) g.computeVertexNormals();
    this.insert(assembly, joint, {
      p: g.attributes.position.array,
      n: g.attributes.normal.array,
      uv: g.attributes.uv?.array,
      indices: g.index?.array ?? Uint32Array.from({ length: g.attributes.position.count }, (_, i) => i),
      finish,
      atlas,
    });
  }
  skin(assembly: Assembly, joint: Joint, carrier: string, finish: number) {
    const surfaces = this.bins.get(assembly + '.' + joint)?.items.get(carrier);
    const face = surfaces?.find((p) => p.finish === finish && !p.atlas);
    if (!face) throw Error('Missing print surface for ' + carrier);
    return face;
  }
  drill(assembly: Assembly, joint: Joint, carrier: string, seat: Point, normal: Point, radius: number) {
    const surfaces = this.bins.get(assembly + '.' + joint)?.items.get(carrier);
    if (!surfaces) throw Error('Missing fixing surface for ' + carrier);
    for (let i = 0; i < surfaces.length; i++) {
      const part = surfaces[i];
      if (!part.atlas) surfaces[i] = bore(part, seat, normal, radius);
    }
  }
  finish(material: (assembly: Assembly, joint: Joint) => T.ShaderMaterial): Component[] {
    const result: Component[] = [];
    for (const [key, { assembly, joint, items }] of this.bins) {
      const batch = Array.from(items.values()).flat();
      const articles: Article[] = [];
      const count = batch.reduce((n, s) => n + s.p.length / 3, 0);
      const indexCount = batch.reduce((n, s) => n + s.indices.length, 0);
      const geo = new T.BufferGeometry();
      const xyz = new Float32Array(count * 3),
        dirs = new Int16Array(count * 3),
        uv = new Float32Array(count * 2);
      const tag = new Uint8Array(count * 3);
      const index = count > 65535 ? new Uint32Array(indexCount) : new Uint16Array(indexCount);
      let a = 0,
        b = 0;
      for (const [name, surfaces] of items) {
        const first = a,
          start = b;
        for (const s of surfaces) {
          const v = s.p.length / 3;
          xyz.set(s.p, 3 * a);
          for (let i = 0; i < s.n.length; i++) dirs[a * 3 + i] = Math.round(s.n[i] * 32767);
          if (s.uv) uv.set(s.uv, a * 2);
          for (let i = 0; i < v; i++) {
            const ptr = (i + a) * 3;
            tag[ptr] = s.finish;
            tag[ptr + 1] = s.light?.[i] ?? 255;
            tag[ptr + 2] = s.atlas ? 2 : s.uv ? 1 : 0;
          }
          for (let i = 0; i < s.indices.length; i++) index[b++] = s.indices[i] + a;
          a += v;
        }
        const bounds = new T.Box3();
        const pt = new T.Vector3();
        for (let i = first; i < a; i++) bounds.expandByPoint(pt.fromArray(xyz, i * 3));
        articles.push({ name, start, count: b - start, bounds });
      }
      geo.setAttribute('position', new T.BufferAttribute(xyz, 3));
      geo.setAttribute('normal', new T.BufferAttribute(dirs, 3, true));
      geo.setAttribute('uv', new T.BufferAttribute(uv, 2));
      geo.setAttribute('treatment', new T.BufferAttribute(tag, 3));
      geo.setIndex(new T.BufferAttribute(index, 1));
      geo.computeBoundingBox();
      geo.computeBoundingSphere();
      const samples = outline(xyz);
      const mesh = new T.Mesh(geo, material(assembly, joint));
      mesh.name = key;
      mesh.raycast = acceleratedRaycast;
      mesh.userData = { assembly, joint, part: groups[joint] };
      result.push({
        articles,
        assembly,
        joint,
        part: groups[joint],
        mesh,
        samples,
        vertices: count,
        triangles: indexCount / 3,
      });
    }
    this.bins.clear();
    return result;
  }
}
export function preparePicking(components: Component[]) {
  for (const { mesh } of components) {
    const g = mesh.geometry;
    if (g.attributes.position.count > 3600 && !g.boundsTree)
      computeBoundsTree.call(g, { strategy: CENTER, targetLeafSize: 22, indirect: true });
  }
}
// Include actual extreme vertices in 26 different directions, not the corners
// of a cuboid. This matters when the diameter of a lens fills a phone screen.
function outline(points: Float32Array) {
  const count = points.length / 3,
    chosen = new Set<number>();
  for (let i = 0; i < count; i += Math.max(1, Math.floor(count / 750))) chosen.add(i);
  for (let x = -1; x <= 1; x++)
    for (let y = -1; y <= 1; y++)
      for (let z = -1; z <= 1; z++) {
        if (!(x || y || z)) continue;
        let nearest = -Infinity,
          index = 0;
        for (let i = 0; i < count; i++) {
          const d = points[i * 3] * x + points[i * 3 + 1] * y + points[i * 3 + 2] * z;
          if (d > nearest) {
            nearest = d;
            index = i;
          }
        }
        chosen.add(index);
      }
  const sample = new Float32Array(chosen.size * 3);
  let n = 0;
  for (const i of chosen) {
    sample[n++] = points[i * 3];
    sample[n++] = points[i * 3 + 1];
    sample[n++] = points[i * 3 + 2];
  }
  return sample;
}
/** The editor reads the same measurements in double precision for a lossless
 * round trip. Only the renderer combines adjacent pieces into joint meshes. */
export function readPieces(
  buffer: ArrayBuffer,
  Scalar: Float32ArrayConstructor | Float64ArrayConstructor = Float32Array,
) {
  if (buffer.byteLength < 4) throw Error('Invalid surface header');
  const h = new DataView(buffer).getUint32(0, true);
  if (h < 1 || h > 200_000 || h > buffer.byteLength - 4) throw Error('Invalid surface header');
  const info: Header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, h)));
  const pieces = [];
  let ptr = h + 4 + (h & 1);
  if (buffer.byteLength - ptr !== info.total) throw Error('Incomplete studio geometry');
  function delta(n: number, apply: (k: number, v: number) => void) {
    const arr = new Uint16Array(buffer, ptr, n);
    let last = 0;
    for (let i = 0; i < n; i++) {
      last = (last + arr[i]) & 65535;
      apply(i, last);
    }
    ptr += 2 * n;
  }
  for (const record of info.list) {
    const [key, finish, n, size, hasUV] = record;
    if (
      !Number.isInteger(key) ||
      !Number.isInteger(n) ||
      !Number.isInteger(size) ||
      (hasUV !== 0 && hasUV !== 1) ||
      n < 1 ||
      n > 65535 ||
      size < 3 ||
      size % 3 ||
      (13 + 4 * hasUV) * n + (n & 1) + 2 * size > buffer.byteLength - ptr ||
      !Number.isInteger(finish) ||
      !info.palette[finish]
    ) {
      throw Error('Invalid surface dimensions');
    }
    const p = new Scalar(3 * n),
      normal = new Scalar(3 * n);
    const indices = new Uint16Array(size),
      uv = hasUV ? new Scalar(2 * n) : undefined;
    for (let j = 0; j < 3; j++)
      // Normalise first so the exact upper endpoint survives re-encoding.
      delta(n, (i, t) => (p[3 * i + j] = record[5 + j] + record[8 + j] * (t / 65535)));
    for (let j = 0; j < 3; j++) delta(n, (i, t) => (normal[3 * i + j] = ((t << 16) >> 16) / 16383));
    if (uv) for (let j = 0; j < 2; j++) delta(n, (i, t) => (uv[2 * i + j] = ((t << 16) >> 16) / 1024));
    delta(size, (i, t) => {
      if (t >= n) throw Error('Invalid surface index');
      indices[i] = t;
    });
    const light = new Uint8Array(buffer, ptr, n);
    ptr += n + (n & 1);
    pieces.push({ key, p, n: normal, finish, light, uv, indices });
  }
  if (ptr !== buffer.byteLength) throw Error('Outdated studio file');
  return { palette: info.palette, pieces };
}

export function recover(buffer: ArrayBuffer) {
  const { palette, pieces } = readPieces(buffer);
  const bench = new Workshop(palette);
  for (const piece of pieces) {
    if (replaced(piece.key)) continue;
    const [assembly, joint] = editorial(piece.key, piece.finish);
    const surface = serviceOpenings(piece.key, piece);
    if (surface.indices.length) bench.insert(assembly, joint, surface, measuredItem(piece.key, joint));
  }
  return bench;
}
