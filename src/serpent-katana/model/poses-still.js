// A composed spirit path for the stills, in sword space [s, n, z]; the head is at the trail's end.
// The trail is built once and cached, and every call returns the pose at the given time.
import { makePath } from './spirit/path.js';
import { lerp, ss } from './lib/math.js';

export function makeStillPose(pts, options = {}) {
  let path;
  return time => {
    path ??= makePath(pts, options.wave ?? defaultWave(pts));
    const head = path.len - (options.back ?? 0);
    return {
      path, head, time,
      headFn: t => head + (t - time) * 9,
      gape: 0, sway: .25,
      ...options.extra,
    };
  };
}

// The default wave: strong along the body, calm near the head.
const defaultWave = pts => ({
  amp: k => lerp(1.2, .2, ss(pts.length - 5, pts.length - 3, k)),
});
