import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { Motion, times } from '../../src/eos-m6-lens-studio/motion';
import { homeLook } from '../../src/eos-m6-lens-studio/composition';
import { keys, lenses } from '../../src/eos-m6-lens-studio/parts';
import { storyLength, storyStops, exposureTime, titleAt } from '../../src/eos-m6-lens-studio/story';
import { assemblyLength, approach, Transport, type Step } from '../../src/eos-m6-lens-studio/assembly-plan';

function clock(reduced = false) {
  const m = new Motion(homeLook(1440, 900), reduced);
  m.now(0);
  let t = 0;
  const go = (ms: number) => m.now((t += ms));
  return { m, go };
}
test('unlock precedes swing and ejection, insertion precedes closing, even during a reversal', () => {
  const { m, go } = clock();
  m.eject('cell', true);
  go(151);
  assert.ok(m.p.door > 0 && m.p.door < 0.22);
  go(684);
  assert.equal(m.p.cell, 0);
  go(200);
  assert.equal(m.p.door, 1);
  assert.ok(m.p.cell > 0);
  m.eject('card', true);
  go(62);
  m.hatch(false);
  go(104);
  assert.equal(m.p.door, 1);
  m.eject('cell', true);
  go(41);
  m.eject('card', true);
  go(750);
  assert.deepEqual([m.p.door, m.p.cell, m.p.card], [1, 1, 1]);
  m.hatch(false);
  go(551);
  assert.deepEqual([m.p.door, m.p.cell, m.p.card], [1, 0, 0]);
  go(820);
  assert.deepEqual([m.p.door, m.p.cell, m.p.card], [0, 0, 0]);
  m.eject('card', true);
  go(200);
  m.hatch(false);
  go(2500);
  assert.equal(m.p.card, 0);
  assert.ok(!m.moving);
});
test('switches, keys, curtain and EF catch do not leave a held-down control', () => {
  const { m, go } = clock();
  for (const key of keys) {
    m.push(key);
    go(120);
    assert.equal(m.p.keypad, keys.indexOf(key));
    assert.equal(m.p.stroke, 1);
    go(200);
    assert.equal(m.p.stroke, 0);
  }
  m.press();
  go(148);
  assert.equal(m.p.press, 1);
  assert.equal(m.p.curtain, 1);
  go(220);
  assert.equal(m.p.press, 0);
  assert.equal(m.p.curtain, 0);
  m.lever('audio', true);
  m.lever('remote', true);
  m.lever('flash', true);
  go(217);
  m.lever('audio', false);
  go(620);
  assert.deepEqual([m.p.audio, m.p.remote, m.p.flash], [0, 1, 1]);
  m.setMount(true);
  go(times.slide);
  m.detachEF();
  go(1400);
  assert.equal(m.p.mount, 1);
  assert.equal(m.p.ef, 1);
  m.detachEF();
  go(1400);
  assert.equal(m.p.ef, 0);
  m.reset();
  go(2500);
  assert.equal(m.p.flash, 0);
  assert.equal(m.p.remote, 0);
});
test('all film chapters seek identically in either direction, including the frame after capture', () => {
  for (const lens of lenses) {
    const { m, go } = clock();
    m.select(lens);
    go(4000);
    m.beginTour(true);
    m.pause();
    const points = [
      ...storyStops,
      3.5,
      21.8,
      49.34,
      51.41,
      52.59,
      56.37,
      59.75,
      63.37,
      72.6,
      exposureTime + 0.05,
      79.12,
      82.2,
    ];
    const snapshots = points.map((t) => {
      m.seek(t);
      assert.ok(m.paused);
      assert.ok(titleAt(t));
      assert.ok(Object.values(m.p).every(Number.isFinite));
      return JSON.stringify([m.p, m.framing]);
    });
    go(44000);
    assert.equal(m.elapsed, 82.2);
    for (let i = points.length - 1; i >= 0; i--) {
      m.seek(points[i]);
      assert.equal(JSON.stringify([m.p, m.framing]), snapshots[i]);
    }
    m.seek(51.41);
    assert.equal(m.p.cell, 1);
    assert.equal(m.p.door, 1);
    m.seek(52.59);
    assert.equal(m.p.card, 1);
    m.seek(56.37);
    assert.equal(m.p.audio, 1);
    m.seek(59.75);
    assert.equal(m.p.remote, 1);
    m.seek(63.37);
    assert.equal(m.p.flash, 1);
    m.seek(exposureTime + 0.05);
    assert.equal(m.p.playback, 1);
    m.seek(3);
    assert.equal(m.p.playback, 0);
    m.seek(storyLength - 0.06);
    m.pause();
    go(90);
    assert.ok(!m.touring && !m.moving);
    assert.equal(m.lens, lens);
    assert.deepEqual(
      [m.p.mount, m.p.ef, m.p.playback, m.p.press, m.p.tilt, m.p.door, m.p.flash],
      [1, 0, 1, 0, 0, 0, 0],
    );
  }
});
test('the shutter fires once even when a suspended tab skips the last part of the film', () => {
  for (const reduced of [false, true]) {
    const { m, go } = clock(reduced);
    const photos: number[] = [];
    const capture = () => photos.push(m.p.playback);
    m.beginTour(true, capture);
    go((exposureTime - 0.4) * 1000);
    assert.equal(photos.length, 0);
    go(12_000);
    assert.equal(m.touring, false);
    assert.deepEqual(photos, [1]);
    go(88_000);
    assert.equal(photos.length, 1);
    m.beginTour(true, capture);
    m.pause();
    m.seek(exposureTime + 0.01);
    m.seek(exposureTime + 0.25);
    assert.deepEqual(photos, [1, 1]);
    m.seek(2.5);
    m.seek(exposureTime + 0.01);
    assert.deepEqual(photos, [1, 1, 1]);
    m.interrupt();
    m.beginTour(true, capture);
    m.seek(36);
    m.interrupt();
    go(100_000);
    m.beginTour(false, capture);
    go(100_000);
    assert.deepEqual(photos, [1, 1, 1]);
  }
});

