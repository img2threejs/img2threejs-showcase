// The wrap's plan: where the ribbon crosses sit, and the pitch between them.
// The wrap runs from s0 to s1 along the handle, in n equal bays.
export const WRAP = {
  s0: -24.55, s1: -2.5,
  n: 12, width: 1.0, thick: .13,
};

export const PITCH =
  (WRAP.s1 - WRAP.s0) / WRAP.n;

// The s of the k-th crossing, counted from the guard end.
export const crossingS = k =>
  WRAP.s1 - PITCH * (k + .5);

// Where the two menuki lie, just behind a crossing on each face.
export const MENUKI = [
  [crossingS(2) - PITCH / 2 - .9, 1],
  [crossingS(7) - PITCH / 2 - .9, -1],
];
