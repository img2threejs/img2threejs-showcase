// A closed head as one carving (or one soul): skull, jaw, brows, horns, scales and lips.
import { upper, lower } from './head-curves.js';
import { join, skullGeo, jawGeo } from './head-data.js';
import { scaleGeo } from './head-scales.js';
import { crownGeo, browGeo } from './head-horns.js';
import { lipGeo } from './head-lips.js';

export function sculptGeo({ scales = 1, crown = true, lips = true, nu = 96, nv = 130 } = {}) {   // the whole head
  // The shells first, then the brows, lips, scales and crown, in that order.
  const list = [skullGeo(nu, nv), jawGeo(nu, nv), browGeo()];   // the three shells
  if (lips) {
    list.push(lipGeo(upper, .085), lipGeo(lower, .085, 8.85));
  }
  if (scales) {
    list.push(scaleGeo(scales));
  }
  if (crown) {
    list.push(crownGeo());
  }
  return join(list);
}
