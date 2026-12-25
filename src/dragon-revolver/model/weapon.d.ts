import type { Group, Object3D, Vector3 } from 'three';

export type PartId =
  | 'head' | 'jaw' | 'neck' | 'frame' | 'cylinder' | 'cartridges'
  | 'crane' | 'hammer' | 'trigger' | 'tail' | 'grip';

/** heat 0..1 is how much it burns; action 0..1 runs the mechanism, with 0.5 fully open. */
export interface WeaponState {
  heat: number;
  action: number;
  glow?: number;
}

export interface Weapon {
  group: Group;
  anchors: Record<'mouth' | 'gap' | 'neck', Vector3>;
  parts: Record<PartId, Object3D[]>;
  update(time: number, state: WeaponState): void;
}

export function createWeapon(): Weapon;
