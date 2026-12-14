import type { Article, Component } from './archive';
import { type Joint, type Lens, clamp, between } from './parts';
import { threads, fastenerKey } from './fasteners';

export const chapters = [
  'On the workbench',
  'Image processor',
  'Sensor & chassis',
  'Controls & display',
  'Deck & flash',
  'Battery compartment',
  'Mount & finder',
  'Optical path',
  'Focus drive',
  'Lens barrel',
  'Final assembly',
] as const;
// Seconds on the common, reversible assembly clock.
export const marks = [0, 2.5, 7, 10.6, 14.6, 18.1, 22.4, 26.1, 31.75, 35.45, 39.5, 41];
export const approach = 0.71;
export const lastAssemblyShot = marks[marks.length - 2];
export const assemblyLength = marks[marks.length - 1];
export const chapter = (t: number) =>
  chapters[marks.filter((s) => s <= t).length - 1] ?? chapters[chapters.length - 1];
export const accessory = (j: Joint) => j === 'finder' || j === 'eject' || j === 'dioptre';
const groups: Partial<Record<Joint, number>> = {
  board: 1,
  curtain: 2,
  sensor: 2,
  bay: 2,
  grip: 2,
  wifi: 2,
  audio: 2,
  remote: 2,
  audioCap: 2,
  remoteCap: 2,
  screen: 3,
  buttons: 3,
  set: 3,
  play: 3,
  info: 3,
  record: 3,
  menu: 3,
  wheel: 3,
  af: 3,
  ae: 3,
  deck: 4,
  flashBase: 4,
  flashLeg: 4,
  flashArm: 4,
  flashHead: 4,
  flashKey: 4,
  mode: 4,
  ev: 4,
  shutter: 4,
  shutterRing: 4,
  shoe: 4,
  function: 4,
  power: 4,
  sole: 5,
  door: 5,
  latch: 5,
  cell: 5,
  card: 5,
  catch: 5,
  socket: 6,
  finder: 6,
  eject: 6,
  dioptre: 6,
  release: 6,
  releaseRing: 6,
  glass: 7,
  core: 7,
  tail: 8,
  adapter: 8,
  lensKey: 8,
  limiter: 8,
  afSwitch: 8,
  zoomLock: 9,
  zoom: 9,
  ring: 9,
  hood: 9,
  barrel: 9,
  front: 9,
  crown: 9,
  window: 9,
};
const priorities: Record<string, number> = {
  'Sensor backplane': 1,
  'Readout shield': 3,
  'Logic board': 8,
  'Image processor': 19,
  'Buffer memory': 20,
  'RF shield': 63,
  'Sensor frame': 0,
  CMOS: 1,
  'Sensor carrier': 2,
  'Low-pass filter': 3,
  'Image sensor': 5,
  'Battery guide': 6,
  'Front casting': 12,
  'Grip leather': 62,
  'Rear bulkhead': 75,
  'Display carrier': 78,
  'Rear controls plate': 0,
  'Display surround': 36,
  'Rear gasket': 43,
  'Display seal': 44,
  'Panel frame': 45,
  LCD: 46,
  'Cover glass': 53,
  'Upper seal': 0,
  'Magnesium deck': 9,
  'Flash well': 13,
  'Flash housing': 22,
  'Flash cap': 38,
  'Sole plate': 0,
  'Tripod insert': 10,
  'Tripod insulator': 9,
  'Battery release': 28,
  'SD card': 36,
  'LP-E17 pack': 43,
  'Inner door': 51,
  'Spring plate': 49,
  'Battery hatch': 56,
  'Sliding lock': 58,
  'Lock socket': 57,
  'EF-M register': 18,
  Throat: 0,
  'Mount insulator': 2,
  'Shoe tongue': 48,
  'Finder barrel': 52,
  'Iris carrier': 43,
  'Aperture mask': 41,
  'Glass retainer': 68,
  'Optical tube': 61,
  'Adapter bell': 30,
  Collar: 32,
  'Mount edge': 14,
  'Switch plate': 54,
  'Lens hood': 99,
  'Focus ring': 49,
  'L signature ring': 57,
  'Name ring': 67,
};
export type Step = {
  component: Component;
  article: Article;
  id: string;
  index: number;
  phase: number;
  order: number;
  start: number;
  end: number;
  support?: number;
  fasteners?: number[];
};
function mixTime(time: number, shiftedStart: number, oldStart: number, end: number) {
  return shiftedStart + (end - shiftedStart) * between(time, oldStart, end);
}
export function makePlan(list: Component[], lens: Lens, hood: boolean, finder: boolean) {
  const result: Step[] = [];
  for (const component of list) {
    const { assembly, joint } = component;
    if (assembly !== 'camera' && assembly !== lens) continue;
    if ((!finder && accessory(joint)) || (!hood && joint === 'hood')) continue;
    for (const article of component.articles) {
      const { name } = article;
      const screw = threads.get(fastenerKey(assembly, name));
      const id = assembly + '/' + joint + '/' + name;
      let phase = groups[joint] ?? 2,
        order = priorities[name] ?? 34;
      if (assembly === 'camera') {
        if (
          (joint === 'housing' || joint === 'rearPlate') &&
          /hinge|pivot|bushing|clamp|camera body/i.test(name)
        )
          phase = 3;
        if (joint === 'board' && /^Shutter/.test(name)) phase = 2;
        if (/^(Capacitor|Resistor)/.test(name)) order = 38;
        if (/^(Ribbon|Flex)/.test(name)) order = 55;
        if (joint === 'deck' && name !== 'Upper seal' && name !== 'Magnesium deck') order = 15;
        if (/(face|button|knurl|rocker|switch)$/i.test(name)) order = 58;
        if (name.endsWith('hinge clamp')) order = 18;
        if (joint === 'screen' && !priorities[name]) order = 39;
        if (joint === 'buttons' && name !== 'Rear controls plate') order = 23;
        if (accessory(joint)) order = priorities[name] ?? 55;
        if (joint === 'socket') order = priorities[name] ?? 14;
        if (joint === 'bay') order = 8;
      } else {
        if (/^(Element|Cell) \d+/.test(name)) {
          const n = Number(name.split(' ')[1]);
          phase = 7;
          order =
            (n / (lens === 'macro' ? 14 : lens === 'kit' ? 10 : 7)) * 59 +
            (name.startsWith('Cell') ? -0.6 : 0.1);
        } else if (/^(Iris|Aperture|Optical|Field|Glass)/.test(name)) {
          phase = 7;
          order = priorities[name] ?? 44;
        } else if (/^(Lens IC|Lens board|USM|STM|Mount lug|Lens contact|EF-M plate)/.test(name)) {
          phase = 8;
          order = 13;
        } else if (joint === 'adapter') order = 19;
        if (joint === 'afSwitch' || joint === 'limiter') order = 61;
        if (joint === 'front') order = 72;
      }
      if (screw) {
        if (name.startsWith('Lens mount')) phase = 8;
        if (joint === 'socket') order = 39;
        else if (joint === 'board' && name.startsWith('CMOS')) order = 6;
        else if (joint === 'rearPlate' && name.startsWith('LCD')) order = 32;
        else order = 73;
      }
      result.push({ component, article, phase, order, id, start: 0, end: 0, index: result.length });
    }
  }
  result.sort((a, b) => a.phase - b.phase || a.order - b.order || a.index - b.index);
  result.forEach((p, i) => (p.index = i));
  for (let phase = 1; phase < chapters.length - 1; phase++) {
    const set = result.filter((q) => q.phase === phase);
    if (!set.length) continue;
    const from = marks[phase],
      to = marks[phase + 1];
    // Give individually driven fasteners and large shells more travel time.
    const weight = (p: Step) => (/screw/.test(p.article.name) ? 2.2 : p.article.count > 18000 ? 2 : 1);
    const total = set.reduce((n, q) => n + weight(q), 0);
    const leading = phase === 1 ? set.filter((p) => p.order < 8).reduce((n, q) => n + weight(q), 0) : 0;
    let offset = 0;
    for (const item of set) {
      const { name, count } = item.article;
      const duration = /screw/.test(name) ? 1.18 : count > 18000 ? 1.03 : 0.81;
      let start = from + ((to - from - 1.18) * offset) / total;
      // Leave the sensor backplane exposed while its four fasteners turn,
      // then bring in the main board and its components.
      if (phase === 1 && item.order >= 8)
        start = mixTime(start, from + 0.99, from + ((to - from - 1.18) * leading) / total, to - 1.18);
      const thread = threads.get(fastenerKey(item.component.assembly, name));
      if (thread) {
        const carrier = result.find(
          (s) => s.component === item.component && s.article.name === thread.carrier,
        );
        if (!carrier?.end) throw Error('Missing or out-of-order support for ' + item.id);
        item.support = carrier.index;
        (carrier.fasteners ??= []).push(item.index);
        start = Math.max(start, carrier.end + 0.061 - approach * duration);
      }
      item.start = start;
      item.end = start + duration;
      offset += weight(item);
    }
  }
  return result;
}
export const installed = (piece: Step, t: number) => between(t, piece.start, piece.end);

