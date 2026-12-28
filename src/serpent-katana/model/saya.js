// Saya: the scabbard as a whole — faceted black lacquer, the gilded serpent wound along it,
// a carved iron mouth with fangs, a bladelike end fitting, a cord knob, and the twisted
// shrine rope with its folded paper streamers.
import * as THREE from 'three';
import { buildLacquer, lacquerMat } from './saya-lacquer.js';
import { buildSayaSerpent } from './saya-serpent.js';
import { buildMouth } from './saya-mouth.js';
import { buildEnd } from './saya-end.js';
import { buildKnob } from './saya-knob.js';
import { cord } from './saya-cord.js';

export { SAYA, ry, rz, faceZ } from './saya-section.js';

export function buildSaya(M) {
  const g = new THREE.Group();
  M.lacquer = lacquerMat();
  buildLacquer(M, g);
  buildSayaSerpent(M, g);
  buildMouth(M, g);
  buildEnd(M, g);
  buildKnob(M, g);
  cord(M, g);
  return g;
}
