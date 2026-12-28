import * as THREE from 'three';
import '../lighting-r169.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { VIEWS, distanceScale, pixelRatio, type Triple, type ViewId } from './framing';
import { createFire } from './model/fire.js';
import { createWeapon, type PartId } from './model/weapon.js';
import { buildStudio, disposeTree } from './studio';

const OPEN_SECONDS = 1.8;
const OPEN_ACTION = 0.5;
const TRAVEL_SECONDS = 0.9;
const CYCLE_SECONDS = 16;

export interface StageOptions {
  /** A frozen frame of one authored view, for thumbnails and picture comparisons. */
  capture: ViewId | null;
  reducedMotion: boolean;
}

export interface StageEvents {
  /** The sequence moved the fire or the cylinder. */
  change(heat: number, open: boolean): void;
  pick(part: PartId | null): void;
  frame(): void;
  lost(): void;
}

interface Travel {
  progress: number;
  from: { position: THREE.Vector3; target: THREE.Vector3; fov: number };
  to: { position: THREE.Vector3; target: THREE.Vector3; fov: number };
}

const vector = (v: Triple) => new THREE.Vector3(...v);

/** The study's own renderer. Its bloom, softboxes and fire passes set the look, so it does not share the gallery viewer. */
export class Stage {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(VIEWS.fire.fov, 1, 0.05, 60);
  private readonly controls: OrbitControls;
  private readonly composer: EffectComposer;
  private readonly weapon = createWeapon();
  private readonly fire: ReturnType<typeof createFire>;
  private readonly releaseStudio: () => void;
  private readonly observer: ResizeObserver;
  private readonly listeners = new AbortController();

