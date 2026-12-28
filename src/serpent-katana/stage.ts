import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import headUrl from './data/head.bin?url';
import {
  CLAY, MODEL_VIEWS, U, buildScene, loadClay, makeRender, makeSetCamera, makeStills, setPalette,
  type CameraState, type PictureState, type Scene,
} from './engine.js';
import { VIEWS, frameFor, pixelRatio, type ViewId } from './framing';
import { countModel, type ModelCounts } from './metrics';
import { createPlayback, DURATION } from './playback';

/** A frozen frame for thumbnails and picture comparisons: a model view by name, `sword` or `film`. */
export interface Shot {
  view: string;
  time: number;
}

export interface StageOptions {
  capture: Shot | null;
  reducedMotion: boolean;
}

export interface StageEvents {
  /** What is on screen changed, or the performance was paused or reached its end. */
  change(view: ViewId | 'film', ended: boolean, paused: boolean, serpent: boolean): void;
  /** Seconds into the performance, with each frame of it. */
  time(clock: number): void;
  frame(): void;
  lost(): void;
}

const DEGREES = 180 / Math.PI;

/** What the picture answers to, for a screen reader. The film camera takes no drag, zoom or arrow keys. */
function describe(view: ViewId | 'film', ended: boolean, paused: boolean): string {
  if (view !== 'film') {
    return 'Serpent Katana. Drag to orbit, scroll or pinch to zoom. '
      + 'With a keyboard, the arrow keys orbit, plus and minus zoom, and 0 returns to the composed view.';
  }
  const space = ended ? '' : `Space to ${paused ? 'resume' : 'pause'}, `;
  return `Serpent Katana, the full animation through the film camera. Press ${space}Escape to return to exploring.`;
}

/** Fetch and unpack the sculpted head. It is kept, so a second visit does not fetch it again. */
export async function loadHead(signal: AbortSignal): Promise<void> {
  if (CLAY) return;
  const response = await fetch(headUrl, { signal });
  if (!response.ok) throw new Error(`The head data did not load: ${response.status}`);
  await loadClay(await response.arrayBuffer());
}

export class Stage {
  /** What the model is built of. */
  readonly counts: ModelCounts;
  private readonly model: Scene;
  private readonly render: (state: PictureState) => void;
  private readonly stills: ReturnType<typeof makeStills>;
  private readonly controls: OrbitControls;
  private readonly observer: ResizeObserver;
  private readonly listeners = new AbortController();
  private readonly playback: ReturnType<typeof createPlayback>;
  /** Where the model's camera last looked, in world space. */
  private readonly target = new THREE.Vector3();
  /** Set once the visitor takes the camera: the lens they left the composed shot with. */
  private free: { fov: number; roll: number } | null = null;
  private roll = 0;
  /**
   * Frames a still picture still has to draw after a change. It takes two: the model's haze reads
   * the shadow matrix before the scene redraws the shadows, so the first frame has the old one.
   */
  private pending = 2;
  private last: number | null = null;
  private shown = '';
  private built = false;
  private disposed = false;

  /** `loadHead` must have finished first. */
  constructor(
    private readonly mount: HTMLElement,
    private readonly options: StageOptions,
    private readonly events: StageEvents,
  ) {
    setPalette('ice');
    this.model = buildScene(mount);
    const { renderer, camera } = this.model;
    const setCamera = makeSetCamera(this.model);
    this.render = makeRender({
      ...this.model,
      setCamera: (state: CameraState) => {
        const looked = setCamera(state);
        this.target.copy(looked);
        return looked;
      },
    });
    this.stills = makeStills(this.model);
    const { sword, spirit, fx, coil } = this.model;
    this.counts = countModel([
      ['Sword', sword.sword], ['Scabbard', sword.saya], ['Small serpent', coil.snake.serpent.group, coil.steel.mesh],
      ['Great serpent', spirit.group], ['Colossus serpent', fx.giant.serpent.group], ['Effects', fx.group],
    ]);
    this.playback = createPlayback(options.reducedMotion);

    const canvas = renderer.domElement;
    canvas.tabIndex = 0;
    canvas.setAttribute('role', 'application');
    canvas.setAttribute('aria-label', describe('sword', false, false));

    this.controls = new OrbitControls(camera, canvas);
    this.controls.enablePan = false;
    this.controls.minDistance = 3;
    this.controls.maxDistance = 400;
    this.controls.addEventListener('change', () => this.take());

    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(mount);
    this.resize();
    this.listen(canvas);
    renderer.setAnimationLoop(() => this.frame());
  }

