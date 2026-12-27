/** What the page can look at. `model` names a still view of the model; the opening view is its endless loop. */
export const VIEWS = {
  sword: { label: 'Sword', model: null, hold: 16 / 9 },
  eye: { label: 'Eye', model: 'eye-near', hold: 1 },
  handle: { label: 'Handle', model: 'handle', hold: 1.4 },
  guard: { label: 'Guard', model: 'guard', hold: 1 },
  scabbard: { label: 'Scabbard', model: 'scabbard', hold: 1.6 },
  head: { label: 'Serpent head', model: 'head', hold: 1.25 },
} as const;

export type ViewId = keyof typeof VIEWS;
export const VIEW_IDS = Object.keys(VIEWS) as ViewId[];

/** The picture was composed at 16:9; the performance needs all of that width. */
const AUTHORED = 16 / 9;

/**
 * How the camera fits a narrower stage: `zoom` keeps the subject's width in frame without moving
 * the camera, so light, shadow and haze stay as composed. On a tall stage the sword is also rolled
 * onto the diagonal, where it is half as large again. `roll` is in degrees, added to the view's own.
 */
export function frameFor(view: ViewId | 'film', aspect: number): { zoom: number; roll: number } {
  if (view === 'sword' && aspect < 1) return { zoom: Math.min(0.6, aspect / 1.17), roll: -45 };
  const hold = view === 'film' ? AUTHORED : VIEWS[view].hold;
  return { zoom: Math.min(1, aspect / hold), roll: 0 };
}

/**
 * The approved page's ratio. The model draws without antialiasing, so edges need the extra pixels;
 * only a screen past 4K draws fewer, because every pixel is shaded several times a frame.
 */
export function pixelRatio(width: number, height: number, device: number): number {
  const budget = Math.sqrt((3840 * 2160) / (width * height));
  return Math.max(1, Math.min(2, Math.max(1.5, device), budget));
}
