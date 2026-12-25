export type Triple = readonly [number, number, number];

export interface View {
  label: string;
  heat: number;
  /** Mechanism position the view was composed for: 0 closed, 0.5 fully open. */
  action: number;
  /** Animation time in seconds, used only by capture runs. */
  time: number;
  camera: Triple;
  target: Triple;
  fov: number;
}

export const VIEWS = {
  fire: { label: 'Fire', heat: 1, action: 0, time: 2.3, camera: [2.6, 0.55, 5.9], target: [0.5, 0.22, 0], fov: 36 },
  hero: { label: 'Side', heat: 0.12, action: 0, time: 1, camera: [1.75, 0.8, 5.75], target: [0.06, 0.05, 0], fov: 32 },
  open: { label: 'Cylinder', heat: 0.55, action: 0.5, time: 3.1, camera: [-2, 2.35, 5.05], target: [0.1, 0, 0.1], fov: 33 },
  macro: { label: 'Close-up', heat: 0.35, action: 0.15, time: 4, camera: [0.6, 0.75, 2.5], target: [0.02, 0.24, 0], fov: 32 },
  muzzle: { label: 'Muzzle', heat: 0.9, action: 0, time: 5.2, camera: [4.5, 0.75, 2.9], target: [1.15, 0.32, 0], fov: 34 },
} as const satisfies Record<string, View>;

export type ViewId = keyof typeof VIEWS;

export function isView(value: string | null): value is ViewId {
  return value !== null && Object.keys(VIEWS).includes(value);
}

/** The views were composed at 16:9. Below this aspect the sides would be cropped. */
const NARROWEST_AUTHORED = 1.5;

/** How much further back the camera stands so that a narrow stage keeps the authored width. */
export function distanceScale(aspect: number): number {
  return Math.max(1, NARROWEST_AUTHORED / aspect);
}

/** Pixels are the main cost: the fire is ray-marched and the scene is drawn twice per frame. */
export function pixelRatio(width: number, height: number, device: number): number {
  if (Math.min(width, height) < 600) return Math.min(1.25, device);
  const budget = Math.sqrt(5.2e6 / (width * height));
  return Math.max(1, Math.min(2, budget, Math.max(1.5, device)));
}
