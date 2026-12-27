// The small serpent's endless track: one closed line on the skin of the blade, the clearances, the clock of the
// crawl with its two stops, and the track as the body reads it. The parts live beside this file:
//   path-size.js   the size against the great serpent, and the length of one round
//   path-skin.js   the blade's skin: rings, clearances, and the lookup through them
//   path-track.js  the closed line, laid out flat and wrapped, and the queries on it
//   path-clock.js  the clock of the crawl, and the two stops
//   path-body.js   the track as the serpent's body reads it
export { K, LENGTH, PERIOD } from './path-size.js';
export { ROUND, wrap, where, passing, front } from './path-track.js';
export { STOPS, HALT, headAt, timeAt } from './path-clock.js';
export { createTrack } from './path-body.js';
