// Phoenix point field inspired by the mathematical sketch by @yuruyurau.
export const TAU = Math.PI * 2;
export const DEFAULTS = Object.freeze({
  // loop: for (i = points; i--;) a(i / iScale)
  points: 20000,
  iScale: 885,
  // k = (envBase + envAmp * sin(envFreq * y + envPhase)) * cos(i / fastDiv)
  envBase: 6,
  envAmp: 3,
  envFreq: 1,
  envPhase: 4,
  fastDiv: 7,
  // e = y * eScale + eOffset ; d = |(k, e)| - dOffset
  eScale: 1 / 5,
  eOffset: -13,
  dOffset: 6.6,
  // q = frillAmp * sin(frillFreq * k) + k * y * limbGain * (waveBase + waveAmp * sin(waveE * e + waveD * d + waveT * t + wavePhase))
  frillAmp: 3,
  frillFreq: 2,
  limbGain: 1 / 25,
  waveBase: 9,
  waveAmp: 2,
  waveE: 6,
  waveD: -5,
  waveT: 2,
  wavePhase: 0, // constant added to the wave argument (0 in the sketch); lets a part hold the ripple's phase
  // c = phaseD * d - phaseT * t + phase ; X = q + swayAmp * cos(c) + center ; Y = tiltAmp * q * sin(c) + dScale * d
  // phaseT and waveT are the time frequencies: integers keep the motion 2*PI periodic (buildCreature checks it).
  phaseD: 1, // multiplier on d in the phase c (1 in the sketch): how far the travelling wave lags along a limb
  phaseT: 1,
  phase: 0,
  swayAmp: 30,
  tiltAmp: 1,
  dScale: 39,
  center: 200,
  // 3D lift (not in the sketch). Both only move points along the azimuth tangent / Z, so they vanish in the
  // orthographic view along Z for parts in the meridian plane phi = 0 or PI. Defaults keep them off.
  frillTangent: 0, // tangential ruffle: frillTangent * sin(frillFreq * k) along (-sin phi, 0, cos phi)
  swayZ: 0, // second sway axis: swayZ * sin(c) along Z
  // Tilt axis for wings (stage 2, not in the sketch). The sketch tilts the cos(phi) component of a limb toward the body
  // axis (tiltAmp q cos(phi) sin c on `up`). flapAmp tilts the sin(phi) component toward the sway axis instead:
  //   x += flapAmp * q * |sin phi| * sin(c + flapPhase)
  // so limbs at phi = +-90 deg (wings) flap. |sin phi| makes phi and -phi mirror images (the sketch's signed k would
  // rock the two halves in opposite directions). Zero at phi = 0 and PI, so the meridian plane is untouched.
  flapAmp: 0,
  flapPhase: 0,
  // Root transform of the kernel frame (stage 2): null, or [r00, r01, r02, r10, r11, r12, r20, r21, r22, tx, ty, tz],
  // a rotation (row-major) and a translation in metres applied last: world = R * (x, up, z) * metersPerPx + T.
  // A bird's body axis (the kernel's `up`) is horizontal.
  frame: null,

  metersPerPx: 0.002,
});

export function makeConfig(overrides = {}) {
  for (const key of Object.keys(overrides)) {
    if (!(key in DEFAULTS)) throw new Error(`unknown kernel config field: ${key}`);
  }
  return Object.freeze({ ...DEFAULTS, ...overrides });
}
/** Slow curve parameter of loop index i. */
export const yOfIndex = (i, cfg = DEFAULTS) => i / cfg.iScale;
export const Y_TOP = 19999 / 885;
export const Y_TAIL = 8.0;
const PX = 0.0025; // metres per sketch pixel
/** Proper 3D rotation: swap kernel x/up, negate z, then translate to centre the body. */
const UP_MID = -49.6 + 7.8 * 15.3; // kernel up of the trunk line (k = 0) at y = 15.3, px
export const FRAME = Object.freeze([0, 1, 0, 1, 0, 0, 0, 0, -1, -UP_MID * PX, 0, 0]);

