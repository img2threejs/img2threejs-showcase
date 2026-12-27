// The blade and the soul inside the steel: the cross-section, the geometry, the shader and the
// two-part gold collar. Each lives in its own file; this one is the module's public face.
export {
  L, LK, W0, W1, T0, T1, RIDGE, GROOVE, SOUL_WINDOW, section,
} from './blade-section.js';
export { bladeGeo } from './blade-geo.js';
export { bladeMat } from './blade-mat.js';
export { habakiMat, buildHabaki } from './blade-habaki.js';
