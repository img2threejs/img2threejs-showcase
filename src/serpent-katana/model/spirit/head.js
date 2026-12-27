// The serpent head: the shape shared by the living spirit, the soul inside the steel and the
// metal carvings, plus the fangs, sheaths and forked tongue of the living serpent.
// The pieces live in head-curves, head-data, head-scales, head-horns, head-lips, head-fangs,
// head-tongue and head-sculpt; this file is the one place other modules import from.
export { W, LIP, X1, LX1, EYE, upper, lower, normalAt } from './head-curves.js';
export { withData, join, eyeCentre, skullGeo, jawGeo } from './head-data.js';
export { scaleGeo } from './head-scales.js';
export { horn, crownGeo, browGeo } from './head-horns.js';
export { lipGeo } from './head-lips.js';
export { FANG_TIP, fangGeo, sheathGeo } from './head-fangs.js';
export { tongueGeos } from './head-tongue.js';
export { sculptGeo } from './head-sculpt.js';