/** The π fundamental period yields two identical beats in the clip's 2π phase loop. */
// frillAmp 3 -> 1.5: along an arch q grows at dq/dk = 2 frillAmp cos 2k + y limbGain 9 (ripple aside); at the tail
// (y ~ 9) that is negative for k in (1.07, 2.07) with the sketch's 3, so the plumes would fold back at their roots.
export const BODY = makeConfig({
  swayAmp: 12, tiltAmp: 0.3, waveAmp: 0.3, frillAmp: 1.5, phaseT: 2, waveT: 2, phaseD: 0.3, metersPerPx: PX, frame: FRAME,
});
/** Wing terms: the same config with a longer reach (limbGain) and the flap term on. */
// The ripple amplitude is lowered with the gain: with waveAmp = 1 and five times the reach, q stops growing along k
// (the ripple's slope k y limbGain waveAmp 5 dd/dk exceeds the reach's own y limbGain 9) and the sheet folds over.
export const WING = makeConfig({ ...BODY, limbGain: BODY.limbGain * 4, flapAmp: 0.7, waveAmp: 0.15 });
/** Plume terms: a longer reach, the sketch's frill, a smaller ripple (the plume flutters without folding). */
export const PLUME = makeConfig({ ...BODY, limbGain: BODY.limbGain * 1.6, waveAmp: 0.6 });
export const BODY_ROWS = 147; // rows over [Y_TAIL, Y_TOP]; wing and plume roots sit exactly on rows
export const BODY_COLS = 64; // columns around phi; the wing and plume azimuths are columns
const DY = (Y_TOP - Y_TAIL) / (BODY_ROWS - 1);
export const rowY = (i) => Y_TAIL + i * DY;
const colPhi = (j) => ((((j % BODY_COLS) + BODY_COLS) % BODY_COLS) / BODY_COLS) * TAU;
const smooth = (x) => { const c = Math.min(1, Math.max(0, x)); return c * c * (3 - 2 * c); };

/** Body profile in k (the limb coordinate of the surface): tail base, chest, neck. */
export function K_BODY(y) {
  const s = (y - Y_TAIL) / (Y_TOP - Y_TAIL);
  const chest = Math.exp(-(((s - 0.62) / 0.3) ** 2));
  return 0.75 + 3.4 * chest + 0.5 * smooth((s - 0.9) / 0.1);
}
// wing band on the body (row indices) and its chains (leading, middle, trailing)
const WING_ROW_LEAD = 132; // y = 21.2
const WING_ROW_TRAIL = 66; // y = 14.6
export const WING_Y_LEAD = rowY(WING_ROW_LEAD);
export const WING_Y_TRAIL = rowY(WING_ROW_TRAIL);
export const A_WING = 9;
export const RHO_WING_LEAD = 0.95;
export const RHO_WING_TRAIL = 0.95;
const WING_FEATHERS = 9; // scalloped trailing edge
const WING_FEATHER_DY = 3.2; // how far (in y) the longest primary reaches past the trailing edge
/** Plumes: azimuth (body column offset from PI), root row, end k. Mirror pairs share the numbers. */
export const PLUMES = [
  { m: 0, row: 10, kEnd: 19 },
  { m: 3, row: 13, kEnd: 17.5 }, { m: -3, row: 13, kEnd: 17.5 },
  { m: 6, row: 17, kEnd: 16 }, { m: -6, row: 17, kEnd: 16 },
  { m: 10, row: 21, kEnd: 14 }, { m: -10, row: 21, kEnd: 14 },
  { m: 13, row: 25, kEnd: 12 }, { m: -13, row: 25, kEnd: 12 },
];
const PLUME_ROOT_ROWS = 3; // a plume's root edge spans 2*3+1 body rows
const PLUME_TIP_WIDTH = 1.6; // half-width in y at the tip
/** How far the flight feathers reach past the trailing edge along the span (0 at the root, rounded at the tip). */
const featherReach = (v) => smooth((v - 0.12) / 0.6) * (1 - 0.55 * smooth((v - 0.85) / 0.15));
/** 0 at a notch between two flight feathers, 1 at a feather's tip. */
const featherTooth = (v) => { const x = v * WING_FEATHERS; return 1 - Math.abs(2 * (x - Math.floor(x)) - 1); };
function wingTrailY(v, teeth = true) {
  return WING_Y_TRAIL - WING_FEATHER_DY * featherReach(v) * (0.45 + 0.55 * (teeth ? Math.pow(featherTooth(v), 0.7) : 0.6));
}
/** Plume parameter point: u along the arch (0 root on the body, 1 tip), v across the ribbon. */
export function plumeParam(pl, u, v) {
  const y0 = rowY(pl.row);
  const kb0 = K_BODY(y0);
  const w = PLUME_ROOT_ROWS * DY + (PLUME_TIP_WIDTH - PLUME_ROOT_ROWS * DY) * smooth((u - 0.25) / 0.75);
  const y = y0 + (v - 0.5) * 2 * w;
  const kb = K_BODY(y);
  const k = kb + u * (pl.kEnd - kb0);
  return { y, k, phi: Math.PI + colPhi(pl.m) };
}
/**
 * Parameter samples for the "formula look", per kernel config: the wings are the sketch's own loop
 * i -> (i/885, A cos(i/7)) inside the wing band, its k > 0 half on the left wing and its k < 0 half mirrored onto the
 * right; the body is rings of the trunk; the plumes are their arches. `heat` in [0, 1] runs along the body for the
 * colour gradient. Pure terms: the root blends of the model are not applied.
 */
