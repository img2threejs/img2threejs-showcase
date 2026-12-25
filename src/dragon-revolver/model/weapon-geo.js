// Geometry toolbox shared by every part of the dragon revolver.
// The pieces live in small files: math, surfaces, extruded shapes, and the SDF mesher.
export { V, clamp, ss, lerp, rng, table, merge } from './weapon-geo-math.js';
export { surf, sweep } from './weapon-geo-surf.js';
export { extrude, latheX, poly, smoothShape, screwGeo } from './weapon-geo-shape.js';
export { sdfMesh } from './weapon-geo-sdf.js';
