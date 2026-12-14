/**
 * This module owns all mechanical and camera motion. Time is monotonic and
 * injected. The tour has no setTimeout callbacks that can outlive cancellation.
 */
import { exposureTime, story, storyLength, type Framing } from './story';
import { type Keypad, keys, type Lens, type Part, clamp, mix, between, ease, smooth } from './parts';
import { type Pose, neutralPose } from './rig';
import { type Look } from './composition';
export const times = { view: 700, slide: 1200, fade: 550, panel: 250, tour: 24000 };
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
  extended: boolean;
  capture?: () => void;
  exposed: boolean;
  suspended: number | null;
  original: Pose;
  lens: Lens;
  pose: Pose;
}
export const preferences = () => ({
  finder: true,
  hood: false,
  mounted: false,
  tilt: 0,
  mode: 0,
  ev: 0,
  markers: true,
  ef: false,
  door: false,
  cell: false,
  card: false,
  audio: false,
  remote: false,
  flash: false,
  power: true,
  af: true,
  limiter: false,
  lock: false,
  focus: { prime: 0.38, kit: 0.38, macro: 0.38 } as Record<Lens, number>,
  focal: 15,
});
const viewKeys: Key[] = ['yaw', 'pitch', 'roll', 'zoom', 'panX', 'panY', 'detail'];
export const takeAngle = (from: number, to: number) => from + ((((to - from) % 360) + 540) % 360) - 180;
export const views: Record<string, Look> = {
  front: { yaw: 0, pitch: 0, roll: 0 },
  side: { yaw: -90, pitch: 0, roll: 0 },
  top: { yaw: 0, pitch: 89.97, roll: 0 },
  bottom: { yaw: 0, pitch: -89.97, roll: 180 },
  rear: { yaw: -180, pitch: 0, roll: 0 },
};
export class Motion {
  p = neutralPose();
  options = preferences();
  lens: Lens = 'macro';
  requested: Lens = 'macro';
  orbit = false;
  hidden = false;
  masking: Part | null = null;
  private tweens = new Map<Key, Tween>();
  private swap: Swap | null = null;
  private tour: Tour | null = null;
  private at = 0;
  private bounce = false;
  private last = 0;
  framing?: Framing;
  constructor(
    public home: Look,
    public reduced = false,
  ) {
    Object.assign(this.p, home);
  }
  get touring() {
    return !!this.tour;
  }
  get extended() {
    return !!this.tour?.extended;
  }
  get paused() {
    return this.tour?.suspended != null;
  }
  get elapsed() {
    const t = this.tour;
    return t
      ? clamp((t.suspended ?? this.at) - t.start, 0, this.extended ? storyLength * 1000 : times.tour) / 1000
      : 0;
  }
  pause() {
    const t = this.tour;
    if (!t) return;
    if (t.suspended === null) t.suspended = this.at;
    else {
      t.start += this.at - t.suspended;
      t.suspended = null;
    }
  }
  seek(seconds: number) {
    const t = this.tour;
    if (!t?.extended) return;
    t.start = (t.suspended ?? this.at) - 1000 * clamp(seconds, 0, storyLength - 0.01);
    this.readTour(t.suspended ?? this.at);
  }
  get exchanging() {
    return !!this.swap;
  }
  get moving() {
    return (!!this.tour && !this.paused) || this.orbit || !!this.swap || this.tweens.size > 0;
  }
  get covered() {
    return this.masking === 'sensor' || this.masking === 'mount';
  }
  detachEF() {
    this.options.ef = !this.options.ef;
    this.push('lensKey');
    this.to({ ef: +this.options.ef }, 1140, true, 71);
  }
  get mounted() {
    return this.touring ? this.p.mount > 0.47 : this.options.mounted && !this.covered;
  }
  get lensReady() {
    return (
      this.mounted &&
      !this.exchanging &&
      this.p.mount === 1 &&
      (this.lens !== 'macro' || (!this.options.ef && this.p.ef === 0))
    );
  }
  get progress() {
    return this.elapsed / (this.extended ? storyLength : times.tour / 1000);
  }
  now(time: number) {
    const dt = clamp(time - this.last, 0, 75);
    this.last = time;
    this.at = time;
    if (this.tour) {
      this.readTour(this.tour.suspended ?? time);
      return;
    }
    for (const [key, v] of this.tweens) {
      const t = clamp((time - v.start) / v.duration);
      this.p[key] = mix(v.from, v.to, v.linear ? t : ease(t));
      if (t === 1) {
        this.p[key] = v.to;
        this.tweens.delete(key);
        if (key === 'stroke' && v.to === 1) this.to({ stroke: 0 }, 164);
        if (key === 'curtain' && v.to === 1) this.to({ curtain: 0 }, 91);
        if (key === 'release' && v.to === 1) this.to({ release: 0 }, 168, false, 235);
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
  // A system preference can change during an lens exchange, fade or tour. Finish
  // the user's instructions immediately, including a queued incoming lens.
  setReduced(on: boolean) {
    this.reduced = on;
    if (!on) return;
    this.cancelTour();
    this.orbit = false;
    for (const [key, tween] of this.tweens) this.p[key] = tween.to;
    this.tweens.clear();
    this.bounce = false;
    this.p.press = this.p.stroke = this.p.curtain = this.p.release = 0;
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
    if (resolve && (this.hidden || this.tweens.has('opacity'))) {
      this.hidden = false;
      this.to({ opacity: 1 }, 0);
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
    this.orient(this.home, { service: 0, access: 0 }, duration);
  }
  mask(part: Part | null) {
    const previously = this.covered;
    this.masking = part;
    if (previously !== this.covered && !this.swap && this.options.mounted) this.travel();
  }
  travel() {
    const goal = Number(this.mounted);
    const span = Math.abs(goal - this.p.mount);
    if (!goal && this.p.mount > 0.69 && !this.reduced) this.to({ release: 1 }, 85);
    const delay = !goal && this.p.mount > 0.69 ? 76 : 0;
    this.to({ mount: goal }, times.slide * span - delay, true, delay);
  }
  setMount(want: boolean) {
    if (this.options.ef) {
      this.options.ef = false;
      this.to({ ef: 0 }, 649, true);
    }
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
  // Coupled operations are scheduled on the same monotonic timeline as
  // the camera. A reversal replaces pending motion on every affected joint.
  hatch(open: boolean) {
    const delay = this.p.cell > 0 || this.p.card > 0 ? 560 : 0;
    this.options.door = open;
    if (!open) {
      this.options.cell = this.options.card = false;
      this.to({ cell: 0, card: 0 }, 520);
    }
    this.to({ door: +open }, open ? 885 : 792, true, open ? 0 : delay);
    this.to({ latch: 0 }, open ? 227 : 182);
  }
  eject(storage: 'cell' | 'card', out: boolean) {
    this.options[storage] = out;
    if (out) this.hatch(true);
    this.to(
      { [storage]: Number(out) },
      storage === 'card' ? 475 : 613,
      false,
      out && this.p.door < 1 ? 891 : 0,
    );
  }
  lever(key: 'audio' | 'remote' | 'flash' | 'power' | 'af' | 'limiter' | 'lock', on: boolean) {
    this.options[key] = on;
    this.to({ [key]: +on }, key === 'power' || key === 'af' || key === 'limiter' ? 246 : 582);
    if (key === 'power') {
      this.p.playback = 0;
      this.p.readout = -1;
    }
  }
  push(key: Keypad) {
    if (!this.reduced) {
      if (this.p.keypad !== keys.indexOf(key) || this.p.stroke >= 0.995) this.to({ stroke: 0 }, 0);
      this.to({ stroke: 1 }, 111);
    }
    this.p.keypad = this.p.readout = keys.indexOf(key);
    this.p.playback = Number(key === 'play');
    if (key === 'wheel') this.to({ wheel: this.p.wheel + 22.5 }, 210);
  }
  press(expose = true) {
    this.bounce = !this.reduced;
    if (!this.reduced) {
      if (this.p.press >= 0.999) this.to({ press: 0 }, 0);
      this.to({ press: 1 }, 106);
      if (expose) this.to({ curtain: 1 }, 90, false, 44);
    }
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
    this.tweens.delete('ef');
    this.p.ef = lens === 'macro' ? +this.options.ef : 0;
    this.tweens.delete('lock');
    this.p.lock = lens === 'kit' ? Number(this.options.lock) : 0;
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
    if (this.p.mount > 0.69) this.to({ release: 1 }, 87);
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
  dissolve(hide: boolean) {
    this.orbit = false;
    this.hidden = hide;
    const opacity = hide ? 0 : 1;
    this.to({ opacity }, times.fade * Math.abs(opacity - this.p.opacity));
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
    this.requested = this.lens;
    this.to(
      {
        opacity: 1,
        press: 0,
        withdraw: 0,
        handoff: 0,
        readout: -1,
        keypad: -1,
        stroke: 0,
        curtain: 0,
        release: 0,
        playback: 0,
      },
      0,
    );
    this.hatch(false);
    this.to(
      { ef: 0, dioptre: 0, power: 1, audio: 0, remote: 0, flash: 0, af: 1, limiter: 0, lock: 0, wheel: 0 },
      380,
    );
    this.homeView();
    this.to(
      { finder: 1, hood: 0, mode: 0, ev: 0, focus: 0.38, focal: 15, tilt: 0, split: 0, gate: 0 },
      550,
    );
    if (this.lens !== 'macro') this.select('macro');
    else this.travel();
  }
  beginTour(extended = false, capture?: () => void) {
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
      extended,
      capture,
      exposed: false,
      suspended: null,
      original: {
        ...this.p,
        ...this.home,
        opacity: 1,
        zoom: 1,
        panX: 0,
        panY: 0,
        detail: 0,
        service: 0,
        access: 0,
        ef: this.lens === 'macro' ? +this.options.ef : 0,
        split: 0,
        gate: 0,
        withdraw: 0,
        handoff: 0,
        stroke: 0,
        release: 0,
        press: 0,
        curtain: 0,
        mount: Number(this.options.mounted),
        finder: p.finder,
        hood: p.hood,
        mode: p.mode,
        ev: p.ev,
        tilt: p.tilt,
        door: +this.options.door,
        cell: +this.options.cell,
        card: +this.options.card,
        latch: 0,
        flash: +this.options.flash,
        audio: +this.options.audio,
        remote: +this.options.remote,
        power: +this.options.power,
        limiter: +this.options.limiter,
        af: +this.options.af,
        lock: this.lens === 'kit' ? +this.options.lock : 0,
      },
      lens: this.lens,
      pose: p,
    };
    this.readTour(this.at);
  }
  cancelTour() {
    const tour = this.tour;
    if (!tour) return;
    this.tour = null;
    this.framing = undefined;
    this.hidden = false;
    const { yaw, pitch, roll, mount } = this.p;
    Object.assign(this.p, tour.original, this.home);
    if (tour.extended) {
      this.lens = this.requested = tour.lens;
      return;
    }
    // Retain the current quick-tour viewpoint and finish the nearest
    // mount position. The displayed lens can differ from the original,
    // so restore its own focus, lock and adapter state.
    Object.assign(this.p, { yaw, pitch, roll, mount });
    this.requested = this.lens;
    this.change(this.lens);
    this.options.mounted = mount >= 0.55;
    this.travel();
  }
  private readTour(time: number) {
    const stored = this.tour!;
    const t = (time - stored.start) / 1000;
    if (stored.extended) {
      Object.assign(this.p, stored.pose, this.home);
      this.framing = story(this.p, this.lens, t, this.home, this.reduced);
      // A background tab can step past both the shutter and the final
      // frame in one tick. Fire at the crossing before releasing the tour.
      // Seeking behind the shutter arms it again.
      if (t < exposureTime) stored.exposed = false;
      else if (!stored.exposed) {
        stored.exposed = true;
        stored.capture?.();
      }
      if (t >= storyLength) {
        this.options.mounted = true;
        this.options.mode = this.p.mode;
        this.options.ev = this.p.ev;
        this.options.tilt = 0;
        this.options.door =
          this.options.cell =
          this.options.card =
          this.options.flash =
          this.options.audio =
          this.options.remote =
            false;
        this.options.power = true;
        this.options.af = false;
        this.options.ef = false;
        this.options.limiter = false;
        if (this.lens === 'kit') this.options.lock = false;
        this.options.focus[this.lens] = this.p.focus;
        this.p.release = this.p.press = this.p.curtain = this.p.stroke = 0;
        Object.assign(this.p, this.home, { mount: 1 });
        this.framing = undefined;
        this.tour = null;
      }
      return;
    }
    const alt: Lens = stored.lens === 'kit' ? 'prime' : 'kit';
    const s = (a: number, b: number) => (this.reduced ? +(t >= (a + b) * 0.5) : ease(between(t, a, b)));
    const linear = (a: number, b: number) => (this.reduced ? +(t >= (a + b) * 0.5) : between(t, a, b));
    const view = (a: Look, b: Look, ratio: number): Look => ({
      yaw: mix(a.yaw, b.yaw, ratio),
      pitch: mix(a.pitch, b.pitch, ratio),
      roll: mix(a.roll, b.roll, ratio),
    });
    const straight = { yaw: -65, pitch: 11, roll: this.home.roll * 0.78 };
    const mounted = { yaw: -38, pitch: 22, roll: this.home.roll * 0.6 };
    const back = { yaw: -191, pitch: 15, roll: 0 };
    const hinge = { yaw: -222, pitch: 32, roll: 0 };
    const last = { yaw: -133, pitch: 17, roll: 0 };
    const p = this.p;
    // Restore the original hardware under the fade, before the final
    // view appears. This includes the intended end of any pending motion.
    Object.assign(p, t < 21.8 ? stored.pose : stored.original, this.home);
    if (t < 21.8) {
      p.tilt = 0;
      Object.assign(p, view(this.home, straight, s(0, 3.35)));
      p.mount = linear(3.35, 4.55);
      if (t >= 4.55) Object.assign(p, view(straight, mounted, s(4.55, 7.8)));
      if (t >= 7.8) {
        p.mount = 1 - linear(7.8, 8.85);
        p.withdraw = 22 * (s(8.85, 9.25) - s(9.4, 10.17));
        p.handoff = s(8.87, 9.25) - s(9.61, 10.12);
        if (t >= 9.25) {
          p.mount = linear(10.12, 11.32);
          p.focus = this.options.focus[alt];
        }
      }
      if (t >= 11.32) Object.assign(p, view(mounted, back, s(11.32, 14.55)));
      if (t >= 14.55) {
        Object.assign(p, view(back, hinge, s(14.55, 16.23)));
        p.tilt = 58 * (s(14.95, 16.15) - s(17.22, 18.15));
      }
      if (t >= 17.22) Object.assign(p, view(hinge, last, s(17.22, 19.56)));
    }
    if (t >= 19.56) {
      Object.assign(p, view(last, this.home, s(19.56, 23.72)));
      // Hide only the hand-off to the original assembly, without moving a mask over it.
      if (!this.reduced) p.opacity = smooth(clamp(Math.abs(t - 21.8) / (times.fade / 1000)));
    }
    this.lens = t >= 9.25 && t < 21.8 ? alt : stored.lens;
    this.requested = this.lens;
    if (t >= times.tour / 1000) this.tour = null;
  }
}