export function phoenixFormulaSamples() {
  const groups = { body: { cfg: BODY, alpha: 0.3 }, wing: { cfg: WING, alpha: 0.5 }, plume: { cfg: PLUME, alpha: 0.55 } };
  for (const g of Object.values(groups)) Object.assign(g, { y: [], k: [], phi: [], heat: [] });
  const push = (g, y, k, phi, heat) => { g.y.push(y); g.k.push(k); g.phi.push(phi); g.heat.push(heat); };
  for (let i = 0; i <= 2600; i++) {
    const y = Y_TAIL + (i / 2600) * (Y_TOP - Y_TAIL);
    const kb = K_BODY(y);
    for (let j = 0; j < 8; j++) push(groups.body, y, kb * ((j % 4) + 1) / 4, (j / 8) * TAU + i * 0.37, 0.4 + 0.4 * (i / 2600));
  }
  // wings: the sketch's own loop over the wing band; its fast term cos(i/7) sweeps the wing's k range, the sign of
  // cos(i/7) (the sketch's k < 0 half) picks the right wing
  // (four points per loop index: the same curve i -> (i/885, cos(i/7)) sampled at i, i - 1/4, ...)
  for (let i = Math.floor(WING_Y_LEAD * 885); i >= Math.ceil((WING_Y_TRAIL - WING_FEATHER_DY) * 885); i -= 0.25) {
    const y = yOfIndex(i, BODY);
    const s = Math.cos(i / BODY.fastDiv);
    const v = Math.pow(Math.abs(s), 1 / 0.9);
    if (y < wingTrailY(v)) continue;
    const u = Math.min(1, (WING_Y_LEAD - y) / (WING_Y_LEAD - wingTrailY(v)));
    const kTip = A_WING * (RHO_WING_LEAD + (RHO_WING_TRAIL - RHO_WING_LEAD) * u);
    const k = K_BODY(y) + Math.abs(s) * (kTip - K_BODY(y));
    push(groups.wing, y, k, s > 0 ? Math.PI / 2 : -Math.PI / 2, 0.5 + 0.5 * Math.abs(s));
  }
  for (const pl of PLUMES) {
    for (let s = 0; s <= 900; s++) {
      for (const v of [0.1, 0.5, 0.9]) {
        const p = plumeParam(pl, s / 900, v);
        push(groups.plume, p.y, p.k, p.phi, 0.5 * (1 - s / 900) + (v === 0.5 ? 0.1 : 0));
      }
    }
  }
  return Object.fromEntries(Object.entries(groups).map(([name, g]) => [name, {
    cfg: g.cfg, alpha: g.alpha, y: new Float32Array(g.y), k: new Float32Array(g.k), phi: new Float32Array(g.phi),
    frill: new Float32Array(g.y.length), heat: new Float32Array(g.heat),
  }]));
}
