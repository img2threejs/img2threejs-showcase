/**
 * Silver EOS M6 Mark II, EVF-DC2 and EF-M 15–45mm f/3.5–6.3 IS STM.
 * Independent procedural Three.js study by Hoài Nhớ (github.com/hoainho).
 * Factual sources and use:
 * - Canon Camera Museum body specifications (global.canon, dslr886_en.pdf, pp. 2, 10, 14):
 *   nominal body dimensions, EF-M mount and the 3.0-inch, 3:2 tilting LCD.
 * - Canon Camera Museum body entry (global.canon, dslr886.html): AF Start, focus switch,
 *   removable finder.
 * - Canon Asia EVF-DC2 product overview (asia.canon, evf-dc2/main/product): finish and compatibility.
 * - Canon Camera Museum lens specifications (global.canon, ef453.html): compact and filter
 *   dimensions, silver finish and retracting zoom.
 * Layout, hidden geometry, coatings, accessory sections and the 35° LCD action are illustrative;
 * the action is not the product's full linkage or range. Product names are descriptive only.
 * Not affiliated with or endorsed by Canon. Not a scan or photographic reconstruction.
 * No photographs, manufacturer artwork, brand graphics or sourced mesh data.
 */
import { Group } from 'three';
import { buildBody } from './body';
import { materials } from './fabrication';
import { buildFinder, buildZoom } from './optics';
import { installTilt } from './tilt';

// Model in millimetres, Y up, positive Z along the lens. Only the root converts to viewer units.
export const MM_TO_VIEWER = .02;

export function createEosM6MarkIIModel(): Group {
  const camera = new Group();
  camera.name = 'Silver EOS M6 Mark II study';
  camera.scale.setScalar(MM_TO_VIEWER);
  const finish = materials();
  const lcd = buildBody(camera, finish);
  buildFinder(camera, finish);
  buildZoom(camera, finish);
  installTilt(camera, lcd);
  return camera;
}
