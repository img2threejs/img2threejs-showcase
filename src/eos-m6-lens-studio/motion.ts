/**
 * This module owns all mechanical and camera motion. Time is monotonic and
 * injected. The tour has no setTimeout callbacks that can outlive cancellation.
 */
import { type Lens, type Part, clamp, mix, between, ease, smooth } from './parts';
import { type Pose, neutralPose } from './rig';
import { type Look } from './composition';
export const times = { view: 700, slide: 1200, reveal: 2200, panel: 250, tour: 24000 };
type Key = keyof Pose;
interface Tween {
  start: number;
  from: number;
  to: number;
  duration: number;
  linear: boolean;
}
interface Swap {
  step: 'out' | 'in';
  start: number;
  duration: number;
  from: Pose;
  unlock: number;
}
interface Tour {
  start: number;
  lens: Lens;
  pose: Pose;
  mounted: boolean;
  focus: number;
  focal: number;
}
export const preferences = () => ({
  finder: true,
  hood: false,
  mounted: false,
  tilt: 0,
  mode: 0,
  ev: 0,
  markers: true,
  focus: { prime: 0.38, kit: 0.38, macro: 0.38 } as Record<Lens, number>,
  focal: 15,
});
const viewKeys: Key[] = ['yaw', 'pitch', 'roll', 'zoom', 'panX', 'panY', 'detail'];
export const takeAngle = (from: number, to: number) => from + ((((to - from) % 360) + 540) % 360) - 180;
export const views: Record<string, Look> = {
  front: { yaw: 0, pitch: 0, roll: 0 },
  side: { yaw: -90, pitch: 0, roll: 0 },
  top: { yaw: 0, pitch: 89.97, roll: 0 },
  rear: { yaw: -180, pitch: 0, roll: 0 },
};
export class Motion {
  p = neutralPose();
  options = preferences();
  lens: Lens = 'macro';
  requested: Lens = 'macro';
  orbit = false;
  scanAll = false;
  scanOnly = false;
  hidden = false;
  masking: Part | null = null;
  private tweens = new Map<Key, Tween>();
  private swap: Swap | null = null;
  private tour: Tour | null = null;
  private at = 0;
  private bounce = false;
  private last = 0;
  constructor(
    public home: Look,
    public reduced = false,
  ) {
    Object.assign(this.p, home);
  }
  get touring() {
    return !!this.tour;
  }
  get exchanging() {
    return !!this.swap;
  }
  get moving() {
    return !!this.tour || this.orbit || !!this.swap || this.tweens.size > 0;
  }
  get covered() {
    return this.masking === 'sensor' || this.masking === 'mount';
  }
  get mounted() {
    return this.touring ? this.p.mount > 0.47 : this.options.mounted && !this.covered;
  }
  get progress() {
    return this.tour ? clamp((this.at - this.tour.start) / times.tour) : 0;
  }
  now(time: number) {
    const dt = clamp(time - this.last, 0, 75);
    this.last = time;
    this.at = time;
    if (this.tour) {
      this.readTour(time);
      return;
    }
    for (const [key, v] of this.tweens) {
      const t = clamp((time - v.start) / v.duration);
      this.p[key] = mix(v.from, v.to, v.linear ? t : ease(t));
      if (t === 1) {
        this.p[key] = v.to;
        this.tweens.delete(key);
        if (key === 'press' && this.bounce) {
          this.bounce = false;
          this.to({ press: 0 }, 185);
        }
      }
    }
    if (this.swap) this.readSwap(time);
    if (this.orbit) this.p.yaw += dt * 0.0135;
  }
  to(values: Partial<Pose>, duration: number, linear = false, delay = 0) {
    for (const key of Object.keys(values) as Key[]) {
      const from = this.p[key],
        to = values[key]!;
      if (duration > 0 && !this.reduced && this.tweens.get(key)?.to === to) continue;
      this.tweens.delete(key);
      if (duration <= 0 || Math.abs(to - from) < 1e-6 || this.reduced) {
        this.p[key] = to;
        continue;
      }
      this.tweens.set(key, { from, to, duration, linear, start: this.at + delay });
    }
  }
  // A system preference can change during an unlock, scan or tour. Finish
  // the user's instructions immediately, including a queued incoming lens.
  setReduced(on: boolean) {
    this.reduced = on;
    if (!on) return;
    this.cancelTour();
    this.orbit = false;
    for (const [key, tween] of this.tweens) this.p[key] = tween.to;
    this.tweens.clear();
    this.bounce = false;
    this.p.press = 0;
    if (this.swap) {
      this.swap = null;
      this.change(this.requested);
      this.p.handoff = 0;
      this.p.withdraw = 0;
      this.p.mount = Number(this.mounted);
    }
  }
  stopView() {
    this.orbit = false;
    for (const key of viewKeys) this.tweens.delete(key);
  }
  // All direct input enters here before applying its own action.
  interrupt(stopOrbit = true, resolve = true) {
    if (this.tour) this.cancelTour();
    if (stopOrbit) this.orbit = false;
    if (resolve && (this.hidden || this.tweens.has('scan'))) {
      this.hidden = false;
      this.scanOnly = false;
      this.to({ scan: 1 }, 0);
    }
  }
  orient(look: Look, extra: Partial<Pose> = {}, duration = times.view) {
    this.stopView();
    this.to(
      {
        ...look,
        yaw: takeAngle(this.p.yaw, look.yaw),
        roll: takeAngle(this.p.roll, look.roll),
        zoom: 1,
        panX: 0,
        panY: 0,
        detail: 0,
        ...extra,
      },
      duration,
    );
  }
  homeView(duration = times.view) {
    this.mask(null);
    this.orient(this.home, {}, duration);
  }
  mask(part: Part | null) {
    const previously = this.covered;
    this.masking = part;
    if (previously !== this.covered && !this.swap && this.options.mounted) this.travel();
  }
  travel() {
    const goal = Number(this.mounted);
    const span = Math.abs(goal - this.p.mount);
    this.to({ mount: goal }, times.slide * span, true);
  }
  setMount(want: boolean) {
    this.masking = null;
    this.options.mounted = want;
    this.to({ split: 0 }, 450);
    if (!this.swap) this.travel();
  }
  finder(attached: boolean) {
    this.options.finder = attached;
    this.to({ finder: Number(attached) }, 800, true);
  }
  hood(attached: boolean) {
    this.options.hood = attached;
    this.to({ hood: Number(attached) }, 620, true);
  }
  press() {
    this.bounce = !this.reduced;
    if (!this.reduced) this.to({ press: 1 }, 106);
  }
  focus(value: number, duration = 0) {
    const target = this.requested;
    this.options.focus[target] = clamp(value);
    if (target === this.lens) this.to({ focus: this.options.focus[target] }, duration);
  }
  focal(value: number, duration = 0) {
    this.options.focal = clamp(value, 15, 45);
    this.to({ focal: this.options.focal }, duration);
  }
  tilt(value: number, duration = 600) {
    this.options.tilt = clamp(value, 0, 82);
    this.to({ tilt: this.options.tilt }, duration);
  }
  mode(steps: number) {
    this.options.mode += steps * 40;
    this.to({ mode: this.options.mode }, 310);
  }
  exposure(steps: number) {
    this.options.ev += (steps * 360) / 21;
    this.to({ ev: this.options.ev }, 280);
  }
  private change(lens: Lens) {
    this.lens = lens;
    this.tweens.delete('focus');
    this.tweens.delete('focal');
    this.p.focus = this.options.focus[lens];
    this.p.focal = this.options.focal;
  }
  select(lens: Lens) {
    if (this.requested === lens) return;
    this.requested = lens;
    this.to({ split: 0 }, 400);
    this.tweens.delete('mount');
    if (this.reduced) {
      this.swap = null;
      this.change(lens);
      this.p.handoff = 0;
      this.p.withdraw = 0;
      this.p.mount = Number(this.mounted);
      return;
    }
    if (this.swap?.step === 'out' && lens !== this.lens) return;
    if (lens === this.lens) {
      this.swap = { step: 'in', start: this.at, duration: 472, from: { ...this.p }, unlock: 0 };
      return;
    }
    const unlock = this.p.mount * 0.75 * times.slide;
    this.swap = { step: 'out', start: this.at, duration: unlock + 412, from: { ...this.p }, unlock };
  }
  private readSwap(time: number) {
    const op = this.swap!;
    const ms = time - op.start,
      t = clamp(ms / op.duration);
    const { from } = op;
    if (op.step === 'out') {
      const extra = between(ms, op.unlock, op.duration);
      this.p.mount = from.mount * (1 - clamp(ms / Math.max(0.01, op.unlock)));
      this.p.withdraw = mix(from.withdraw, 26, ease(extra));
      this.p.handoff = mix(from.handoff, 1, smooth(between(extra, 0.17, 1)));
      if (t < 1) return;
      this.change(this.requested);
      this.p.mount = 0;
      this.p.handoff = 1;
      this.swap = {
        step: 'in',
        start: op.start + op.duration,
        duration: 840,
        from: { ...this.p },
        unlock: 0,
      };
      this.readSwap(time);
      return;
    }
    this.p.withdraw = mix(from.withdraw, 0, ease(t));
    this.p.handoff = from.handoff * (1 - smooth(between(t, from.handoff > 0.95 ? 0.35 : 0, 0.925)));
    if (t === 1) {
      this.swap = null;
      this.p.withdraw = 0;
      this.p.handoff = 0;
      this.travel();
    }
  }
  scan(reverse = false, initial = false) {
    const wasDark = this.hidden;
    this.orbit = false;
    this.scanOnly = !reverse && !initial && !wasDark;
    this.scanAll = reverse || wasDark;
    this.hidden = reverse;
    if (!reverse && !wasDark) this.to({ scan: 0 }, 0);
    const goal = reverse ? 0 : 1;
    if (this.p.scan === goal && reverse) this.to({ scan: 1 }, 0);
    this.to({ scan: goal }, times.reveal * Math.abs(goal - this.p.scan), true);
  }
  reset() {
    this.cancelTour();
    this.swap = null;
    this.tweens.clear();
    this.bounce = false;
    this.options = preferences();
    this.masking = null;
    this.orbit = false;
    this.hidden = false;
    this.scanAll = false;
    this.scanOnly = false;
    this.requested = this.lens;
    this.to({ scan: 1, press: 0, withdraw: 0, handoff: 0 }, 0);
    this.homeView();
    this.to(
      { finder: 1, hood: 0, mode: 0, ev: 0, focus: 0.38, focal: 15, tilt: 0, split: 0, gate: 0 },
      550,
    );
    if (this.lens !== 'macro') this.select('macro');
    else this.travel();
  }
  beginTour() {
    this.interrupt();
    this.swap = null;
    this.tweens.clear();
    this.bounce = false;
    this.masking = null;
    this.change(this.requested);
    const p = {
      ...neutralPose(),
      ...this.home,
      mode: this.options.mode,
      ev: this.options.ev,
      tilt: this.options.tilt,
      hood: Number(this.options.hood),
      finder: Number(this.options.finder),
      focal: this.options.focal,
      focus: this.options.focus[this.lens],
    };
    this.tour = {
      start: this.at,
      lens: this.lens,
      pose: p,
      mounted: this.options.mounted,
      focus: p.focus,
      focal: p.focal,
    };
    this.readTour(this.at);
  }
  cancelTour() {
    if (!this.tour) return;
    this.tour = null;
    this.requested = this.lens;
    this.hidden = false;
    this.scanAll = false;
    this.scanOnly = false;
    this.p.scan = 1;
    this.p.handoff = 0;
    this.p.withdraw = 0;
    this.options.mounted = this.p.mount >= 0.55;
    this.travel();
    this.options.tilt = this.p.tilt;
    this.p.finder = Number(this.options.finder);
    this.p.hood = Number(this.options.hood);
  }
  private readTour(time: number) {
    const stored = this.tour!;
    const t = (time - stored.start) / 1000;
    const alt: Lens = stored.lens === 'kit' ? 'prime' : 'kit';
    const s = (a: number, b: number) => (this.reduced ? +(t >= (a + b) * 0.5) : ease(between(t, a, b)));
    const linear = (a: number, b: number) => (this.reduced ? +(t >= (a + b) * 0.5) : between(t, a, b));
    const view = (a: Look, b: Look, ratio: number): Look => ({
      yaw: mix(a.yaw, b.yaw, ratio),
      pitch: mix(a.pitch, b.pitch, ratio),
      roll: mix(a.roll, b.roll, ratio),
    });
    const straight = { yaw: -65, pitch: 11, roll: this.home.roll * 0.78 };
    const reveal = { yaw: -38, pitch: 22, roll: this.home.roll * 0.6 };
    const back = { yaw: -191, pitch: 15, roll: 0 };
    const hinge = { yaw: -222, pitch: 32, roll: 0 };
    const last = { yaw: -133, pitch: 17, roll: 0 };
    const p = this.p;
    this.scanOnly = false;
    this.scanAll = true;
    Object.assign(p, stored.pose, this.home);
    p.tilt = 0;
    if (t < 2.2) {
      p.scan = this.reduced ? 1 : linear(0, 2.2);
    } else if (t < 21.8) {
      Object.assign(p, view(this.home, straight, s(2.2, 3.35)));
      p.mount = linear(3.35, 4.55);
      if (t >= 4.55) Object.assign(p, view(straight, reveal, s(4.55, 5.6)));
      if (t >= 5.6 && t < 7.8 && !this.reduced) {
        this.scanAll = false;
        this.scanOnly = true;
        p.scan = linear(5.6, 7.8);
      }
      if (t >= 7.8) {
        p.mount = 1 - linear(7.8, 8.85);
        p.withdraw = 22 * (s(8.85, 9.25) - s(9.4, 10.17));
        p.handoff = s(8.87, 9.25) - s(9.61, 10.12);
        if (t >= 9.25) {
          p.mount = linear(10.12, 11.32);
          p.focus = this.options.focus[alt];
        }
      }
      if (t >= 11.32) Object.assign(p, view(reveal, back, s(11.32, 14.55)));
      if (t >= 14.55) {
        Object.assign(p, view(back, hinge, s(14.55, 16.23)));
        p.tilt = 58 * (s(14.95, 16.15) - s(17.22, 18.15));
      }
      if (t >= 17.22) Object.assign(p, view(hinge, last, s(17.22, 19.56)));
      if (t >= 19.6) p.scan = 1 - linear(19.6, 21.8);
    } else {
      p.mount = Number(stored.mounted);
      p.tilt = stored.pose.tilt;
      p.scan = this.reduced ? 1 : linear(21.8, 24);
    }
    this.lens = t >= 9.25 && t < 21.8 ? alt : stored.lens;
    this.requested = this.lens;
    if (t >= 24) {
      this.tour = null;
      this.scanAll = false;
      this.scanOnly = false;
      this.requested = stored.lens;
      this.options.mounted = stored.mounted;
      Object.assign(this.p, { ...stored.pose, ...this.home, mount: Number(stored.mounted) });
    }
  }
}