test('capture waits for the body mount and the macro adapter to seat', () => {
  const { m, go } = clock();
  assert.equal(m.lensReady, false);
  m.setMount(true);
  go(times.slide / 2);
  assert.ok(m.mounted && !m.lensReady);
  m.press(false);
  go(148);
  assert.deepEqual([m.p.press, m.p.curtain], [1, 0]);
  go(times.slide);
  assert.ok(m.lensReady);

  m.detachEF();
  assert.equal(m.lensReady, false);
  go(1500);
  m.detachEF();
  go(400);
  assert.ok(!m.options.ef && !m.lensReady);
  go(1200);
  assert.ok(m.lensReady);

  m.mask('sensor');
  assert.equal(m.lensReady, false);
  go(1800);
  m.mask(null);
  assert.equal(m.lensReady, false);
  go(1800);
  assert.ok(m.lensReady);

  m.detachEF();
  go(1400);
  assert.ok(!m.lensReady);
  m.select('prime');
  assert.ok(m.exchanging && !m.lensReady);
  go(3000);
  go(1600);
  assert.equal(m.lens, 'prime');
  assert.ok(m.options.ef && m.lensReady, 'A native lens does not use the EF adapter');
  m.setMount(false);
  assert.equal(m.lensReady, false);
});

test('quick tour restores the selected hardware when it ends or hands back control', () => {
  for (const reduced of [false, true]) {
    for (const ms of [3200, 4100, 8170, 9360, 16300, 21800, 21870, times.tour, times.tour + 6000]) {
      const { m, go } = clock(reduced);
      m.setMount(true);
      m.finder(false);
      m.hood(true);
      m.eject('cell', true);
      m.eject('card', true);
      m.tilt(32);
      m.mode(1);
      m.exposure(-1);
      m.focus(0.78);
      m.focal(31);
      for (const lever of ['flash', 'audio', 'remote', 'limiter', 'lock'] as const) m.lever(lever, true);
      m.lever('power', false);
      m.lever('af', false);
      m.detachEF();
      go(2400);
      const expected = { ...m.p };
      m.beginTour();
      go(ms);
      const { yaw, pitch, roll, mount } = m.p;
      const lens = m.lens;
      const finished = ms >= times.tour;
      assert.equal(m.touring, !finished);
      assert.equal(m.p.door, ms < 21800 ? 0 : 1, 'Restore covers at the handoff');
      if (!finished) m.interrupt();
      assert.ok(!m.hidden);
      go(2500);
      assert.ok(!m.moving);
      assert.equal(m.requested, lens);
      assert.equal(m.lens, lens);
      assert.deepEqual(
        [m.p.yaw, m.p.pitch, m.p.roll],
        finished ? [m.home.yaw, m.home.pitch, m.home.roll] : [yaw, pitch, roll],
      );
      assert.equal(m.options.mounted, finished || mount >= 0.55);
      assert.equal(m.p.mount, Number(m.options.mounted));
      for (const k of [
        'finder',
        'hood',
        'cell',
        'card',
        'door',
        'power',
        'audio',
        'remote',
        'flash',
        'tilt',
        'af',
        'limiter',
        'mode',
        'ev',
      ] as const) {
        assert.equal(m.p[k], expected[k], `${k} did not return at ${ms} ms`);
        assert.equal(m.p[k], Number(m.options[k]));
      }
      assert.equal(m.p.ef, lens === 'macro' ? 1 : 0);
      assert.equal(m.p.lock, lens === 'kit' ? 1 : 0);
      assert.equal(m.p.focus, m.options.focus[lens]);
      assert.equal(m.p.focal, 31);
    }
  }
});

test('quick tour returns to the requested state if a cover was still moving', () => {
  const { m, go } = clock();
  m.hatch(true);
  m.lever('flash', true);
  go(50);
  assert.ok(m.p.door > 0 && m.p.door < 1);
  m.beginTour();
  go(times.tour);
  assert.deepEqual([m.p.door, m.p.flash, m.p.mount], [1, 1, 0]);
  m.hatch(false);
  m.lever('flash', false);
  go(2000);
  assert.deepEqual([m.p.door, m.p.flash], [0, 0]);
});

