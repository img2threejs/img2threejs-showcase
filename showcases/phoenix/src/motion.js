export const FEATHER_LOOP = 4;
const GRAVITY = .83;
const DRAG = 2.45;

export function shedDriftTime(age) {
  return -Math.expm1(-DRAG * age) / DRAG;
}

export function shedDrop(velocityY, age) {
  const dampedTime = shedDriftTime(age);
  return velocityY * dampedTime - (GRAVITY / DRAG) * (age - dampedTime);
}
// Canonical phase at uniform precision, including the inclusive slider endpoint.
export function featherPhase(time) {
  const period = FEATHER_LOOP * 1e6;
  return ((Math.round(time * 1e6) % period + period) % period) / 1e6;
}
export const CLIP_SECONDS = FEATHER_LOOP;
export const T_PER_SECOND = Math.PI / 2;
