// Materials: MeshPhysicalMaterial patched with object-space detail (in cm), and one shared
// "spirit light" term, so the living light reflects and travels over every part of the sword.
// The pieces live beside this file; this is the one door they are imported through.
export { SPINE_N, NOISE, FLASH_N, FLASH_GLSL } from './mats-glsl.js';
export { U, G, setLamps, patch } from './mats-shared.js';
export { metal, gold, silver, iron } from './mats-metal.js';
export { horn, bamboo } from './mats-organic.js';
export { silk, silkWrap } from './mats-silk.js';
