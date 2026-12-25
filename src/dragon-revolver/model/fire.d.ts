import type { Camera, Group, Scene, WebGLRenderer } from 'three';
import type { Weapon, WeaponState } from './weapon';

export interface Fire {
  group: Group;
  update(time: number, state: WeaponState & { camera: Camera }): void;
  dispose(): void;
}

export function createFire(options: { renderer: WebGLRenderer; scene: Scene; weapon: Weapon }): Fire;
