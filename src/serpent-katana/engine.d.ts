import type * as THREE from 'three';
import type { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

/** A camera as the model describes it: a target with azimuth, elevation and distance, or a follow direction. */
export interface CameraState {
  az?: number;
  el?: number;
  dist: number;
  fov: number;
  roll?: number;
  target?: number[];
  [key: string]: unknown;
}

/** One instant of the picture. The stage only reads the camera and the small serpent. */
export interface PictureState {
  camera: CameraState;
  coil?: { t: number } | null;
  [key: string]: unknown;
}

export interface ModelView {
  time: number;
  spirit: string;
  [key: string]: unknown;
}

export interface Scene {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  post: { bloom: UnrealBloomPass };
  resize(width: number, height: number): void;
  coil: {
    on: boolean;
    PERIOD: number;
    loop(seconds: number, view: 'hero'): PictureState;
    snake: { serpent: { group: THREE.Object3D } };
    steel: { mesh: THREE.Object3D };
  };
  film: { state(seconds: number): PictureState };
  spirit: { group: THREE.Object3D };
  fx: { group: THREE.Object3D; giant: { serpent: { group: THREE.Object3D } } };
  sword: { sword: THREE.Object3D; saya: THREE.Object3D };
}

export function buildScene(stage: HTMLElement): Scene;
export function makeSetCamera(scene: Scene): (camera: CameraState) => THREE.Vector3;
export function makeRender(context: Scene & { setCamera: (camera: CameraState) => THREE.Vector3 }): (state: PictureState) => void;
export function makeStills(scene: Scene): { stillState(view: ModelView): PictureState };
export const MODEL_VIEWS: Record<string, ModelView>;
export function setPalette(name: 'ice'): void;
export const CLAY: object | null;
export function loadClay(packed: ArrayBuffer): Promise<void>;
export const U: { uSoulTex: { value: THREE.Texture | null } };
