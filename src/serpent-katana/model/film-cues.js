// The moments the sound designer needs, then a per-frame curve of the head.
import { V } from './lib/math.js';
import { DURATION, T } from './film-script.js';

export function makeCues(ctx) {
  const {
    at, headWorld, screen, camPos, camera, speed,
    rig, end, headAt, present, ringAt,
  } = ctx;
  return (fps = 30) => {
    const eye = () => at(9.6, 0, .3);
    const grip = () => at(-14, 0, .8);
    const tip = () => at(68, 0, 0);
    const mid = () => at(30, 0, 0);
    const event = (name, start, peak, peakEnd, strength, where, detail) => {
      const p = where === 'head' ? headWorld(peak) : where();
      const s = screen(peak, p);
      return {
        name, start, peak, end: peakEnd, strength,
        screen: s.x,
        side: s.x < -.15 ? 'left' : s.x > .15 ? 'right' : 'centre',
        detail,
      };
    };
    const events = [
      event('point_of_light', 0, .7, 1.4, .12, eye,
        'darkness, one steady point of light in the steel'),
      event('lights_rise', .8, 1.7, 2.6, .25, grip,
        'light finds the handle'),
      event('macro_push', 1.1, 2.6, 4.6, .25, grip,
        'camera skims the wrap and guard towards the blade'),
      event('eye_open', T.open, 5.2, 5.55, .6, eye,
        'the lid opens'),
      event('pupil_narrow', 5.5, 5.7, 5.92, .55, eye,
        'the pupil closes to a slit'),
      event('eye_turn', 5.7, 6.0, 6.25, .5, eye,
        'the eye turns to the viewer'),
      event('reveal', 6.45, 7.0, 7.55, .45, mid,
        'camera pulls back to the whole sword and scabbard'),
      event('draw', T.draw, 8.15, 8.5, .7, tip,
        'blade slides out of the scabbard, glint races to the tip'),
      event('blade_ring', 8.42, 8.55, 9.4, .75, tip,
        'the tip clears the mouth and the steel rings'),
      event('frost', T.leave, 8.82, 9.5, .45, eye,
        'serpent-scale frost spreads over the steel'),
      event('soul_leaves', T.leave, 8.85, 9.0, .5, eye,
        'the soul drains, the eye goes out'),
      event('burst', T.burst, 9.05, 9.45, .9, 'head',
        'the serpent god bursts out of the steel, jaws open'),
      event('roar', 8.95, 9.12, 9.55, .8, 'head',
        'open-mouth cry as it whips away'),
      event('whip', 9.36, 9.55, 9.74, .7, 'head',
        'it whips round behind the blade'),
      event('rake', T.rake, 9.95, 10.9, .85,
        () => at(54, -1.6, 0), 'dorsal blades rake the edge, sparks'),
      event('round_tip', 10.3, 10.6, 10.82, .6, 'head',
        'round the point and up'),
      event('snap_stop', 10.82, 10.98, 11.15, .65, 'head',
        'it stops dead'),
      event('stare', 11.0, 11.4, 11.9, .2, 'head',
        'coiled and still, facing the viewer; hold the quiet'),
      event('tongue_1', 11.12, 11.25, 11.46, .25, 'head',
        'tongue flick'),
      event('tongue_2', 11.55, 11.68, 11.85, .25, 'head',
        'tongue flick'),
      event('arcs', 11.05, 11.7, 12.05, .45, 'head',
        'thin arcs from fangs to blade'),
      event('anticipation', 11.55, 11.9, 11.95, .6, 'head',
        'neck loads back, coils tighten'),
      event('strike', T.lunge, T.hit, 12.19, 1, 'head',
        'jaws open, fangs out, straight past the lens'),
      event('shock_ring', T.hit - .06, T.hit, 12.7, .95,
        () => rig.localToWorld(V(...ringAt)), 'shock ring and dust'),
      event('recoil', 12.19, 12.34, 12.55, .5, 'head',
        'recoil and jaws snap shut'),
      event('silhouette', T.god, 13.9, 15.4, .9,
        () => at(34, 30, -70), 'the serpent god rises behind the sword'),
      event('circle', 12.95, 13.7, 14.55, .45, 'head',
        'it circles home'),
      event('dive', T.dive, 15.72, 16.62, .8, eye,
        'it pours back into the steel'),
      event('soul_returns', T.home - .1, 16.25, 16.6, .4, eye,
        'soul and eye return'),
      event('last_glint', 16.0, 16.8, 17.35, .35, mid,
        'glint runs the whole edge'),
      event('eye_close', T.close, 17.6, 17.92, .35, eye,
        'the eye closes, last light out'),
    ].sort(
      (a, b) => a.start - b.start,
    );
    const frames = [];
    for (let f = 0; f < DURATION * fps; f += 1) {
      const t = f / fps;
      const on = present(t) && headAt(t) <= end + .5;
      const c = camera(t);
      const p = on ? headWorld(t) : null;
      const s = on ? screen(t, p) : null;
      frames.push({
        frame: f, t: +t.toFixed(4),
        headSpeed: on ? +speed(t).toFixed(1) : 0,
        headCameraDistance: on ? +p.distanceTo(camPos(c)).toFixed(1) : null,
        screen: s ? s.x : null,
      });
    }
    return {
      duration: DURATION, fps,
      units: {
        headSpeed: 'cm/s',
        headCameraDistance: 'cm',
        screen: '-1 left edge .. 1 right edge',
        strength: '0..1',
      },
      events, frames,
    };
  };
}
