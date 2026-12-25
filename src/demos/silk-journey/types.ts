import type * as THREE from 'three';
import type { MaterialKit, StageFx } from './kit';

/**
 * Camera move for one stage, as an orbit around `target`. Each pair is [start, end] and is eased over
 * the stage. Angles are degrees; yaw 0 looks along -Z, positive pitch looks down on the subject.
 */
export interface Shot {
  target: [number, number, number];
  targetEnd?: [number, number, number];
  dist: [number, number];
  yaw: [number, number];
  pitch: [number, number];
  fov?: [number, number];
  roll?: [number, number];
}

export interface Palette {
  /** Backdrop gradient: top, horizon, bottom. */
  sky: [string, string, string];
  /** Soft radial glow behind the subject. */
  halo: string;
  fog: string;
  accent: string;
  /** Key light colour and intensity. */
  key: [string, number];
  rim: [string, number];
  exposure?: number;
  bloom?: number;
}

export interface StageContext {
  fx: StageFx;
  m: MaterialKit;
  /** Mutable per-stage hook that the director calls with the transition amount (0 visible → 1 gone). */
  scene: THREE.Scene;
}

export interface StageInstance {
  root: THREE.Group;
  /**
   * @param p    progress through the stage's own hold, 0 → 1 (it keeps running a little before 0 and
   *             after 1 while the neighbouring transitions overlap)
   * @param time seconds since the tour started
   * @param dt   frame delta in seconds
   */
  update(p: number, time: number, dt: number): void;
}

export interface StageDef {
  id: string;
  /** Short label for the chapter rail. */
  short: string;
  kicker: string;
  title: string;
  caption: string;
  facts: string[];
  /** Real-world size of what is on screen, for the scale bar. */
  scale: string;
  duration: number;
  palette: Palette;
  shot: Shot;
  build(ctx: StageContext): StageInstance;
}
