// Dragon head module, public API.
//
// The head is sculpted as two signed distance fields (skull and lower jaw)
// meshed with surface nets, then dressed with swept horns, teeth, eyes, hinge
// bolts and a barrel. Head space: +X forward, bore axis on y = 0, mirrored
// about z = 0. The jaw group pivots around HINGE_X / HINGE_Y in that space.
//
// Layout:
//   weapon-head-field.js     distance-field kit (soft blends, ellipsoids,
//                            tapered capsules, polylines, spline sampling)
//   weapon-head-skull.js     skull and jaw fields, ridge paths, the
//                            surface-nets mesh builder and its aMask attribute
//   weapon-head-horn.js      swept horn tubes, mirrored pairs, gold bands
//   weapon-head-assembly.js  dragonHead: horns, teeth, eyes, hinge, barrel
//
// Exports kept for the other modules:
//   hornGeo(pts, r0, options) -> BufferGeometry
//   dragonHead(M)             -> { head, jaw }
export { hornGeo } from './weapon-head-horn.js';
export { dragonHead } from './weapon-head-assembly.js';
