// Ribbed top strap and the paired rear sight fins with their ember dots.
import * as THREE from 'three';
import { extrude, merge, poly, smoothShape } from './weapon-geo.js';

const mesh = (g, m) => new THREE.Mesh(g, m);

// 26 small ridges across the top strap.
const TOP_RIBS = { count: 26, spacing: .034, x0: -.56, y: .737, foot: .010, top: .004, height: .022, length: .15, bevel: .003, bevelSegments: 2 };
// Two rear sight fins at z +-0.07, each with an ember dot.
const SIGHT = { depth: .05, bevel: .012, z: [.07, -.07], dotRadius: .013, dot: [-.925, .905], widthSegments: 16, heightSegments: 12 };
const SIGHT_OUTLINE = [[-.92, .76, 1], [-.70, .77, 1], [-.76, .85], [-.86, .93], [-.95, .95, 1]];

export function addTopStrapRibs(g, M) {
  const rib = [];
  for (let i = 0; i < TOP_RIBS.count; i++) {
    const b = extrude(poly([[-TOP_RIBS.foot, 0], [TOP_RIBS.foot, 0], [TOP_RIBS.top, TOP_RIBS.height], [-TOP_RIBS.top, TOP_RIBS.height]]), TOP_RIBS.length, TOP_RIBS.bevel, TOP_RIBS.bevelSegments);
    b.translate(TOP_RIBS.x0 + i * TOP_RIBS.spacing, TOP_RIBS.y, 0);
    rib.push(b);
  }
  g.add(mesh(merge(rib), M.steel));
}

export function addRearSight(g, M) {
  for (const z of SIGHT.z) {
    const q = mesh(extrude(smoothShape(SIGHT_OUTLINE), SIGHT.depth, SIGHT.bevel), M.steel);
    q.position.z = z; g.add(q);
    const d = mesh(new THREE.SphereGeometry(SIGHT.dotRadius, SIGHT.widthSegments, SIGHT.heightSegments), M.ember);
    d.position.set(SIGHT.dot[0], SIGHT.dot[1], z); g.add(d);
  }
}
