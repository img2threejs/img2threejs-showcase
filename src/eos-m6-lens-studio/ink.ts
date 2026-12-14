import wordmark from './assets/wordmark.path?raw';
import * as T from 'three';
import type { Workshop } from './archive';
import type { Assembly, Joint, Point } from './parts';
// Matte screen printing, generated at high resolution and wrapped around
// physical radii. No product photography is projected onto the geometry.
export class Ink {
  surface = document.createElement('canvas');
  ctx = this.surface.getContext('2d')!;
  row = 0;
  col = 0;
  constructor(private shop: Workshop) {
    this.surface.width = 2048;
    this.surface.height = 2048;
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
    const ctx = this.ctx;
    const len = Math.min(2024, Math.round((84 * w) / h));
    if (this.col + len + 16 > 2048) {
      this.col = 0;
      this.row++;
    }
    const base = this.row * 96,
      left = this.col + 8;
    if (base + 96 > this.surface.height) throw Error('Artwork atlas full');
    this.col += len + 16;
    ctx.save();
    ctx.translate(left + len / 2, base + 48);
    ctx.fillStyle = 'white';
    if (caption === '@') {
      const logo = new Path2D(wordmark);
      ctx.scale(len / 225, 78 / 52);
      ctx.translate(-112.5, -26);
      ctx.fill(logo, 'evenodd');
    } else {
      ctx.font = '600 93px Helvetica, Arial, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      const metrics = ctx.measureText(caption);
      ctx.scale(len / metrics.width, 0.98);
      ctx.fillText(caption, 0, 4);
    }
    ctx.restore();
    const xyz = [],
      uv = [],
      tri = [];
    for (let j = 0; j <= 1; j++)
      for (let i = 0; i <= segments; i++) {
        const u = i / segments;
        xyz.push(...point((u - 0.5) * w, (j - 0.5) * h));
        uv.push((left + len * u) / 2048, 1 - (base + 48 + (j === 0 ? 43 : -43)) / 2048);
        if (j || i === segments) continue;
        tri.push(i, i + 1, i + segments + 1, i + 1, i + segments + 2, i + segments + 1);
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
