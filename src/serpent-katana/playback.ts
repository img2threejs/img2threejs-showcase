import type { ViewId } from './framing';

/** Seconds of the performance, one continuous shot. */
export const DURATION = 18;

/**
 * What is on screen and how far into it. The opening view and the close-ups run for ever. The
 * performance runs once; its last shot is then held, and keeps moving only while the small serpent
 * winds. A visitor who prefers reduced motion sees still views and nothing moves until they press play.
 */
export function createPlayback(reducedMotion: boolean) {
  let view: ViewId | 'film' = 'sword';
  let clock = 0;
  let serpent = true;
  const animating = () => (view === 'film'
    ? clock < DURATION || (serpent && !reducedMotion)
    : !reducedMotion);

  return {
    get view() { return view; },
    get clock() { return clock; },
    get serpent() { return serpent; },
    get animating() { return animating(); },
    get ended() { return view === 'film' && clock >= DURATION; },
    tick(seconds: number) {
      if (!animating()) return;
      clock += seconds;
      if (view === 'film' && clock > DURATION && (reducedMotion || !serpent)) clock = DURATION;
    },
    play() {
      view = 'film';
      clock = 0;
    },
    look(next: ViewId) {
      view = next;
      clock = 0;
    },
    setSerpent(on: boolean) {
      serpent = on;
      if (!on && view === 'film') clock = Math.min(clock, DURATION);
    },
  };
}
