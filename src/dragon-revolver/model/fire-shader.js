// ---------------------------------------------------------------------------
// Public shader surface of the fire module. The GLSL itself lives with the
// part it draws:
//   fire-noise.js   the tileable gradient noise volume and its lookup
//   fire-volume.js  the raymarched volume (bounds, vertex and fragment)
//   fire-sparks.js  the instanced spark ribbons
// This file keeps the export names the other modules import.
// ---------------------------------------------------------------------------
export { noiseVolume, NOISE_GLSL, NOISE_SIZE, NOISE_CELLS } from './fire-noise.js';
export { BOX, fireVert, fireFrag } from './fire-volume.js';
export { sparkVert, sparkFrag, createSparkGeometry, SPARK_COUNT } from './fire-sparks.js';
