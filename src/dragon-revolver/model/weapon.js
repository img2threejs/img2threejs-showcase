// Dragon revolver: entry point.
// The neck (barrel shroud) lives in weapon-neck.js; the crane, the assembly and
// the mechanical timeline are separate modules. Everything is procedural.
export { neck } from './weapon-neck.js';
export { createWeapon } from './weapon-assembly.js';
