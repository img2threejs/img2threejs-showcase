import type { StageDef } from '../types';
import { COCOON_STAGES } from './cocoon';
import { PLANT_STAGES } from './plant';
import { TEXTILE_STAGES } from './textile';
import { WORM_STAGES } from './worm';
import { DEGUM_STAGE, YARN_STAGES } from './yarn';

/**
 * The tour runs backwards through time: from the finished scarf to the moth egg it all started from.
 * Printed silk is woven from raw ("in the gum") yarn, degummed as cloth and then dyed and printed,
 * so degumming sits between dyeing and weaving.
 */
const [scarf, hem, print, dye, twill, loom] = TEXTILE_STAGES;
export const STAGES: StageDef[] = [
  scarf,
  hem,
  print,
  dye,
  DEGUM_STAGE,
  twill,
  loom,
  ...YARN_STAGES,
  ...COCOON_STAGES,
  ...WORM_STAGES,
  ...PLANT_STAGES,
];
