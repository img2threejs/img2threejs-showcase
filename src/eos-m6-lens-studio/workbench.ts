import * as T from 'three';
import type { Rig } from './rig';
import { applyFrame, homeLook, orient, view, type Rect } from './composition';
import { between, ease, mix, optics, smooth, type Lens } from './parts';
import {
  assemblyLength,
  approach,
  lastAssemblyShot,
  makePlan,
  Transport,
  type Step,
} from './assembly-plan';
import { footprint, axial, pack, stageRotation, type Footprint } from './bench-layout';
import { WorkSurface } from './work-surface';

type Fixture = {
  item: Footprint;
  hit: T.Mesh;
  axis: T.Vector3;
  anchor: T.Vector3;
  start: T.Vector3;
};
type Shot = [
  time: number,
  x: number,
  y: number,
  z: number,
  yaw: number,
  pitch: number,
  w: number,
  h: number,
  roll?: number,
];

function shots(lens: Lens, gap: number, mobile: boolean, hood: boolean) {
  const spec = optics[lens],
    len = spec.end,
    tip = gap + len,
    scale = lens === 'macro' ? 1 : 0.64;
  const reach = tip + (hood ? spec.hoodDepth : 0);
  const roll = mobile ? 54 : 0;
  const frames: Shot[] = [
    [0, 12, 0, -22, -176, 8, 353, 250],
    [2, 12, 0, -22, -173, 11, 236, 151],
    [4.6, 13, 1, -22, -158, 13, 110, 73],
    [6.4, 11, 1, -22, -200, 11, 87, 64],
    [8.3, 3, 2, -12, -316, 9, 127, 101],
    [9.95, -5, 0, -12, -382, 11, 164, 111],
    [12.18, -8, 0, -22, -525, 8, 153, 101],
    [14.32, -10, 2, -26, -556, 15, 141, 91],
    [15.99, -6, 22, -14, -507, 59, 145, 90],
    [17.85, -24, 30, -13, -419, 39, 128, 84],
    [19.28, -23, -25, -12, -371, -63, 141, 91],
    [20.28, -32, -30, -14, -363, -74, 94, 61],
    [21.18, 2, -31, -17, -344, -68, 49, 33],
    [21.82, 34, -33, -17, -335, -54, 34, 24],
    [22.37, 35, -31, -17, -329, -57, 33, 23],
    [23.06, 12, -6, -7, -333, -19, 109, 85],
    [23.67, 0, 0, 0, -369, 2, 100, 82],
    [25.96, -3, 16, -8, -402, 18, 163, 129],
    [27.91, 0, 0, gap + len * 0.52, -434, 14, len * 1.21 + 54, 129 * scale, roll * 0.59],
    [30.25, 0, 0, gap + len * 0.56, -457, 5, len * 1.06 + 44, 109 * scale, roll * 0.6],
    [31.69, 0, 0, gap + len * 0.39, -485, 16, len + 0.57 * 115, 127 * scale, roll * 0.56],
    [34.14, 0, 0, gap + len * 0.19, -491, 18, 139 * scale, 110 * scale, roll * 0.32],
    [35.61, 0, 0, gap + len * 0.46, -456, 6, len * 1.07 + 75, 155 * scale, roll * 0.68],
    [37.74, 0, 0, gap + len * 0.68, -421, 21, 171 * scale, 127 * scale, roll * 0.41],
    [lastAssemblyShot, 0, 0, reach, -375, 8, 119 * scale, 97 * scale],
    [
      assemblyLength,
      0,
      6,
      (reach - 73) * 0.5,
      -414,
      16.2,
      Math.max(160, reach * 0.841 + 101),
      Math.max(142, reach * 0.234 + 105),
      roll,
    ],
  ];
  return frames;
}
function frameAt(frames: Shot[], t: number) {
  let i = 1;
  while (i < frames.length - 1 && frames[i][0] < t) i++;
  const a = frames[i - 1],
    b = frames[i],
    f = smooth(between(t, a[0], b[0]));
  return a.map((v, k) => mix(v ?? 0, b[k] ?? 0, f)).concat(a.length < 9 ? [mix(0, b[8] ?? 0, f)] : []);
}

const v = new T.Vector3(),
  q = new T.Quaternion(),
  dst = new T.Vector3(),
  dir = new T.Vector3();
const pos = new T.Vector3(),
  rotation = new T.Quaternion(),
  unit = new T.Vector3(1, 1, 1);
