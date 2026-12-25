// The cylinder and grip of the dragon revolver, rebuilt as small readable parts.
// The frame and hammer live in weapon-body-frame.js; the shared constants in
// weapon-body.js. The drum is the cylinder: body, chambers, cartridges and star.
export { buildCylinder as cylinder } from './weapon-body-cylinder-drum.js';
export { buildGrip as grip } from './weapon-body-cylinder-grip.js';
