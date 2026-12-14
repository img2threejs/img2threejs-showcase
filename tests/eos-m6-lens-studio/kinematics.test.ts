import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { Motion, times, takeAngle } from '../../src/eos-m6-lens-studio/motion';
import { axis } from '../../src/eos-m6-lens-studio/rig';
import { homeLook } from '../../src/eos-m6-lens-studio/composition';
import { lenses, optics, allParts } from '../../src/eos-m6-lens-studio/parts';
import { atFocal, modeLabel } from '../../src/eos-m6-lens-studio/catalogue';

function harness(reduced = false) {
  const m = new Motion(homeLook(1440, 900), reduced);
  let t = 0;
  const step = (dt: number) => {
    const end = t + dt;
    while (t < end) {
      t = Math.min(end, t + 16);
      m.now(t);
    }
  };
  m.now(0);
  return { m, step };
}
test('catalogue uses physical units and the EF adapter belongs only to the macro', () => {
  for (const lens of lenses) {
    const s = optics[lens];
    assert.ok(Math.abs(s.length + s.extension + s.adapter - s.end) < 0.01);
    assert.equal(allParts(lens).includes('adapter'), lens === 'macro');
  }
  assert.equal(optics.macro.end, 212.6);
  assert.equal(optics.macro.adapter, 26);
  assert.equal(atFocal('kit', 45).wide, 6.3);
  assert.equal(atFocal('prime', 45).mm, 22);
});
test('mount translates, indexes, locks, reverses and returns to the same flange', () => {
  const { m, step } = harness();
  m.setMount(true);
  let space = Infinity,
    angle = 1;
  for (let i = 0; i <= times.slide; i += 10) {
    const a = axis(m.lens, m.p);
    assert.ok(a.space <= space && a.angle <= angle);
    if (i < 700) assert.equal(a.angle, 0.682);
    if (i > 910) assert.equal(a.space, 0);
    space = a.space;
    angle = a.angle;
    if (i < times.slide) step(10);
  }
  assert.equal(space, 0);
  assert.equal(angle, 0);
  m.setMount(false);
  step(410);
  const fraction = m.p.mount;
  m.setMount(true);
  assert.equal(m.p.mount, fraction);
  step(411);
  assert.equal(m.p.mount, 1);
  m.setMount(false);
  step(times.slide);
  assert.equal(axis('macro', m.p).space, optics.macro.gap);
});
test('changing lenses twice while unlocking coalesces to the most recent lens', () => {
  const { m, step } = harness();
  m.setMount(true);
  step(1234);
  m.select('kit');
  step(230);
  assert.ok(m.p.mount > 0 && m.p.mount < 1);
  m.select('prime');
  step(1294);
  assert.equal(m.lens, 'prime');
  step(3000);
  assert.equal(m.p.mount, 1);
  assert.equal(m.p.handoff, 0);
  assert.ok(!m.moving);
});
test('swap reversal is continuous and the user can change the mount destination in flight', () => {
  const { m, step } = harness();
  m.setMount(true);
  step(1300);
  m.select('prime');
  step(524);
  const p = m.p.mount;
  m.select('macro');
  assert.equal(m.p.mount, p);
  step(2850);
  assert.equal(m.lens, 'macro');
  assert.equal(m.p.mount, 1);
  m.select('kit');
  step(1580);
  m.setMount(false);
  step(3290);
  assert.equal(m.lens, 'kit');
  assert.equal(m.p.mount, 0);
  assert.equal(m.p.withdraw, 0);
});
test('a hidden sensor temporarily separates the optics without changing the mount choice', () => {
  const { m, step } = harness();
  m.setMount(true);
  step(1500);
  m.mask('sensor');
  step(1500);
  assert.equal(m.p.mount, 0);
  assert.ok(m.options.mounted);
  m.mask(null);
  step(1500);
  assert.equal(m.p.mount, 1);
});
test('dial, finder, shutter, hood and LCD can reverse while moving', () => {
  const { m, step } = harness();
  m.finder(false);
  m.hood(true);
  m.press();
  m.mode(1);
  m.tilt(57);
  step(105);
  assert.ok(m.p.press > 0.97);
  assert.ok(m.p.tilt > 0);
  m.finder(true);
  m.hood(false);
  m.mode(-1);
  m.tilt(0);
  step(1100);
  assert.equal(m.p.press, 0);
  assert.equal(m.p.hood, 0);
  assert.equal(m.p.finder, 1);
  assert.equal(m.p.tilt, 0);
  assert.equal(modeLabel(m.p.mode), 'M');
});
test('each lens remembers its own focusing ring', () => {
  const { m, step } = harness();
  m.focus(0.8);
  m.select('prime');
  step(2100);
  m.focus(0.1);
  m.select('macro');
  step(2100);
  assert.equal(m.p.focus, 0.8);
  m.select('prime');
  step(2100);
  assert.equal(m.p.focus, 0.1);
});
test('the complete assembly is stationary and visible from the first frame', () => {
  const { m, step } = harness();
  assert.equal(m.p.opacity, 1);
  assert.equal(m.moving, false);
  const initial = { ...m.p };
  step(3000);
  assert.deepEqual(m.p, initial);
});
test('manual dissolve reverses without a jump and direct input restores the camera', () => {
  const { m, step } = harness();
  m.dissolve(true);
  step(times.fade / 2);
  assert.equal(m.p.opacity, 0.5);
  m.dissolve(false);
  assert.equal(m.p.opacity, 0.5);
  step(times.fade / 2);
  assert.equal(m.p.opacity, 1);
  assert.ok(!m.moving && !m.hidden);
  m.dissolve(true);
  step(times.fade);
  assert.ok(m.hidden);
  assert.equal(m.p.opacity, 0);
  m.interrupt();
  assert.equal(m.p.opacity, 1);
  assert.ok(!m.hidden && !m.moving);
});
test('tour hits chapter boundaries then restores the starting state in 24 seconds', () => {
  const { m, step } = harness();
  m.hood(true);
  m.finder(false);
  m.focus(0.79);
  step(900);
  m.beginTour();
  assert.equal(m.p.opacity, 1);
  step(2200);
  assert.ok(m.p.yaw < m.home.yaw);
  assert.equal(m.p.opacity, 1);
  step(2350);
  assert.equal(m.p.mount, 1);
  step(2160);
  assert.equal(m.p.opacity, 1);
  assert.equal(m.p.mount, 1);
  assert.ok(m.p.yaw > -65 && m.p.yaw < -38);
  step(4640);
  assert.equal(m.lens, 'kit');
  assert.equal(m.p.mount, 1);
  step(5650);
  assert.equal(m.p.tilt, 58);
  assert.ok(m.p.yaw < -170);
  step(4800);
  assert.equal(m.p.opacity, 0);
  assert.equal(m.lens, 'macro');
  step(2199);
  assert.ok(m.touring);
  step(1);
  assert.ok(!m.touring);
  assert.equal(m.p.opacity, 1);
  assert.equal(m.p.finder, 0);
  assert.equal(m.p.hood, 1);
  assert.equal(m.p.focus, 0.79);
  assert.equal(m.p.yaw, m.home.yaw);
});
test('only the final lens hand-off fades during playback, and reduced motion skips the fade', () => {
  for (const reduced of [false, true]) {
    const { m, step } = harness(reduced);
    m.beginTour();
    for (let t = 0; t < times.tour; t += 50) {
      if (reduced || Math.abs(t - 21800) >= times.fade) assert.equal(m.p.opacity, 1, 'time ' + t);
      else assert.ok(m.p.opacity >= 0 && m.p.opacity < 1);
      step(50);
    }
  }
});
test('no chapter can write a later pose after the user takes control', () => {
  for (let ms = 0; ms < times.tour; ms += 115) {
    const { m, step } = harness();
    m.hood(true);
    m.finder(false);
    step(900);
    m.beginTour();
    step(ms);
    m.interrupt();
    m.p.yaw = 71;
    const lens = m.lens;
    step(25000 - ms);
    assert.ok(!m.touring);
    assert.equal(m.lens, lens);
    assert.equal(m.p.yaw, 71);
    assert.equal(m.p.opacity, 1);
    assert.equal(m.p.handoff, 0);
    assert.equal(m.p.hood, 1);
    assert.equal(m.p.finder, 0);
    assert.ok(m.p.mount === 0 || m.p.mount === 1);
  }
});
test('reduced motion resolves manual controls without a transitional pose', () => {
  const { m, step } = harness(true);
  m.select('kit');
  m.setMount(true);
  m.finder(false);
  m.hood(true);
  m.focal(45);
  m.dissolve(true);
  assert.equal(m.p.opacity, 0);
  m.dissolve(false);
  assert.equal(m.lens, 'kit');
  assert.equal(m.p.mount, 1);
  assert.equal(m.p.finder, 0);
  assert.equal(m.p.hood, 1);
  assert.equal(m.p.opacity, 1);
  assert.ok(!m.moving);
  assert.ok(axis('kit', m.p).extension < -10);
  m.beginTour();
  step(24000);
  assert.equal(m.lens, 'kit');
  assert.equal(m.p.mount, 1);
  assert.ok(!m.touring);
});
test('portrait roll and shortest arc are deterministic', () => {
  assert.equal(homeLook(390, 844).roll, 54);
  assert.equal(homeLook(1280, 800).roll, 0);
  assert.equal(takeAngle(175, -170), 190);
});
test('repeated rapid swaps, reset and accessory use converge to a single valid pose', () => {
  const { m, step } = harness();
  let seed = 12;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  for (let i = 0; i < 180; i++) {
    m.select(lenses[Math.floor(random() * 3)]);
    m.setMount(random() > 0.5);
    m.finder(random() > 0.5);
    m.hood(random() > 0.5);
    if (i % 17 === 0) m.reset();
    step(Math.floor(random() * 1220));
    for (const n of Object.values(m.p)) assert.ok(Number.isFinite(n));
  }
  m.reset();
  step(6500);
  assert.ok(!m.moving);
  assert.equal(m.lens, 'macro');
  assert.equal(m.p.mount, 0);
  assert.equal(m.p.handoff, 0);
  assert.equal(m.p.withdraw, 0);
  assert.equal(m.p.opacity, 1);
});

test('enabling reduced motion mid-swap settles every joint without losing the chosen lens', () => {
  const { m, step } = harness();
  m.setMount(true);
  step(1480);
  m.select('kit');
  m.hood(true);
  m.finder(false);
  m.tilt(57);
  m.press();
  m.orient({ yaw: -88, pitch: 18, roll: 0 });
  step(85);
  assert.ok(m.exchanging);
  m.setReduced(true);
  assert.ok(!m.moving);
  assert.deepEqual([m.lens, m.requested, m.p.mount, m.p.handoff, m.p.withdraw], ['kit', 'kit', 1, 0, 0]);
  assert.deepEqual([m.p.finder, m.p.hood, m.p.tilt, m.p.press, m.p.yaw], [0, 1, 57, 0, -88]);
  m.setReduced(false);
  m.beginTour();
  step(9680);
  m.setReduced(true);
  const final = { ...m.p };
  step(30000);
  assert.ok(!m.moving);
  assert.deepEqual(m.p, final);
  assert.deepEqual([m.p.hood, m.p.finder], [1, 0]);
});