const end = new T.Matrix4();
const liftAxis = new T.Vector3(0, 0, 1);
const z = 296;
export function moveArticle(f: Fixture, root: T.Matrix4, value: number) {
  const { item, anchor, start, axis } = f,
    { rest, screw, step } = item;
  const matrix = f.hit.matrixWorld;
  end.multiplyMatrices(root, step.component.mesh.matrixWorld);
  if (value >= 1) {
    matrix.copy(end);
    return;
  }
  if (value <= 0) {
    matrix.compose(start, rest, unit);
    return;
  }
  // First lift clear of the tray. Align the part with its own register,
  // then approach along the seat normal. Screws rotate about that normal,
  // never about the origin of the camera or the centre of the bounding box.
  q.setFromRotationMatrix(end);
  dir.copy(axis).applyQuaternion(q);
  const travel = ease(between(value, 0, approach)),
    drive = ease(between(value, approach, 1));
  dst
    .copy(anchor)
    .applyMatrix4(end)
    .addScaledVector(dir, (screw ? screw.length + 2.7 : 12) * (1 - drive));
  pos.copy(anchor).applyQuaternion(rest).add(start).lerp(dst, travel);
  pos.addScaledVector(liftAxis, 45 * Math.sin(Math.PI * travel));
  rotation.copy(rest).slerp(q, ease(between(value, 0.1, 0.703)));
  if (screw && value > approach) rotation.multiply(q.setFromAxisAngle(axis, Math.PI * 6 * (1 - drive)));
  pos.sub(v.copy(anchor).applyQuaternion(rotation));
  matrix.compose(pos, rotation, unit);
}

export class Workbench {
  readonly surface: WorkSurface;
  private id = '';
  transport!: Transport;
  fixtures: Fixture[] = [];
  private hits: T.Mesh[] = [];
  private cast = new T.Raycaster();
  private rayMaterial = new T.MeshBasicMaterial({ side: T.DoubleSide });
  private rack = new T.Matrix4();
  private tray = { w: 0, h: 0 };
  private aspect = 0;
  private dimensions = { w: 1, h: 1 };
  private hood = false;
  private detailScene = new T.Scene();
  private detailCamera = new T.PerspectiveCamera(8, 1, 25, 5600);
  private detailMesh?: T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
  private seatMesh?: T.Mesh<T.BufferGeometry, T.ShaderMaterial>;