test('film cancellation restores the selected lens and the user’s open covers, with no late motion', () => {
  for (let s = 0; s < storyLength; s += 0.37) {
    const { m, go } = clock();
    m.finder(false);
    m.hood(true);
    m.eject('card', true);
    m.lever('audio', true);
    m.mode(1);
    m.tilt(34);
    m.setMount(true);
    go(2410);
    m.beginTour(true);
    m.seek(s);
    m.interrupt();
    const pose = { ...m.p };
    go(89000);
    assert.ok(!m.touring);
    assert.deepEqual(m.p, pose);
    assert.deepEqual(
      [m.p.hood, m.p.finder, m.p.door, m.p.card, m.p.mode, m.p.tilt, m.p.audio, m.p.mount],
      [1, 0, 1, 1, 40, 34, 1, 1],
    );
    assert.equal(m.p.playback, 0);
  }
});
test('a reduced-motion change commits pending service commands without playing a delayed ejection', () => {
  const { m, go } = clock();
  m.eject('cell', true);
  go(247);
  m.hatch(false);
  m.lever('remote', true);
  m.push('set');
  m.setReduced(true);
  go(2000);
  assert.deepEqual([m.p.cell, m.p.door, m.p.remote, m.p.stroke], [0, 0, 1, 0]);
  m.eject('card', true);
  assert.equal(m.p.card, 1);
  m.hatch(false);
  assert.equal(m.p.card, 0);
  m.beginTour(true);
  m.seek(55.95);
  assert.equal(m.p.audio, 1);
  m.interrupt();
  assert.equal(m.p.remote, 1);
  assert.equal(m.p.audio, 0);
});
test('a plate stays seated while a screw is turning, including interrupted manual operations', () => {
  const plan = [
    { index: 0, start: 3, end: 4, fasteners: [1, 2, 3] },
    { index: 1, start: 3.4, end: 4.5, support: 0 },
    { index: 2, start: 3.6, end: 4.7, support: 0 },
    { index: 3, start: 3.8, end: 4.9, support: 0 },
  ] as Step[];
  const t = new Transport(plan);
  const frame = () => {
    t.frame(1000 / 60);
    if (t.fraction(0) < 1) for (const i of [1, 2, 3]) assert.ok(t.fraction(i) <= approach);
  };
  // Interrupt a manual operation at either end. The normal clock must
  // resume once the support has caught up, even at t=0 or t=duration.
  for (const sign of [-1, 1]) {
    t.seek(sign > 0 ? 0 : assemblyLength);
    t.toggle(sign > 0 ? 1 : 0, false);
    for (let i = 0; i < 19; i++) frame();
    t.play(sign);
    for (let i = 0; i < 90; i++) frame();
    assert.equal(t.direction, sign);
    t.frame(45000);
    assert.equal(t.count, sign > 0 ? 4 : 0);
  }
  let seed = 13805;
  const rand = () => ((seed = (Math.imul(1664525, seed) + 1013904223) | 0) >>> 0) / 4294967296;
  for (const manual of [true, false]) {
    for (let cycle = 0; cycle < 500; cycle++) {
      t.seek(cycle % 4 === 0 ? assemblyLength : cycle % 4 === 1 ? 0 : rand() * 5.6);
      for (let j = 0; j < 50; j++) {
        const op = Math.floor(rand() * (manual ? 4 : 7));
        if (op === 6) t.step(rand() < 0.5 ? -1 : 1, false);
        else if (op >= 4) t.play(op === 4 ? 1 : -1);
        else t.toggle(op, false);
        const n = Math.floor(rand() * 53);
        for (let i = 0; i < n; i++) frame();
      }
      t.play(t.direction === 1 ? -1 : 1);
      const target = t.direction === 1 ? 4 : 0;
      t.frame(48000);
      assert.equal(t.count, target);
    }
  }
});
test('manual rotations and individual steps remain reversible across pause, play and reverse', () => {
  const plan = [0, 1, 2, 3].map((index) => ({ index, start: 2 + 3 * index, end: 3 + 3 * index }) as Step);
  const t = new Transport(plan);
  t.step(1, true);
  assert.equal(t.count, 1);
  assert.equal(t.selected, 0);
  t.step(1, true);
  t.toggle(0, true);
  assert.equal(t.count, 1);
  t.play(1);
  t.frame(9250);
  assert.equal(t.count, 3);
  assert.equal(t.fraction(1), 1);
  t.play(1);
  assert.ok(!t.moving);
  t.play(-1);
  t.frame(8800);
  assert.equal(t.count, 0);
  t.seek(assemblyLength);
  t.step(-1, false);
  t.frame(444);
  assert.ok(t.fraction(3) > 0 && t.fraction(3) < 1);
  const v = t.fraction(3);
  t.toggle(3, false);
  assert.equal(t.fraction(3), v);
  t.frame(1111);
  assert.equal(t.count, 4);
  t.play(-1);
  t.frame(assemblyLength * 1000);
  assert.equal(t.count, 0);
  t.play(1);
  t.frame(assemblyLength * 1000);
  assert.equal(t.count, 4);
});