export class Transport {
  time = 0;
  direction = 0;
  rate = 1;
  selected = -1;
  zoom = 1;
  panX = 0;
  panY = 0;
  yaw = 0;
  pitch = 0;
  private overrides = new Map<number, { position: number; to: number; delay: number }>();
  constructor(readonly plan: Step[]) {}
  get moving() {
    return this.direction !== 0 || Array.from(this.overrides.values()).some((t) => t.position !== t.to);
  }
  fraction(i: number) {
    const p = this.overrides.get(i);
    return p?.position ?? installed(this.plan[i], this.time);
  }
  get count() {
    return this.plan.reduce((sum, p) => sum + Number(this.fraction(p.index) >= 1), 0);
  }
  get focus() {
    return this.plan[this.selected];
  }
  get manual() {
    return this.overrides.size > 0;
  }
  frame(delta: number) {
    const dt = delta * 0.0012 * this.rate;
    if (this.direction) {
      // Reconcile manual travel before advancing the automatic clock.
      // Otherwise a moving screw can outlast its host during a reversal.
      let pending = 0;
      for (const v of this.overrides.values()) {
        if (v.position !== v.to) pending = Math.max(pending, v.delay + Math.abs(v.position - v.to));
      }
      this.time = clamp(this.time + (Math.max(0, dt - pending) * this.direction) / 1.2, 0, assemblyLength);
      if (this.direction > 0 ? this.time === assemblyLength : this.time === 0) this.direction = 0;
    }
    for (const [i, item] of this.overrides) {
      const travel = Math.max(0, dt - item.delay);
      item.delay = Math.max(0, item.delay - dt);
      item.position = clamp(item.position + (item.to ? travel : -travel));
      if (item.position === item.to && installed(this.plan[i], this.time) === item.to)
        this.overrides.delete(i);
    }
  }
  seek(t: number) {
    this.direction = 0;
    this.overrides.clear();
    this.time = clamp(t, 0, assemblyLength);
  }
  play(sign: number) {
    if (this.direction === sign) {
      this.direction = 0;
      return;
    }
    const atLimit = sign > 0 ? this.time >= assemblyLength : this.time <= 0;
    if (atLimit && !this.manual) this.seek(sign > 0 ? 0 : assemblyLength);
    // If the hand and automatic states differ, animate from the exact
    // current position. An override retires once the schedule catches up.
    for (const i of Array.from(this.overrides.keys())) {
      if (sign > 0 ? this.time >= this.plan[i].start : this.time <= this.plan[i].end) {
        this.set(i, Number(sign > 0), false);
      } else if (this.fraction(i) === Number(sign < 0)) this.overrides.delete(i);
      else this.set(i, Number(sign > 0), false);
    }
    this.direction = sign;
  }
  private start(i: number, to: number, instant: boolean, delay = 0) {
    const position = instant ? to : this.fraction(i);
    this.direction = 0;
    if (position === to && installed(this.plan[i], this.time) === to) this.overrides.delete(i);
    else this.overrides.set(i, { position, to, delay });
  }
  // A loose carrier needs to be seated before the last drive. Unwind all
  // screws first when lifting their carrier. Delays are in the same units
  // as the move, so this holds at any playback speed and in either order.
  set(i: number, to: number, instant: boolean) {
    const { support, fasteners } = this.plan[i];
    let delay = 0;
    if (to === 1 && support !== undefined) {
      if ((this.overrides.get(support)?.to ?? this.fraction(support)) !== 1)
        this.start(support, 1, instant);
      delay = Math.max(0, 1 - this.fraction(support) - Math.max(0, approach - 0.05 - this.fraction(i)));
    }
    if (to === 0 && fasteners) {
      for (const k of fasteners) {
        if ((this.overrides.get(k)?.to ?? this.fraction(k)) !== 0) this.start(k, 0, instant);
        delay = Math.max(delay, this.fraction(k) - approach + 0.06);
      }
    }
    this.start(i, to, instant, delay);
  }
  toggle(i: number, instant: boolean) {
    const value = this.overrides.get(i)?.to ?? this.fraction(i);
    this.set(i, value >= 0.5 ? 0 : 1, instant);
  }
  step(sign: number, instant: boolean) {
    const order = sign === 1 ? this.plan : [...this.plan].reverse();
    const next = order.find(
      (p) => (this.overrides.get(p.index)?.to ?? this.fraction(p.index)) !== Number(sign === 1),
    );
    if (next) {
      this.selected = next.index;
      this.set(next.index, Number(sign === 1), instant);
    }
  }
  resetView() {
    this.panX = this.panY = this.yaw = this.pitch = 0;
    this.zoom = 1;
  }
}