  private detailMaterials = new Map<T.ShaderMaterial, T.ShaderMaterial>();
  private subsets = new Map<string, T.BufferGeometry>();
  private framing: Shot[] = [];
  private frameId = '';
  constructor(private rig: Rig) {
    this.surface = new WorkSurface(rig.components);
  }
  start(lens: Lens, hood: boolean, finder: boolean, restart = false) {
    const id = lens + Number(hood) + Number(finder);
    if (this.id === id) {
      if (restart) this.transport = new Transport(this.transport.plan);
      return this.transport;
    }
    this.id = id;
    this.hood = hood;
    const plan = makePlan(this.rig.components, lens, hood, finder);
    this.surface.use(plan);
    this.fixtures = plan.map((step) => {
      const item = footprint(step);
      let g = this.subsets.get(step.id);
      if (!g) {
        const source = step.component.mesh.geometry;
        g = new T.BufferGeometry();
        for (const [name, attr] of Object.entries(source.attributes)) g.setAttribute(name, attr);
        g.setIndex(source.index);
        g.setDrawRange(step.article.start, step.article.count);
        g.boundingBox = step.article.bounds.clone();
        g.boundingSphere = g.boundingBox.getBoundingSphere(new T.Sphere());
        this.subsets.set(step.id, g);
      }
      const hit = new T.Mesh(g, this.rayMaterial);
      hit.matrixAutoUpdate = false;
      hit.userData.index = step.index;
      return {
        item,
        hit,
        axis: axial(item),
        anchor: item.screw ? new T.Vector3(...item.screw.seat) : item.center.clone(),
        start: new T.Vector3(),
      };
    });
    this.hits.length = 0;
    this.aspect = 0;
    return (this.transport = new Transport(plan));
  }
  private layout(aspect: number) {
    if (Math.abs(this.aspect - aspect) < 0.005) return;
    this.tray = pack(
      this.fixtures.map((f) => f.item),
      aspect,
    );
    this.aspect = aspect;
    for (const f of this.fixtures) {
      const { x, y, size, rest, center } = f.item;
      f.start.set(x, y, size.z * 0.5).sub(v.copy(center).applyQuaternion(rest));
    }
  }
  // Keep the working face in view as a screw travels back to the table.
  // This also exposes supports normally occluded by the outer casting.
  private station(socket: boolean) {
    const t = this.transport,
      step = t.focus;
    if (!step || t.direction || t.time < lastAssemblyShot) return;
    const support = step.support;
    const make = (
      center: T.Vector3,
      yaw: number,
      pitch: number,
      width: number,
      height: number,
      includes: (s: Step) => boolean,
    ) => ({
      center,
      rotation: stageRotation(yaw + t.yaw, pitch + t.pitch, 0),
      width,
      height,
      includes,
    });
    if ((!socket || support === undefined) && step.component.joint === 'board' && step.phase === 1)
      return make(new T.Vector3(12, -1, -22), 190, 8, 75, 57, (s) => s.phase === 1);
    if (!socket || support === undefined) return;
    if (step.component.joint === 'sole')
      return make(
        new T.Vector3(-6, -31, -12),
        176,
        -76,
        123,
        57,
        (s) => s.phase === 5 && !['card', 'cell', 'catch'].includes(s.component.joint),
      );
    const host = this.fixtures[support],
      active = this.fixtures[step.index],
      matrix = step.component.mesh.matrixWorld;
    const center = host.item.center.clone().lerp(active.anchor, 0.36).applyMatrix4(matrix);
    const axis = active.axis.clone().transformDirection(matrix);
    const yaw = (Math.atan2(axis.x, axis.z) * 180) / Math.PI - 12,
      pitch = (Math.asin(axis.y) * 151) / Math.PI;
    const span = Math.max(24, host.item.size.length() * 0.84);
    return make(center, yaw, pitch, span * 1.32, span, (s) => s.index === support || s.support === support);
  }
  update(w: number, h: number, box: Rect, cinematic: boolean, socket = false) {
    const { transport: t, rig } = this;
    this.dimensions = { w, h };
    this.layout(box.w / box.h);
    const { tray } = this;
    const mobile = w < h * 0.81;
    const frameId = this.id + rig.distance + String(mobile);
    if (frameId !== this.frameId) {
      this.frameId = frameId;
      this.framing = shots(rig.lens, rig.distance, mobile, this.hood);
    }
    const [, cx, cy, cz, yaw, pitch, sw, sh, roll] = frameAt(this.framing, t.time);
    const look = homeLook(w, h);
    const o = optics[rig.lens];
    const reach = rig.distance + o.end + (this.hood ? o.hoodDepth : 0);
    const station = cinematic ? undefined : this.station(socket);
    const centre =
      station?.center ?? (cinematic ? new T.Vector3(cx, cy, cz) : new T.Vector3(-4, 6, (reach - 67) * 0.5));
    const rot =
      station?.rotation ??
      (cinematic
        ? stageRotation(yaw, pitch, roll)
        : stageRotation(look.yaw + t.yaw, look.pitch + t.pitch, look.roll));
    const shift = centre.applyQuaternion(rot).negate();
    shift.z += z;
    this.rack.compose(shift, rot, unit);
    const scale = Math.min(box.w / tray.w, box.h / tray.h);
    const productWidth = reach * 0.85 + 108,
      productHeight = reach * 0.26 + 104;
    // Follow the optical train continuously as it turns diagonally on a
    // phone. A breakpoint on the roll angle caused a sudden change of scale.
    const turn = smooth(between(Math.abs(roll), 0, 32));
    const circuit = smooth(between(t.time, 2.4, 4.6)) - smooth(between(t.time, 6.5, 8.3));
    const portraitWidth = mix(sw, Math.max(sh, sw * 0.72), turn) * (1 - 0.24 * circuit);
    const fitted = station
      ? Math.min(box.w / station.width, box.h / station.height)
      : cinematic
        ? Math.min(box.w / (mobile ? portraitWidth : sw), box.h / sh)
        : Math.min(
            box.w / (mobile ? Math.max(productHeight, productWidth * 0.715) : productWidth),
            box.h / (mobile ? productWidth : productHeight),
          );
    const tracking = station
      ? 1
      : cinematic
        ? ease(between(t.time, 1.57, 4.53))
        : t.manual
          ? smooth(
              between(t.plan.reduce((n, p) => n + t.fraction(p.index), 0) / t.plan.length, 0.93, 0.995),
            )
          : smooth(between(t.time, 39, assemblyLength));
    const focus = view(box);
    const factor = mix(scale, fitted, tracking) * t.zoom;
    const x = focus.x + t.panX,
      y = focus.y + t.panY;
    const eye = this.surface.camera;
    eye.left = -x / factor;
    eye.right = (w - x) / factor;
    eye.top = y / factor;
    eye.bottom = -(h - y) / factor;
    eye.updateProjectionMatrix();
    eye.updateMatrixWorld(true);
    const wash = cinematic ? tracking : 0.72 * smooth(between(t.time, marksIn, marksIn + 2));
    this.hits.length = 0;
    for (const f of this.fixtures) {
      const { index, article } = f.item.step;
      const progress = t.fraction(index);
      moveArticle(f, this.rack, progress);
      const picked = t.selected === index;
      const hidden = station && !station.includes(f.item.step);
      if (!hidden && !cinematic) this.hits.push(f.hit);
      const fade = hidden ? 1 : picked ? 0 : wash * (1 - smooth(between(progress, 0, 0.21)));
      this.surface.update(article, f.hit.matrixWorld, fade, picked);
    }
  }
  pick(x: number, y: number) {
    const { w, h } = this.dimensions;
    this.cast.setFromCamera(new T.Vector2((x * 2) / w - 1, 1 - (y * 2) / h), this.surface.camera);
    const near = this.cast.intersectObjects(this.hits, false)[0];
    return (near?.object.userData.index ?? -1) as number;
  }
  // Mesh subsets are used only for hits and the inspection loupe. Both
  // borrow indices and vertex data. Nothing is decoded a second time.
  inspect(
    renderer: T.WebGLRenderer,
    w: number,
    h: number,
    turn: number,
    tilt: number,
    zoom: number,
    showSeat: boolean,
  ) {
    const f = this.fixtures[this.transport.selected];
    if (!f) return;
    const { rest, center, size, step } = f.item;
    const source = step.component.mesh.material;
    let material = this.detailMaterials.get(source);
    if (!material) {
      material = new T.ShaderMaterial({
        uniforms: { ...source.uniforms, uFade: { value: 1 } },
        vertexShader: source.vertexShader,
        fragmentShader: source.fragmentShader,
        side: T.DoubleSide,
      });
      this.detailMaterials.set(source, material);
    }
    if (!this.detailMesh) {
      this.detailMesh = new T.Mesh(f.hit.geometry, material);
      this.detailScene.add(this.detailMesh);
    }
    const sample = this.detailMesh;
    sample.geometry = f.hit.geometry;
    sample.material = material;
    sample.visible = true;
    if (this.seatMesh) this.seatMesh.visible = false;
    sample.quaternion.copy(rest);
    sample.position.copy(center).applyQuaternion(rest).negate();
    const c = this.detailCamera;
    orient(c, { pitch: tilt, yaw: turn, roll: 0 }, new T.Vector3());
    let span = Math.max(0.6, (Math.max(size.x, size.z * 0.78) * h) / w, size.y, size.z * 0.74);
    const host = step.support === undefined ? undefined : this.fixtures[step.support];
    if (showSeat && host && f.item.screw) {
      if (!this.seatMesh) {
        this.seatMesh = new T.Mesh(host.hit.geometry, material);
        this.detailScene.add(this.seatMesh);
      }
      const screw = f.item.screw,
        receiver = this.seatMesh;
      receiver.geometry = host.hit.geometry;
      receiver.material = material;
      receiver.visible = true;
      receiver.quaternion.setFromUnitVectors(f.axis, liftAxis);
      receiver.position.copy(f.anchor).applyQuaternion(receiver.quaternion).negate();
      const value = this.transport.fraction(step.index);
      sample.visible = value > approach;
      // Transform back into the carrier's frame. The last turns seen here
      // are exactly the ones in the scene, including a reversed playhead.
      if (sample.visible) {
        end
          .multiplyMatrices(this.rack, step.component.mesh.matrixWorld)
          .invert()
          .multiply(f.hit.matrixWorld);
        receiver.updateMatrix();
        end.premultiply(receiver.matrix);
        sample.position.setFromMatrixPosition(end);
        sample.quaternion.setFromRotationMatrix(end);
      }
      span = screw.radius * 4.1;
    }
    applyFrame(c, w, h, (0.78 * zoom * h) / span, w / 2, h / 2);
    renderer.render(this.detailScene, c);
  }
  dispose() {
    this.surface.dispose();
    this.rayMaterial.dispose();
    for (const g of this.subsets.values()) g.dispose();
    for (const mat of this.detailMaterials.values()) mat.dispose();
    this.detailScene.clear();
    this.hits = [];
    this.fixtures = [];
  }
}
const marksIn = 2.7;
