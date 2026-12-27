// The composed spirit poses for the stills, in sword space [s, n, z]; the head is at the trail's end.
import { makeStillPose } from './poses-still.js';
import { REST_POINTS, REST_OPTIONS } from './poses-rest.js';
import { AWAKE_POINTS, AWAKE_OPTIONS } from './poses-awake.js';
import { STRIKE_POINTS, STRIKE_OPTIONS } from './poses-strike.js';
import { CLOSE_POINTS, CLOSE_OPTIONS } from './poses-close.js';

export const POSES = {
  rest: makeStillPose(REST_POINTS, REST_OPTIONS),
  awake: makeStillPose(AWAKE_POINTS, AWAKE_OPTIONS),
  strike: makeStillPose(STRIKE_POINTS, STRIKE_OPTIONS),
  close: makeStillPose(CLOSE_POINTS, CLOSE_OPTIONS),
};
