// Views of the steel, the fittings and the eye in the blade.

// The edge, seen from the spine side.
export const edge = {
  at: [61.5, -.2, 0], az: -17, el: 8, dist: 32, fov: 22,
  saya: null, spirit: 'none', time: 2, glint: 63.5,
};

// The guard and the habaki.
export const guard = {
  at: [2.2, -.1, 0], az: 40, el: 17, dist: 45, fov: 22,
  saya: null, spirit: 'none', time: 2, glint: 7,
};

// The handle and its wrap.
export const handle = {
  at: [-13.5, 0, 0], az: 7, el: 10, dist: 62, fov: 22,
  saya: null, spirit: 'none', time: 2, glint: 7,
};

// The eye in the steel, from far enough off to see the whole blade.
export const eyeFar = {
  at: [22, 0, 0], az: 9, el: 8, dist: 112, fov: 22,
  saya: [27, 0, 0], spirit: 'none', time: 2, glint: 34, studio: .3,
  soul: {
    presence: 1, eye: 1.1, lid: .62,
    pupil: .5, gaze: 1, beacon: 1.4,
  },
};

// The eye in the steel, close.
export const eyeNear = {
  at: [9.5, .36, .2], az: 4, el: -5, dist: 4.6, fov: 24,
  saya: null, spirit: 'none', time: 2, glint: 12,
  soul: {
    presence: 1, eye: 1.15, lid: 1,
    pupil: .85, gaze: 1,
  },
};

// The blade's surface and temper line.
export const bladeMacro = {
  at: [10.5, .0, .2], az: -20, el: 14, dist: 13, fov: 24,
  saya: null, spirit: 'none', time: 3.4, glint: 13,
  soul: {
    presence: 1, eye: 1, lid: .8,
    pupil: .6, gaze: .6,
  },
};

// The handle's wrap and nodules.
export const handleMacro = {
  at: [-9.5, .2, .9], az: 24, el: 20, dist: 17, fov: 24,
  saya: null, spirit: 'none', time: 2, glint: 7,
};