  private readonly meshesOf = new Map<PartId, THREE.Mesh[]>();
  private readonly ownerOf = new Map<THREE.Object3D, PartId>();
  private readonly glow = new THREE.MeshBasicMaterial({
    color: 0x6fe3ff,
    transparent: true,
    opacity: 0.32,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  private highlights: THREE.Mesh[] = [];

  private heat: number = VIEWS.fire.heat;
  private opening = 0;
  private open = false;
  private cycle: number | null = null;
  private travel: Travel | null = null;
  private time = 1;
  private last: number | null = null;
  private shadowKey = '';
  private scale = 1;
  private disposed = false;

  constructor(
    private readonly mount: HTMLElement,
    private readonly options: StageOptions,
    private readonly events: StageEvents,
  ) {
    const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.renderer = renderer;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    // Shadows only change when the mechanism or the scales move.
    renderer.shadowMap.autoUpdate = false;
    const canvas = renderer.domElement;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'Dragon Revolver. Drag to orbit, scroll or pinch to zoom, select a part to inspect it.');
    mount.append(canvas);

    const small = Math.min(mount.clientWidth, mount.clientHeight) < 600;
    this.releaseStudio = buildStudio(renderer, this.scene, small ? 2048 : 4096);

    this.scene.add(this.weapon.group);
    this.indexParts();
    this.fire = createFire({ renderer, scene: this.scene, weapon: this.weapon });
    this.scene.add(this.fire.group);

    this.composer = new EffectComposer(
      renderer,
      new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }),
    );
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    // Squared, because the bloom pass used to apply its strength a second time when it blended.
    this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(4, 4), 0.26 ** 2, 0.5, 1.25));
    this.composer.addPass(new OutputPass());

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = !options.reducedMotion;
    this.controls.enablePan = false;
    this.controls.addEventListener('start', () => { this.travel = null; });

    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(mount);
    this.resize();

    const start = options.capture ?? 'fire';
    this.place(start);
    if (options.capture) {
      this.heat = VIEWS[start].heat;
      this.opening = VIEWS[start].action / OPEN_ACTION;
      this.time = VIEWS[start].time;
    }

    this.listen(canvas);
    renderer.setAnimationLoop((now) => this.frame(now));
  }

  setHeat(heat: number): void {
    this.cycle = null;
    this.heat = heat;
  }

  setOpen(open: boolean): void {
    this.cycle = null;
    this.open = open;
  }

  /** Let the fire rise and fall while the cylinder opens and closes. */
  setSequence(on: boolean): void {
    this.cycle = on ? 0 : null;
  }

  look(id: ViewId): void {
    const view = VIEWS[id];
    const target = vector(view.target);
    const position = vector(view.camera).sub(target).multiplyScalar(this.scale).add(target);
    this.travelTo(position, target, view.fov);
  }

  /** Tint one part. `approach` also brings the camera to it. */
  select(id: PartId | null, approach = false): void {
    for (const mesh of this.highlights) mesh.removeFromParent();
    this.highlights = [];
    const meshes = id ? this.meshesOf.get(id) : undefined;
    if (!meshes) return;
    const bounds = new THREE.Box3();
    for (const mesh of meshes) {
      bounds.expandByObject(mesh);
      const tint = mesh instanceof THREE.InstancedMesh
        ? new THREE.InstancedMesh(mesh.geometry, this.glow, 0)
        : new THREE.Mesh(mesh.geometry, this.glow);
      if (mesh instanceof THREE.InstancedMesh && tint instanceof THREE.InstancedMesh) {
        tint.instanceMatrix = mesh.instanceMatrix;
        tint.count = mesh.count;
      }
      tint.frustumCulled = false;
      tint.renderOrder = 4;
      tint.raycast = () => {};
      mesh.add(tint);
      this.highlights.push(tint);
    }
    if (!approach) return;
    const sphere = bounds.getBoundingSphere(new THREE.Sphere());
    const direction = this.camera.position.clone().sub(this.controls.target).normalize();
    const reach = Math.max(1.7, (sphere.radius * 1.5) / Math.sin(THREE.MathUtils.degToRad(this.camera.fov / 2)));
    const position = sphere.center.clone().addScaledVector(direction, Math.min(reach, 7) * this.scale);
    this.travelTo(position, sphere.center, this.camera.fov);
  }

  triangles(id: PartId): number {
    let total = 0;
    for (const mesh of this.meshesOf.get(id) ?? []) {
      const { index, attributes } = mesh.geometry;
      const instances = mesh instanceof THREE.InstancedMesh ? mesh.count : 1;
      total += ((index ?? attributes.position).count / 3) * instances;
    }
    return Math.round(total);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.listeners.abort();
    this.observer.disconnect();
    this.renderer.setAnimationLoop(null);
    this.select(null);
    this.glow.dispose();
    this.controls.dispose();
    this.fire.dispose();
    this.fire.group.removeFromParent();
    disposeTree(this.scene);
    this.releaseStudio();
    for (const pass of this.composer.passes) pass.dispose();
    this.composer.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  /** Shadows, and one owner per mesh: the closest named ancestor. */
  private indexParts(): void {
    const roots = new Map<THREE.Object3D, PartId>();
    for (const [id, objects] of Object.entries(this.weapon.parts) as Array<[PartId, THREE.Object3D[]]>) {
      for (const object of objects) roots.set(object, id);
    }
    this.weapon.group.traverse((object) => {
      const id = roots.get(object) ?? (object.parent ? this.ownerOf.get(object.parent) : undefined);
      if (id) this.ownerOf.set(object, id);
      if (!(object instanceof THREE.Mesh)) return;
      if (id) this.meshesOf.set(id, [...(this.meshesOf.get(id) ?? []), object]);
      const material = object.material as THREE.Material | THREE.Material[];
      if (Array.isArray(material) || !(material.transparent || material instanceof THREE.ShaderMaterial)) {
        object.castShadow = object.receiveShadow = true;
      }
    });
  }

  private listen(canvas: HTMLCanvasElement): void {
    const { signal } = this.listeners;
    let down: { x: number; y: number; id: number } | null = null;
    canvas.addEventListener('pointerdown', (event) => {
      // A second finger turns the gesture into a pinch, never a tap.
      down = down ? null : { x: event.clientX, y: event.clientY, id: event.pointerId };
    }, { signal });
    canvas.addEventListener('pointercancel', () => { down = null; }, { signal });
    canvas.addEventListener('pointerup', (event) => {
      const tap = down?.id === event.pointerId
        && Math.hypot(event.clientX - down.x, event.clientY - down.y) < (event.pointerType === 'touch' ? 9 : 5);
      down = null;
      if (tap) this.events.pick(this.partAt(event));
    }, { signal });
    canvas.addEventListener('webglcontextlost', () => this.events.lost(), { signal });
  }

  private partAt(event: PointerEvent): PartId | null {
    const box = this.renderer.domElement.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((event.clientX - box.left) / box.width) * 2 - 1,
      1 - ((event.clientY - box.top) / box.height) * 2,
    );
    const ray = new THREE.Raycaster();
    ray.setFromCamera(pointer, this.camera);
    const hit = ray.intersectObject(this.weapon.group, true)[0];
    return hit ? this.ownerOf.get(hit.object) ?? null : null;
  }

  private place(id: ViewId): void {
    this.look(id);
    if (this.travel) this.travel.progress = 1;
    this.advanceTravel(0);
  }

  private travelTo(position: THREE.Vector3, target: THREE.Vector3, fov: number): void {
    this.travel = {
      progress: this.options.reducedMotion ? 1 : 0,
      from: { position: this.camera.position.clone(), target: this.controls.target.clone(), fov: this.camera.fov },
      to: { position, target, fov },
    };
  }

  private advanceTravel(dt: number): void {
    const { travel } = this;
    if (!travel) return;
    travel.progress = Math.min(1, travel.progress + dt / TRAVEL_SECONDS);
    const k = THREE.MathUtils.smootherstep(travel.progress, 0, 1);
    this.camera.position.lerpVectors(travel.from.position, travel.to.position, k);
    this.controls.target.lerpVectors(travel.from.target, travel.to.target, k);
    this.camera.fov = THREE.MathUtils.lerp(travel.from.fov, travel.to.fov, k);
    this.camera.updateProjectionMatrix();
    if (travel.progress === 1) this.travel = null;
  }

  private resize(): void {
    const width = Math.max(2, this.mount.clientWidth);
    const height = Math.max(2, this.mount.clientHeight);
    const ratio = pixelRatio(width, height, window.devicePixelRatio);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height);
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();

    // Keep the visitor's angle and zoom when a phone turns or a window narrows.
    const next = distanceScale(this.camera.aspect);
    const { target } = this.controls;
    const change = next / this.scale;
    this.camera.position.sub(target).multiplyScalar(change).add(target);
    this.travel?.to.position.sub(this.travel.to.target).multiplyScalar(change).add(this.travel.to.target);
    this.scale = next;
    this.controls.minDistance = 1.2;
    this.controls.maxDistance = Math.min(28, 11 * next);
  }

  private frame(now: number): void {
    const dt = this.last === null ? 0 : Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    if (!this.options.capture) this.animate(dt);

    const state = { heat: this.heat, action: this.opening * OPEN_ACTION };
    this.weapon.update(this.time, state);
    const key = `${state.heat.toFixed(2)} ${state.action.toFixed(4)}`;
    if (key !== this.shadowKey) {
      this.shadowKey = key;
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.advanceTravel(dt);
    this.controls.update();
    this.fire.update(this.time, { ...state, camera: this.camera });
    this.composer.render(dt);
    this.events.frame();
  }

  private animate(dt: number): void {
    if (!this.options.reducedMotion) this.time += dt;
    if (this.cycle !== null) {
      this.cycle = (this.cycle + dt) % CYCLE_SECONDS;
      const t = this.cycle / CYCLE_SECONDS;
      this.heat = 0.55 - 0.45 * Math.cos(t * Math.PI * 2);
      this.open = t > 0.55 && t < 0.85;
      this.events.change(this.heat, this.open);
    }
    const goal = this.open ? 1 : 0;
    const step = this.options.reducedMotion ? 1 : dt / OPEN_SECONDS;
    this.opening += Math.sign(goal - this.opening) * Math.min(Math.abs(goal - this.opening), step);
  }
}
