import * as T from 'three';
import '../lighting-r169.js';
import type { Framing } from './story';
import { Workbench } from './workbench';
import { preparePicking } from './archive';
import { loadSurfaces } from './surfaces';
import type { StudioDom } from './dom';
import { machine } from './machining';
import { StudioLight } from './light';
import { Rig, neutralPose, type Pose } from './rig';
import {
  fit,
  project,
  closeCamera,
  view,
  applyFrame,
  type Layout,
  type Look,
  type Rect,
} from './composition';
import { type Lens, type Part, lenses, clamp, mix, smooth, between } from './parts';

const px = (v: number) => v.toFixed(2) + 'px';
const cam = () => new T.PerspectiveCamera(14, 1, 325, 5200);
function halo() {
  const material = new T.ShaderMaterial({
    uniforms: { strength: { value: 1 } },
    side: T.DoubleSide,
    transparent: true,
    depthWrite: false,
    forceSinglePass: true,
    vertexShader:
      'varying vec2 r; void main(){r=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:
      'varying vec2 r;uniform float strength;void main(){float d=abs(length(r)-23.62);float aa=max(.08,fwidth(d));float line=1.-smoothstep(.082,.11+aa,d);float a=.612*line+.128*exp(-d*.69)+.076*exp(-d*.27);gl_FragColor=vec4(1.,.023+.29*line,.109+.29*line,strength*min(1.,a));}',
  });
  return new T.Mesh(new T.PlaneGeometry(94, 94), material);
}
export interface Frame {
  lens: Lens;
  aperture: number;
  pose: Pose;
  markers: boolean;
  selection: Part | null;
  rect: Rect;
  tech?: { canvas: HTMLCanvasElement; look: Look; part: Part; span: number };
  minSpan?: number;
  framing?: Framing;
}
export class Stage {
  readonly canvas: HTMLCanvasElement;
  readonly camera = cam();
  readonly detailCamera = cam();
  readonly renderer: T.WebGLRenderer;
  readonly ring = halo();
  readonly rig: Rig;
  readonly lighting: StudioLight;
  private work?: Workbench;
  get bench() {
    return (this.work ??= new Workbench(this.rig));
  }
  private lastLens?: Lens;
  private previous?: Layout;
  private marks: HTMLButtonElement[];
  width = 1;
  height = 1;
  factor = 1;
  layout!: Layout;
  safe!: Rect;
  constructor(
    readonly dom: StudioDom,
    rig: Rig,
    light: StudioLight,
  ) {
    this.canvas = dom.get<HTMLCanvasElement>('scene');
    this.marks = [...dom.root.querySelectorAll<HTMLButtonElement>('#markers button')];
    this.rig = rig;
    this.lighting = light;
    this.renderer = new T.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    this.renderer.setClearColor(0, 0);
    this.rig.scene.add(this.ring);
    this.resize();
  }
  dispose() {
    this.ring.geometry.dispose();
    this.ring.material.dispose();
    this.work?.dispose();
    this.rig.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
  resize() {
    const w = (this.width = this.canvas.clientWidth),
      h = (this.height = this.canvas.clientHeight);
    const mobile = w < 780;
    this.factor = Math.max(
      0.8,
      Math.min(Math.max(mobile ? 1.85 : 1.52, devicePixelRatio), Math.sqrt(5.8e6 / w / h), 3),
    );
    this.renderer.setSize(Math.round(w * this.factor), Math.round(h * this.factor), false);
    const head = this.dom.root.querySelector('header')!.getBoundingClientRect();
    const bottom = Math.min(
      this.dom.get('dock').getBoundingClientRect().top,
      this.dom.get('tools').getBoundingClientRect().top,
    );
    const y = head.bottom + Math.min(12, h * 0.012);
    const pad = h < 525 ? 7 : Math.min(32, h * 0.026);
    // Large exhibition screens leave an extra two percent on either side.
    const fill = mobile ? 0.929 : 0.904 - 0.042 * smooth(between(w, 1440, 1600));
    this.safe = { x: w * (1 - fill) * 0.5, y, w: w * fill, h: Math.max(36, bottom - y - pad) };
  }
  mini(canvas: HTMLCanvasElement, draw: () => void, scale = 2) {
    const w = Math.min(this.canvas.width, Math.ceil((parseFloat(canvas.dataset.w ?? '') || 148) * scale));
    const h = Math.min(this.canvas.height, Math.ceil((parseFloat(canvas.dataset.h ?? '') || 74) * scale));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const renderer = this.renderer;
    renderer.setViewport(0, 0, w, h);
    renderer.setScissor(0, 0, w, h);
    renderer.setScissorTest(true);
    draw();
    const ctx = canvas.getContext('2d')!;
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(this.canvas, 0, this.canvas.height - h, w, h, 0, 0, w, h);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, this.canvas.width, this.canvas.height);
  }
  thumbnail(
    canvas: HTMLCanvasElement,
    lens: Lens,
    angles: Look,
    full = false,
    hood = false,
    zoom = 1,
    focal = 15,
    focus = 0.38,
    longPair = true,
  ) {
    this.rig.arrange(lens, { ...neutralPose(), mount: 1, hood: hood ? 1 : 0, focal, focus });
    this.ring.visible = false;
    for (const { mesh, assembly, joint } of this.rig.components)
      if (assembly === 'camera' || (!full && (joint === 'adapter' || joint === 'lensKey')))
        mesh.visible = false;
    this.mini(canvas, () => {
      const w = canvas.width,
        h = canvas.height;
      const minSpan = full
        ? Math.max(longPair ? 107 : 81, ((longPair ? (hood ? 319 : 245) : hood ? 145 : 114) * h) / w)
        : 0;
      fit(
        this.detailCamera,
        this.rig.components,
        angles,
        w,
        h,
        { x: w * 0.055, y: h * 0.09, w: w * 0.89, h: h * 0.81 },
        zoom,
        0,
        0,
        minSpan,
      );
      this.renderer.render(this.rig.scene, this.detailCamera);
    });
  }
  thumbnails() {
    for (const lens of lenses) {
      this.thumbnail(
        this.dom.root.querySelector<HTMLCanvasElement>('[data-lens="' + lens + '"] canvas')!,
        lens,
        {
          yaw: lens === 'macro' ? -63 : lens === 'kit' ? -37 : -27,
          pitch: lens === 'macro' ? 11 : 16,
          roll: lens === 'macro' ? 0 : -4,
        },
      );
    }
  }
  draw(frame: Frame) {
    const { lens, pose, rect, selection, markers } = frame;
    const { width: w, height: h, camera, rig, renderer, lighting } = this;
    if (lens !== this.lastLens) {
      this.previous = pose.withdraw > 12 ? this.layout : undefined;
      this.lastLens = lens;
    }
    if (pose.withdraw < 0.01) this.previous = undefined;
    rig.arrange(lens, pose);
    lighting.display.update(lens, pose, frame.aperture);
    this.layout = fit(
      camera,
      rig.components,
      pose,
      w,
      h,
      rect,
      pose.zoom,
      pose.panX,
      pose.panY,
      frame.minSpan ?? 0,
      selection
        ? selection === 'finder' && pose.finder < 0.1
          ? rig.anchor('shoe')
          : selection === 'hood' && pose.hood < 0.1
            ? rig.anchor('front')
            : rig.anchor(selection)
        : undefined,
      pose.detail,
      this.previous,
      smooth(between(pose.withdraw, 26, 6)),
    );
    if (pose.service > 0 && pose.service < 1) {
      const a = this.layout;
      const b = fit(
        camera,
        rig.components.filter((c) => c.assembly === 'camera'),
        pose,
        w,
        h,
        rect,
        pose.zoom,
        pose.panX,
        pose.panY,
      );
      const k = pose.service;
      const scale = mix(a.scale, b.scale, k),
        offset = a.focus.clone().lerp(b.focus, k);
      applyFrame(camera, w, h, scale, offset.x, offset.y);
      const from = a.body,
        to = b.body;
      this.layout = {
        ...a,
        scale,
        focus: offset,
        body: {
          x: mix(from.x, to.x, k),
          y: mix(from.y, to.y, k),
          w: mix(from.w, to.w, k),
          h: mix(from.h, to.h, k),
        },
      };
    }
    const { body, lens: optic } = this.layout;
    const f = frame.framing;
    if (f?.weight) {
      const point = new T.Vector3(...f.target).applyMatrix4(camera.matrixWorldInverse);
      const scale = Math.min(rect.w / f.width, rect.h / f.height);
      const at = view(rect),
        a = this.layout;
      const focal = 2680 / -point.z;
      applyFrame(
        camera,
        w,
        h,
        mix(a.scale, scale, f.weight),
        mix(a.focus.x, at.x - point.x * focal * scale, f.weight),
        mix(a.focus.y, at.y + point.y * focal * scale, f.weight),
      );
    }
    this.dom.get('stage').style.opacity = String(1 - (f?.weight ?? 0));
    // Composite the complete image so the glass, mount and reflections fade together.
    this.canvas.style.opacity = String(pose.opacity);
    this.ring.visible =
      pose.service < 0.25 && pose.split < 0.06 && rig.distance > 12 && pose.handoff < 0.96;
    this.ring.position.z = rig.distance * 0.571;
    this.ring.material.uniforms.strength.value = smooth(between(rig.distance, 12, 46)) * (1 - pose.handoff);
    this.ring.renderOrder = 2;
    this.paintGround(body, optic, pose, rect);
    if (frame.tech) this.magnifier(frame.tech);
    renderer.render(rig.scene, camera);
    this.placeMarkers(markers && pose.handoff < 0.01 && pose.opacity === 1, rect);
  }
  private magnifier(item: NonNullable<Frame['tech']>) {
    const { canvas, part, look, span } = item;
    const { rig } = this;
    const restore: (() => void)[] = [];
    // Sight lines in the loupe are independent of the large stage. Removing a
    // hood or finder leaves it available to inspect and reattach in the loupe.
    for (const c of rig.components) {
      const m = c.mesh;
      const filter = part === 'electronics' || part === 'finder' || part === 'hood' || part === 'adapter';
      const cameraPart = [
        'base',
        'battery',
        'electronics',
        'microphone',
        'terminals',
        'release',
        'flash',
        'power',
        'body',
        'mount',
        'sensor',
        'controls',
        'lcd',
        'dial',
        'shutter',
        'exposure',
        'grip',
        'shoe',
      ].includes(part);
      if (c.assembly === rig.lens && m.visible && m.material.uniforms.uFade.value < 0.995) {
        const old = m.material.uniforms.uFade.value;
        restore.push(() => {
          m.material.uniforms.uFade.value = old;
        });
        m.material.uniforms.uFade.value = 1;
      }
      const mute =
        (filter && c.part !== part) ||
        (cameraPart && c.assembly !== 'camera') ||
        (!cameraPart && part !== 'finder' && c.assembly === 'camera') ||
        (part === 'shoe' && c.part === 'finder') ||
        (!filter && c.part === 'hood') ||
        (part === 'front' && c.part !== 'front' && rig.pose.split > 0.25);
      const solo = filter && c.part === part && (c.assembly === 'camera' || c.assembly === rig.lens);
      if (mute || solo) {
        const before = m.visible,
          fade = m.material.uniforms.uFade.value;
        restore.push(() => {
          m.visible = before;
          m.material.uniforms.uFade.value = fade;
        });
        m.visible = solo;
        m.material.uniforms.uFade.value = 1;
      }
    }
    const visible = this.ring.visible;
    this.ring.visible = false;
    this.mini(canvas, () => {
      const w = canvas.width,
        h = canvas.height;
      const pt = rig.anchor(part);
      closeCamera(this.detailCamera, look, pt, span, w, h);
      this.renderer.render(rig.scene, this.detailCamera);
    });
    // A fading lens can be both muted and isolated. Unwind in reverse order.
    for (let i = restore.length - 1; i >= 0; --i) restore[i]();
    this.ring.visible = visible;
  }
  private paintGround(body: Rect, lens: Rect, p: Pose, box: Rect) {
    const camera = this.dom.get('body-shade'),
      tube = this.dom.get('optic-shade'),
      floor = this.dom.get('plinth');
    const baseline = box.y + box.h - box.h * 0.016;
    const stageH = clamp(box.h * 0.267, 40, Math.min(this.height * 0.225, box.w * 0.192));
    const width =
      box.w * 1.068 +
      (this.width * 0.967 - box.w * 1.068) * smooth(between(box.w / this.width, 0.77, 0.85));
    Object.assign(floor.style, {
      left: px(box.x + (box.w - width) / 2),
      top: px(baseline - stageH * 0.316),
      height: px(stageH),
      width: px(width),
    });
    const shadow = (el: HTMLElement, b: Rect, t: number, amount: number) => {
      if (!Number.isFinite(b.w) || b.w < 1 || amount <= 0.001) {
        el.style.display = 'none';
        return;
      }
      const w = clamp(b.w * (t ? 1.24 : 1.53), box.w * 0.14, box.w * 0.79);
      const vertical = this.width < this.height * 0.82;
      const h = stageH * (t ? 0.66 : 0.745);
      const x = clamp(b.x + b.w * 0.5 + (vertical && t ? b.w * 0.23 : 0), box.x, box.x + box.w);
      const spread = clamp((baseline - (b.y + b.h)) / Math.max(1, box.h));
      const y = baseline + (t ? 0.026 : -0.008) * box.h - clamp(spread * box.h * 0.16, 0, stageH * 0.41);
      const lean =
        t && !vertical ? clamp((p.pitch / 14) * Math.cos((p.yaw * Math.PI) / 180) * 4.8, -6, 6) : 0;
      Object.assign(el.style, {
        display: 'block',
        left: px(x - w * 0.5),
        width: px(w),
        height: px(h),
        top: px(y - h * 0.5),
        opacity: String(amount * (vertical && !t ? 0.23 : 1)),
        transform: 'rotate(' + lean + 'deg)',
      });
    };
    const fade = p.opacity * (1 - smooth(between(p.zoom, 1.1, 2)));
    shadow(camera, body, 0, 0.86 * fade);
    shadow(tube, lens, 1, 0.96 * fade * (1 - p.handoff) * (1 - smooth(between(p.service, 0.05, 0.6))));
  }
  private placeMarkers(enabled: boolean, rect: Rect) {
    const { rig, camera, width: w, height: h } = this;
    const placed: T.Vector2[] = [];
    for (const el of this.marks) {
      const part = el.dataset.part as Part;
      if (!enabled || (part === 'finder' && rig.pose.finder < 0.97)) {
        el.hidden = true;
        continue;
      }
      const at = rig.anchor(part, true),
        pt = project(at, camera, w, h);
      if (
        pt.x < rect.x - 12 ||
        pt.x > rect.x + rect.w + 12 ||
        pt.y < rect.y - 2 ||
        pt.y > rect.y + rect.h + 2 ||
        placed.some((prev) => prev.distanceTo(pt) < 39)
      ) {
        el.hidden = true;
        continue;
      }
      if (!rig.visibleAt(camera, new T.Vector2((2 * pt.x) / w - 1, 1 - (2 * pt.y) / h), at, part)) {
        el.hidden = true;
        continue;
      }
      el.style.left = px(pt.x);
      el.style.top = px(pt.y);
      el.hidden = false;
      placed.push(pt);
    }
  }
}
export async function makeStage(dom: StudioDom, signal: AbortSignal) {
  const { shop, pebble, satin } = await loadSurfaces(signal);
  signal.throwIfAborted();
  const ink = machine(shop);
  const lights = new StudioLight(shop.palette, pebble, satin, ink);
  const parts = shop.finish(lights.material);
  const rig = new Rig(parts, lights);
  let stage: Stage | undefined;
  try {
    stage = new Stage(dom, rig, lights);
    preparePicking(parts);
    stage.thumbnails();
    return stage;
  } catch (error) {
    if (stage) stage.dispose();
    else rig.dispose();
    throw error;
  }
}
