// The still views. A camera is a target, a direction (azimuth and elevation in degrees) and a distance.
import { HERO_SAYA } from './views-shared.js';
import { hero, awake } from './views-hero.js';
import { head, headFront, headSide, headTop, strike, skinMacro } from './views-head.js';
import { edge, guard, handle, eyeFar, eyeNear, bladeMacro, handleMacro } from './views-steel.js';
import { burst, rake, giant, wave } from './views-film.js';
import { scabbard } from './views-saya.js';

export { HERO_SAYA };

// The order is the order the render scripts see in window.__gun.views.
export const VIEWS = {
  hero, awake,
  head, 'head-front': headFront, 'head-side': headSide, 'head-top': headTop,
  strike, 'skin-macro': skinMacro,
  edge, guard, handle, 'eye-far': eyeFar, 'eye-near': eyeNear,
  'blade-macro': bladeMacro, 'handle-macro': handleMacro,
  burst, rake, giant, wave,
  scabbard,
};