  /** Whether the shot can start at once: the first run builds its shaders, which takes a second or so. */
  get warmed(): boolean {
    return this.built;
  }

  /** The whole performance from its first frame, with the film camera. */
  play(): void {
    this.warm();
    this.playback.play();
    this.controls.enabled = false;
    this.release();
  }

  pause(): void {
    this.playback.pause();
    this.report();
  }

  resume(): void {
    this.playback.resume();
    // The time spent paused is not part of the shot.
    this.last = null;
    this.report();
  }

  look(view: ViewId): void {
    this.playback.look(view);
    this.controls.enabled = true;
    this.release();
  }

  setSerpent(on: boolean): void {
    this.playback.setSerpent(on);
    this.pending = 2;
    // Said at once: a second press before the next frame must see the first one's result.
    this.report();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const { renderer, scene, post } = this.model;
    this.listeners.abort();
    this.observer.disconnect();
    renderer.setAnimationLoop(null);
    this.controls.dispose();
    scene.traverse((object) => {
      const { geometry, material } = object as THREE.Mesh;
      geometry?.dispose();
      for (const each of [material ?? []].flat()) {
        for (const value of Object.values(each)) if (value instanceof THREE.Texture) value.dispose();
        each.dispose();
      }
      if (object instanceof THREE.InstancedMesh) object.dispose();
      if (object instanceof THREE.Light) object.dispose();
    });
    scene.environment?.dispose();
    // Also frees the full-screen triangle that every pass shares.
    post.bloom.dispose();
    U.uSoulTex.value = null;
    renderer.dispose();
    // The remaining render targets and programs go with the context.
    renderer.forceContextLoss();
    renderer.domElement.remove();
  }

  /**
   * The first time, draw moments from all through the shot, so no shader is built in the middle of
   * it. None of them is seen: the browser shows only what the next frame draws over them.
   */
  private warm(): void {
    if (this.built) return;
    this.built = true;
    this.model.coil.on = true;
    for (let time = 0; time <= DURATION; time += 0.75) this.render(this.model.film.state(time));
    // Wait for the graphics card here, or it would catch up in the first second of the shot.
    const gl = this.model.renderer.getContext();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  }

  private release(): void {
    this.free = null;
    this.last = null;
    this.pending = 2;
  }

  /** The visitor moved the camera: from now on it stays where they put it. */
  private take(): void {
    this.free ??= { fov: this.model.camera.fov, roll: this.roll };
    this.pending = 2;
  }

  private resize(): void {
    const width = Math.max(2, this.mount.clientWidth);
    const height = Math.max(2, this.mount.clientHeight);
    this.model.renderer.setPixelRatio(pixelRatio(width, height, window.devicePixelRatio));
    this.model.resize(width, height);
    this.pending = 2;
  }

