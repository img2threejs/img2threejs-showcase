// Close views of the serpent's head and flank. `follow` is a direction in the head's own axes,
// a named direction, or a point on the flank with `body` and `dir`.

// The head from its own three-quarter direction.
export const head = {
  follow: [.66, .2, .72],
  focus: [3.4, .3, 0],
  dist: 40,
  light: {
    key: [-.35, .8, .5], rim: [.75, .5, -.75],
    keyI: 2.3, rimI: 1.8, envI: .6,
  },
  fov: 22, saya: null, spirit: 'close', time: 2.4, glint: 36,
};

// The head from the front.
export const headFront = {
  follow: [1, .12, .14],
  focus: [4, .4, 0],
  dist: 38,
  light: {
    key: [-.7, .75, .35], rim: [.8, .55, -.6],
    keyI: 2.3, rimI: 1.8, envI: .6,
  },
  fov: 22, saya: null, spirit: 'close', time: 2.4, glint: 36,
};

// The head in profile.
export const headSide = {
  follow: 'profile', dist: 52, fov: 22,
  saya: null, spirit: 'close', time: 2.4, glint: 36,
};

// The head from above.
export const headTop = {
  follow: 'top', dist: 52, fov: 22,
  saya: null, spirit: 'close', time: 2.4, glint: 36,
};

// The head at the strike, jaws open.
export const strike = {
  follow: [.62, -.04, .78],
  focus: [5.4, -1.0, 0],
  dist: 38,
  light: {
    key: [-.5, .8, .5], rim: [.8, .4, -.7],
    keyI: 2.3, rimI: 2, envI: .6,
  },
  fov: 22, saya: null, spirit: 'strike', time: 2.4, glint: 36,
};

// The flank, 27 cm behind the head, in body axes.
export const skinMacro = {
  body: 27,
  dir: [-.25, .55, .8],
  dist: 17, fov: 24,
  light: {
    key: [-.75, .6, .25], rim: [.8, .35, -.6],
    keyI: 1.6, rimI: 1.5, envI: .7,
  },
  saya: null, spirit: 'close', time: 2.4, glint: 36,
};
