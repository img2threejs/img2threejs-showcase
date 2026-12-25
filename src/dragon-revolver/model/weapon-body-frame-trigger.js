// Trigger, dragon-tail trigger guard and the gold spade at the tail tip.
import * as THREE from 'three';
import { V, extrude, lerp, smoothShape, sweep } from './weapon-geo.js';
import { hornGeo } from './weapon-head.js';

const mesh = (g, m) => new THREE.Mesh(g, m);
const PI = Math.PI;

// Trigger: gold blade that slides in x.
const TRIGGER_OUTLINE = [[-.62, -.38, 1], [-.44, -.38, 1], [-.47, -.52], [-.44, -.64], [-.36, -.74], [-.41, -.77], [-.52, -.68], [-.58, -.54]];
const TRIGGER_DEPTH = .085, TRIGGER_BEVEL = .02, TRIGGER_BEVEL_SEGMENTS = 4;

// Tail: a swept tube tapering towards the tip, with 38 stacked-cone rings.
const TAIL_POINTS = [[-1.02, -.40], [-.98, -.66], [-.80, -.88], [-.48, -.97], [-.14, -.90], [.08, -.70], [.20, -.52], [.38, -.49], [.53, -.58], [.60, -.72]].map(p => V(...p));
const TAIL = { segments: 420, sides: 32, rootRadius: .075, tipRadius: .026, width: 1.15, uv: [.4, 1], rings: 38, lift: .22, fall: .1, wave: .75, waveDepth: .25, waves: 5 };
// 17 horn spikes on the inner side, leaning towards the tail tip.
const HORN = {
  count: 17, start: .08, step: .05,
  length: .11, lengthFade: .55, radius: .03, radiusFade: .5,
  lift: .8, rise: .55, riseBend: .25, tipRise: .85, tipBend: .85,
  rings: 3, segments: 30, flat: .6,
};
// Gold spade tip at the end of the tail.
const SPADE_OUTLINE = [[0, .02], [.055, -.05], [.10, -.04, 1], [.055, -.14], [0, -.27, 1], [-.055, -.14], [-.10, -.04, 1], [-.055, -.05]];
const SPADE = { depth: .045, bevel: .018, bevelSegments: 4, position: [.595, -.70, 0], rotation: .3 };

export function addTrigger(g, M) {
  const tr = mesh(extrude(smoothShape(TRIGGER_OUTLINE), TRIGGER_DEPTH, TRIGGER_BEVEL, TRIGGER_BEVEL_SEGMENTS), M.gold);
  g.add(tr);
  return tr;
}

export function addTailGuard(g, M) {
  const radius = t => lerp(TAIL.rootRadius, TAIL.tipRadius, t);
  const tail = sweep(TAIL_POINTS, {
    n: TAIL.segments, m: TAIL.sides, a: radius, b: t => radius(t) * TAIL.width, uvs: TAIL.uv,
    mod: (t, u) => { const k = (t * TAIL.rings) % 1; return radius(t) * (TAIL.lift * Math.pow(1 - k, .7) - TAIL.fall) * (TAIL.wave + TAIL.waveDepth * Math.cos(u * PI * 2 * TAIL.waves)); },
  });
  g.add(mesh(tail, M.steel));
  // horn spikes, sampled from the sweep frames so they sit on the tail surface
  const F = tail.userData.frames, curve = new THREE.CatmullRomCurve3(TAIL_POINTS, false, 'centripetal');
  for (let i = 0; i < HORN.count; i++) {
    const t = HORN.start + i * HORN.step, [p, N, , a] = F[Math.round(t * TAIL.segments)], T = curve.getTangentAt(t);
    const q = p.clone().addScaledVector(N, a * HORN.lift), l = HORN.length * (1 - t * HORN.lengthFade);
    const h = hornGeo([
      q.toArray(),
      q.clone().addScaledVector(N, l * HORN.rise).addScaledVector(T, l * HORN.riseBend).toArray(),
      q.clone().addScaledVector(N, l * HORN.tipRise).addScaledVector(T, l * HORN.tipBend).toArray(),
    ], HORN.radius * (1 - t * HORN.radiusFade), { rings: HORN.rings, n: HORN.segments, flat: HORN.flat });
    g.add(mesh(h, M.horn));
  }
}

export function addTailSpade(g, M) {
  const spade = mesh(extrude(smoothShape(SPADE_OUTLINE), SPADE.depth, SPADE.bevel, SPADE.bevelSegments), M.gold);
  spade.position.set(...SPADE.position); spade.rotation.z = SPADE.rotation; g.add(spade);
}