  private listen(canvas: HTMLCanvasElement): void {
    const { signal } = this.listeners;
    canvas.addEventListener('dblclick', () => {
      if (this.playback.view !== 'film') this.release();
    }, { signal });
    canvas.addEventListener('webglcontextlost', () => this.events.lost(), { signal });
    // The time a tab spends hidden is not part of the shot.
    document.addEventListener('visibilitychange', () => { this.last = null; }, { signal });
    canvas.addEventListener('keydown', (event) => {
      // The film camera is not the visitor's to move.
      if (this.playback.view === 'film') return;
      const turns: Record<string, [number, number]> = {
        ArrowLeft: [-0.1, 0], ArrowRight: [0.1, 0], ArrowUp: [0, -0.07], ArrowDown: [0, 0.07],
      };
      const zoom = { '+': 0.9, '=': 0.9, '-': 1 / 0.9 }[event.key];
      if (event.key === '0') this.release();
      else if (turns[event.key] || zoom) this.orbit(turns[event.key] ?? [0, 0], zoom ?? 1);
      else return;
      event.preventDefault();
    }, { signal });
  }

  private orbit([around, over]: [number, number], zoom: number): void {
    const { camera } = this.model;
    const offset = new THREE.Spherical().setFromVector3(camera.position.clone().sub(this.controls.target));
    offset.theta += around;
    offset.phi += over;
    offset.makeSafe();
    offset.radius = THREE.MathUtils.clamp(offset.radius * zoom, this.controls.minDistance, this.controls.maxDistance);
    camera.position.setFromSpherical(offset).add(this.controls.target);
    this.take();
  }

  private state(): PictureState {
    const { coil, film } = this.model;
    const { capture } = this.options;
    if (capture) {
      if (capture.view === 'film') return film.state(capture.time);
      if (capture.view === 'sword') return coil.loop(capture.time, 'hero');
      return this.stills.stillState(MODEL_VIEWS[capture.view] ?? MODEL_VIEWS.hero);
    }
    const { view, clock, serpent } = this.playback;
    coil.on = serpent;
    if (view === 'film') return film.state(clock);
    if (view === 'sword') {
      const state = coil.loop(clock, 'hero');
      if (!serpent) delete state.coil;
      return state;
    }
    const still = MODEL_VIEWS[VIEWS[view].model ?? 'hero'];
    const state = this.stills.stillState({ ...still, time: still.time + clock });
    // Not where the great serpent holds the frame.
    if (serpent && still.spirit === 'none') state.coil = { t: clock % coil.PERIOD };
    return state;
  }

  private draw(): void {
    const { camera } = this.model;
    const state = this.state();
    const framing = frameFor(this.options.capture ? 'film' : this.playback.view, camera.aspect);
    camera.zoom = framing.zoom;
    this.roll = (state.camera.roll ?? 0) + framing.roll;
    if (this.free) {
      const offset = new THREE.Spherical().setFromVector3(camera.position.clone().sub(this.controls.target));
      state.camera = {
        az: offset.theta * DEGREES, el: 90 - offset.phi * DEGREES, dist: offset.radius,
        target: this.controls.target.toArray(), fov: this.free.fov, roll: this.free.roll,
      };
    } else {
      state.camera = { ...state.camera, roll: this.roll };
    }
    this.render(state);
    if (!this.free) this.controls.target.copy(this.target);
  }

  private frame(): void {
    // Not the browser's frame time: after a long task, such as the shader build, it is from before it.
    const now = performance.now();
    const seconds = this.last === null ? 0 : Math.min(0.25, (now - this.last) / 1000);
    this.last = now;
    const moving = !this.options.capture && this.playback.animating;
    // A still picture is only drawn again when something changes it.
    if (!moving && this.pending === 0) return;
    if (this.pending > 0) this.pending--;
    if (moving) this.playback.tick(seconds);
    this.draw();
    this.report();
    this.events.frame();
  }

  private report(): void {
    const { view, ended, paused, serpent, clock } = this.playback;
    const shown = `${view} ${ended} ${paused} ${serpent}`;
    if (shown !== this.shown) {
      this.shown = shown;
      this.model.renderer.domElement.setAttribute('aria-label', describe(view, ended, paused));
      this.events.change(view, ended, paused, serpent);
    }
    if (view === 'film') this.events.time(clock);
  }
}
