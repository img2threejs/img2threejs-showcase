import type { PartId } from './model/weapon.js';

export const PARTS: ReadonlyArray<{ id: PartId; label: string; note: string }> = [
  { id: 'head', label: 'Dragon head', note: 'Skull, horns, teeth, eyes and the steel barrel inside the mouth.' },
  { id: 'jaw', label: 'Lower jaw', note: 'Hinged behind the mouth. It opens wider as the fire grows.' },
  { id: 'neck', label: 'Scaled neck', note: 'Barrel shroud with a molten core. The scales lift with the heat.' },
  { id: 'frame', label: 'Frame', note: 'Engraved plates, gold straps, recoil shield and rear sight.' },
  { id: 'cylinder', label: 'Cylinder', note: 'Fluted drum with six chambers and gold filigree.' },
  { id: 'cartridges', label: 'Ember cartridges', note: 'Six glowing cartridges that slide back once the cylinder is out.' },
  { id: 'crane', label: 'Crane', note: 'Pivoting arm that carries the cylinder out of the frame.' },
  { id: 'hammer', label: 'Hammer', note: 'Engraved spur. It tips back just before the cylinder swings.' },
  { id: 'trigger', label: 'Trigger', note: 'Gold blade that slides back with the hammer.' },
  { id: 'tail', label: 'Tail guard', note: 'The dragon’s tail, curled into a trigger guard with a gold tip.' },
  { id: 'grip', label: 'Grip', note: 'Quilted red leather with gold studs and an ember in the butt.' },
];
