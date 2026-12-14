import wordmark from './assets/wordmark.path?raw';
import * as T from 'three';
import type { Workshop } from './archive';
import { clip } from './cutouts';
import type { Assembly, Joint, Point } from './parts';

// Reserve the last five rows for one large, shared wordmark. That keeps
// the tiny prints crisp in the loupe without another GPU texture.
const atlasSize = 2048;
const labelHeight = 96;
const mark = { left: 124, width: 1800, top: atlasSize - 5 * labelHeight, scale: 5 };
function uvFor(tile: typeof mark, u: number, v: number) {
  return [(tile.left + tile.width * u) / atlasSize, 1 - (tile.top + tile.scale * (91 - 86 * v)) / atlasSize];
}

// Matte screen printing, generated at high resolution and wrapped around
// physical radii. No product photography is projected onto the geometry.
export class Ink {
  surface = document.createElement('canvas');
  ctx = this.surface.getContext('2d')!;
  row = 0;
  col = 0;
  constructor(private shop: Workshop) {
    this.surface.width = atlasSize;
    this.surface.height = atlasSize;
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(mark.left, mark.top + 9 * mark.scale);
    ctx.scale(mark.width / 225, (78 * mark.scale) / 52);
    ctx.fillStyle = 'white';
    ctx.fill(new Path2D(wordmark), 'evenodd');
    ctx.restore();
  }

  private label(caption: string, w: number, h: number) {
    if (caption === '@') return mark;
    const ctx = this.ctx;
    const width = Math.min(2024, Math.round((84 * w) / h));
    if (this.col + width + 16 > this.surface.width) {
      this.col = 0;
      this.row++;
    }
    const top = this.row * labelHeight,
      left = this.col + 8;
    if (top + labelHeight > mark.top) throw Error('Artwork atlas full');
    this.col += width + 16;
    ctx.save();
    ctx.translate(left + width / 2, top + labelHeight / 2);
    ctx.fillStyle = 'white';
    ctx.font = '600 93px Helvetica, Arial, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.scale(width / ctx.measureText(caption).width, 0.98);
    ctx.fillText(caption, 0, 4);
    ctx.restore();
    return { left, top, width, scale: 1 };
  }
  /** Transfer the print to the actual carrier triangles. At the edge of
   * the rolled shoulder a flat decal would either float or disappear. */
  transfer(joint: Joint, carrier: string, skin: number, finish: number, centre: Point, w: number, h: number) {
    const [x, y, z] = centre,
      left = x - w / 2,
      bottom = y - h / 2;
    const print = clip(
      this.shop.skin('camera', joint, carrier, skin),
      [left, bottom, z - 1],
      [left + w, bottom + h, z + 1],
      'inside',
    );
    const { p } = print,
      uv = new Float32Array((p.length / 3) * 2);
    for (let i = 0; i < p.length / 3; i++) {
      const u = (p[i * 3] - left) / w,
        v = (p[i * 3 + 1] - bottom) / h;
      uv.set(uvFor(mark, u, v), 2 * i);
    }
    if (!p.length) throw Error('Empty print on ' + carrier);
    this.shop.insert(
      'camera',
      joint,
      { p, n: print.n, indices: print.indices, uv, finish, atlas: true },
      carrier,
    );
  }

  line(
    assembly: Assembly,
    joint: Joint,
    finish: number,
    caption: string,
    w: number,
    h: number,
    point: (s: number, t: number) => Point,
    segments = 1,
  ) {
    const tile = this.label(caption, w, h);
    const xyz = [],
      uv = [],
      tri = [];
    for (let v = 0; v <= 1; v++) {
      for (let i = 0; i <= segments; i++) {
        const u = i / segments;
        xyz.push(...point((u - 0.5) * w, (v - 0.5) * h));
        uv.push(...uvFor(tile, u, v));
        if (v === 0 && i < segments)
          tri.push(i, i + 1, i + segments + 1, i + 1, i + segments + 2, i + segments + 1);
      }
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(xyz, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    g.setIndex(tri);
    g.computeVertexNormals();
    this.shop.detail(assembly, joint, g, finish, true);
  }
  texture() {
    const tex = new T.CanvasTexture(this.surface);
    tex.anisotropy = 8;
    return tex;
  }
}
