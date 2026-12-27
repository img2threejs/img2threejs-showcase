// The small serpent that winds round the blade for ever: when it is there and where it is.
// A pure function of time; with `on` false nothing of it is shown and nothing else changes. The film timing and
// the loop views live in index-film.js.
import { createSnake } from './snake.js';
import { createSteel } from './steel.js';
import { LENGTH, PERIOD, ROUND } from './path.js';
import { coilInFilm, coilLoop } from './index-film.js';

export { PERIOD };

export function createCoil(sword) {
  const snake = createSnake(sword);
  const steel = createSteel(sword);
  const self = {
    on: true, PERIOD, ROUND, LENGTH, snake, steel, active: false, live: null,
  };
  // In the film: the plain film state, with the small serpent added when it is on.
  self.wrap = film => {
    const plain = film.state;
    return {
      ...film, plain,
      state: t => {
        const s = plain(t);
        if (self.on) s.coil = coilInFilm(t, s);
        return s;
      },
    };
  };
  // On its own: one exact round, for ever.
  self.loop = (t, view = 'hero') => coilLoop(t, view);
  self.update = st => {
    self.active = !!st;
    if (!st) { snake.hide(); steel.hide(); return; }
    self.live = { ...snake.update(st), frost: st.frost };
    steel.update(snake, self.live);
  };
  self.camera = v => steel.camera(v);
  return self;
}
