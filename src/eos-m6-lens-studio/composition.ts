import * as T from 'three';
import type { Component } from './archive';
import { DEG, clamp, mix } from './parts';
export type Rect = { x: number; y: number; w: number; h: number };
export type Look = { yaw: number; pitch: number; roll: number };
export const homeLook = (w: number, h: number): Look => ({
  yaw: -54,
  pitch: 16.2,
  roll: clamp((0.96 - w / h) / 0.39) * 54,
});
export const view = (rect: Rect) => ({ x: rect.x + rect.w * 0.5, y: rect.y + rect.h * 0.5 });
export class Extent {
  minX = Infinity;
  maxX = -Infinity;
  minY = Infinity;
  maxY = -Infinity;
  add(x: number, y: number) {
    if (x < this.minX) this.minX = x;
    if (x > this.maxX) this.maxX = x;
    if (y < this.minY) this.minY = y;
    if (y > this.maxY) this.maxY = y;
  }
  both(other: Extent) {
    if (other.valid) {
      this.add(other.minX, other.minY);
      this.add(other.maxX, other.maxY);
    }
    return this;
  }
  get valid() {
    return isFinite(this.minX);
  }
  get width() {
    return this.maxX - this.minX;
  }
  get height() {
    return this.maxY - this.minY;
  }
  get cx() {
    return (this.minX + this.maxX) * 0.5;
  }
  get cy() {
    return (this.minY + this.maxY) * 0.5;
  }
  rect(scale = 1, dx = 0, dy = 0): Rect {
    return {
      x: this.minX * scale + dx,
      y: this.minY * scale + dy,
      w: this.width * scale,
      h: this.height * scale,
    };
  }
}
export type Layout = { body: Rect; lens: Rect; total: Rect; scale: number; focus: T.Vector2 };
const depth = 2680;
export function orient(eye: T.PerspectiveCamera, angles: Look, at = new T.Vector3(0, 6, 82)) {
  const yaw = angles.yaw * DEG,
    pitch = angles.pitch * DEG;
  eye.position
    .set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch))
    .multiplyScalar(depth)
    .add(at);
  eye.up.set(0, 1, 0);
  eye.lookAt(at);
  eye.rotateZ(angles.roll * DEG);
  eye.updateMatrixWorld(true);
}
const matrix = new T.Matrix4();
function bounds(camera: T.PerspectiveCamera, parts: Component[]) {
  const body = new Extent(),
    lens = new Extent();
  for (const c of parts) {
    if (!c.mesh.visible) continue;
    const box = c.assembly === 'camera' ? body : lens;
    const t = matrix.multiplyMatrices(camera.matrixWorldInverse, c.mesh.matrixWorld).elements;
    const p = c.samples;
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i],
        y = p[i + 1],
        z = p[i + 2];
      const scale = -depth / (t[2] * x + t[6] * y + t[10] * z + t[14]);
      box.add(
        (t[0] * x + t[4] * y + t[8] * z + t[12]) * scale,
        -(t[1] * x + t[5] * y + t[9] * z + t[13]) * scale,
      );
    }
  }
  return { body, lens, all: new Extent().both(body).both(lens) };
}
export function applyFrame(
  camera: T.PerspectiveCamera,
  width: number,
  height: number,
  scale: number,
  dx: number,
  dy: number,
) {
  const k = camera.near / depth / scale;
  camera.projectionMatrix.makePerspective(
    -dx * k,
    (width - dx) * k,
    dy * k,
    -(height - dy) * k,
    camera.near,
    camera.far,
  );
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
}
export function fit(
  camera: T.PerspectiveCamera,
  parts: Component[],
  angles: Look,
  width: number,
  height: number,
  box: Rect,
  zoom = 1,
  panX = 0,
  panY = 0,
  minSpan = 0,
  anchor?: T.Vector3,
  weight = 0,
  previous?: Layout,
  blend = 1,
): Layout {
  orient(camera, angles);
  const { body, lens, all } = bounds(camera, parts);
  const target = view(box);
  // Pan is screen-relative. Reframing does not translate a mechanical joint.
  let scale = Math.min(box.w / Math.max(1, all.width), box.h / Math.max(1, all.height, minSpan)) * zoom;
  let focusX = all.cx,
    focusY = all.cy;
  if (anchor && weight) {
    const point = anchor.clone().applyMatrix4(camera.matrixWorldInverse);
    const x = (-depth * point.x) / point.z,
      y = (depth * point.y) / point.z;
    const ax = mix(all.cx, x, 0.85),
      ay = mix(all.cy, y, 0.85);
    const slackX = Math.max(0, box.w / (2 * scale) - all.width * 0.5);
    const px = clamp(ax, all.cx - slackX * 0.78, all.cx + slackX * 0.78);
    const slackY = Math.max(0, box.h / (2 * scale) - all.height * 0.5);
    const py = clamp(ay, all.cy - slackY * 0.78, all.cy + slackY * 0.78);
    focusX = mix(all.cx, px, weight);
    focusY = mix(all.cy, py, weight);
  }
  let dx = target.x + panX - focusX * scale,
    dy = target.y + panY - focusY * scale;
  if (previous && blend < 1) {
    dx = mix(previous.focus.x, dx, blend);
    dy = mix(previous.focus.y, dy, blend);
    scale = mix(previous.scale, scale, blend);
  }
  applyFrame(camera, width, height, scale, dx, dy);
  return {
    total: all.rect(scale, dx, dy),
    body: body.rect(scale, dx, dy),
    lens: lens.rect(scale, dx, dy),
    scale,
    focus: new T.Vector2(dx, dy),
  };
}
export function project(point: T.Vector3, camera: T.Camera, w: number, h: number) {
  const p = point.clone().project(camera);
  return new T.Vector2((1 + p.x) * w * 0.5, (1 - p.y) * h * 0.5);
}
export function closeCamera(
  eye: T.PerspectiveCamera,
  look: Look,
  focus: T.Vector3,
  span: number,
  w: number,
  h: number,
) {
  orient(eye, look, focus);
  applyFrame(eye, w, h, Math.min(w, h) / span, w / 2, h / 2);
}
