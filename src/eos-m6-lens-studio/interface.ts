import { type Part, keyLabels, type Keypad, optics, names, allParts, clamp } from './parts';
import { detail, distanceLabel, modeLabel, evLabel, visibleSpan } from './catalogue';
import { type Motion, takeAngle, times } from './motion';
import type { Frame } from './stage';
import type { StudioDom } from './dom';
import type { Rect } from './composition';

export type Panel = 'none' | 'tools' | 'list' | 'part' | 'explode';
export type Extra = 'photo' | 'none' | 'compare' | 'viewer';
export const symbols = {
  close: 'M5 5l14 14M19 5 5 19',
  right: 'M9 4l8 8-8 8',
  left: 'M15 4l-8 8 8 8',
  minus: 'M5 12h14',
  plus: 'M5 12h14M12 5v14',
  pause: 'M8 6v12m8-12v12',
  reverse: 'M16 5.4L5.4 12 16 18.6Z',
  play: 'M7.8 5.4L18.6 12 7.8 18.6Z',
  stop: 'M6.4 6.4h11.2v11.2H6.4Z',
  full: 'M3 9V3h6m6 0h6v6m0 6v6h-6M9 21H3v-6',
  exit: 'M9 3v6H3m18 0h-6V3M3 15h6v6m6 0v-6h6',
  fit: 'M3 9V5q0-2 2-2h4m6 0h4q2 0 2 2v4M3 15v4q0 2 2 2h4m6 0h4q2 0 2-2v-4M8 8h8v8H8z',
  parts: 'M10 5h11m-11 7h11m-11 7h11M3 5h2m-2 7h2m-2 7h2',
  orbit: 'M5 9q2-5 7-5a8 8 0 1 1-7.8 10M3 4l1 6 6-2',
  reset: 'M3 4v6h6M4 9a8.5 8.5 0 1 1-.2 6',
  compare: 'M3 5h7v14H3zM14 5h7v14h-7z',
  expand: 'M12 3 2 8l10 5 10-5-10-5ZM2 12l10 5 10-5M2 16l10 5 10-5',
  dissolve: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 3v18m-3-17v16M6 5.5v13',
  view: 'M3 7h4l1-2h8l1 2h4v12H3ZM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  mark: 'M20 12a8 8 0 1 0-16 0 8 8 0 1 0 16 0M12 8v8M8 12h8',
  dial: 'M6.3 6a8 8 0 1 1-2.1 7M3 3v6h6M12 12l2-4',
  shutter: 'M20 12a8 8 0 1 0-16 0 8 8 0 1 0 16 0M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  hood: 'M5 4h14l-2 9H7L5 4Zm2 9v6h10v-6M8 16h8',
  finder: 'M3 7h17v11H3zM7 7V5h9v2M16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
};
type SymbolName = keyof typeof symbols;
export const icon = (name: SymbolName) =>
  '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' + symbols[name] + '"/></svg>';
export const button = (id: string, label: string, sign?: SymbolName, css = '', right = '') =>
  '<button data-do="' +
  id +
  '" class="' +
  css +
  '">' +
  (sign ? icon(sign) : '') +
  '<span>' +
  label +
  '</span>' +
  right +
  '</button>';
export const glyph = (id: string, label: string, sign: SymbolName) =>
  '<button class="glyph" data-do="' +
  id +
  '" aria-label="' +
  label +
  '" title="' +
  label +
  '">' +
  icon(sign) +
  '</button>';
export const slider = (
  key: string,
  label: string,
  value: number,
  max: number,
  out: string,
  min = 0,
  step = 1,
) =>
  '<label class="slider"><span>' +
  label +
  '</span><output id="out-' +
  key +
  '">' +
  out +
  '</output><input aria-label="' +
  label +
  '" data-input="' +
  key +
  '" type="range" min="' +
  min +
  '" max="' +
  max +
  '" step="' +
  step +
  '" value="' +
  value +
  '"></label>';
const toggler = (id: string, label: string, sign: SymbolName, checked: boolean) =>
  '<button class="switch" data-do="' +
  id +
  '" aria-pressed="' +
  checked +
  '">' +
  icon(sign) +
  '<span>' +
  label +
  '</span><i></i></button>';
export const setText = (node: HTMLElement | null, copy: string) => {
  if (node && node.textContent !== copy) node.textContent = copy;
};
function attribute(el: Element, name: string, value: string) {
  if (el.getAttribute(name) !== value) el.setAttribute(name, value);
}
function infoButton(id: string, label: string, sign: SymbolName) {
  return button(id, label, sign, 'row', icon('right'));
}
const list = (arr: Part[]) =>
  arr
    .map(
      (id) =>
        '<button class="row" data-inspect="' +
        id +
        '"><span>' +
        names[id] +
        '</span>' +
        icon('right') +
        '</button>',
    )
    .join('');
export class Interface {
  panel: Panel = 'none';
  extra: Extra = 'none';
  selection: Part | null = null;
  readonly root: HTMLElement;
  private shape = '';
  private zoom = 1;
  private startFocus: HTMLElement | null = null;
  private buttons: HTMLButtonElement[];
  private needFocus = false;
  private target: Rect = { x: 0, y: 0, w: 0, h: 0 };
  private notice = 0;
  hasPhoto = false;
  constructor(
    readonly motion: Motion,
    readonly dom: StudioDom,
  ) {
    this.root = dom.get('panel');
    this.buttons = [...dom.root.querySelectorAll<HTMLButtonElement>('[data-lens]')];
  }
  dispose() {
    window.clearTimeout(this.notice);
  }
  private change(id: string, label: string) {
    setText(this.root.querySelector<HTMLElement>('[data-do="' + id + '"] span'), label);
  }
  get isSmall() {
    return matchMedia('(max-width:760px) and (orientation:portrait), (max-width:560px)').matches;
  }
  private heading(title: string, back = '') {
    return (
      '<div class="bar">' +
      (back ? glyph(back, back === 'tools' ? 'Studio tools' : 'All parts', 'left') : '') +
      '<h2 id="panel-title">' +
      title +
      '</h2>' +
      glyph('close', 'Close', 'close') +
      '</div>'
    );
  }
  private tools() {
    const m = this.motion;
    return (
      this.heading('Studio tools') +
      '<div class="scroll tools-layout">' +
      '<div class="presets">' +
      ['Front', 'Side', 'Top', 'Rear', 'Bottom'].map((x) => button(x.toLowerCase(), x)).join('') +
      '</div>' +
      '<div class="pair actions">' +
      button('fit', 'Fit view', 'fit') +
      button('reset', 'Reset', 'reset') +
      '</div>' +
      '<div class="group">' +
      infoButton('bench', 'Assembly table', 'expand') +
      infoButton('list', 'All parts', 'parts') +
      infoButton('quick', 'Quick tour · 24s', 'play') +
      toggler('markers', 'Markers', 'mark', m.options.markers) +
      toggler('orbit', 'Auto orbit', 'orbit', m.orbit) +
      '</div>' +
      '<div class="group">' +
      infoButton('explode', 'Exploded view', 'expand') +
      infoButton('viewer', 'Viewfinder', 'view') +
      (this.hasPhoto ? infoButton('photo', 'Last photo', 'view') : '') +
      infoButton('compare', 'Compare lenses', 'compare') +
      button('dissolve', m.hidden ? 'Restore' : 'Dissolve', 'dissolve', 'row') +
      '</div></div>'
    );
  }
  private parts() {
    const lens = this.motion.lens;
    const all = allParts(lens),
      from = all.findIndex((x) => x === 'adapter' || x === 'zoom' || x === 'barrel');
    return (
      this.heading('All parts', 'tools') +
      '<div class="scroll parts"><section><h3>EOS M6</h3>' +
      list(all.slice(0, from)) +
      '</section><section><h3>' +
      optics[lens].label +
      '</h3>' +
      list(all.slice(from)) +
      '</section></div>'
    );
  }
  private exploded() {
    const amount = Math.round(this.motion.p.split * 100);
    return (
      this.heading('Exploded view', 'tools') +
      '<div class="scroll assembly">' +
      '<p class="subnote">Separate the camera and optics along their working axes.</p>' +
      slider('separate', 'Separation', amount, 100, amount + '%') +
      button('assemble', 'Reassemble', undefined, 'solid wide') +
      button('bench', 'Assembly table', 'expand', 'wide') +
      '</div>'
    );
  }
  private description(part: Part) {
    const m = this.motion,
      lens = m.lens,
      o = m.options;
    const details = detail(part, lens, m.p);
    const control = (action: string, title: string, s?: SymbolName) =>
      button(action, title, s, 'solid wide');
    const turn = (key: string, label: string, value: string) =>
      '<div class="turn">' +
      glyph(key + '-back', 'Previous ' + label, 'minus') +
      '<output id="read-setting">' +
      value +
      '</output>' +
      glyph(key + '-forward', 'Next ' + label, 'plus') +
      '</div>';
    const action = () => {
      switch (part) {
        case 'base':
          return control('inspect-screw', 'Inspect base screws', 'expand');
        case 'battery':
          return (
            slider('interlock', 'Slide to open', 0, 100, 'Locked') +
            control('hatch', 'Open hatch') +
            '<div class="choices">' +
            button('cell', 'Eject battery') +
            button('card', 'Eject card') +
            '</div>'
          );
        case 'terminals':
          return control('remote', 'Open cover') + button('press-wifi', 'Press Wi-Fi', undefined, 'wide');
        case 'microphone':
          return control('audio', 'Open cover');
        case 'flash':
          return control('pop', 'Raise flash');
        case 'power':
          return control('power', 'Power off') + button('press-function', 'Press M-Fn', undefined, 'wide');
        case 'electronics':
          return control('circuit', 'Inspect components', 'parts');
        case 'release':
          return (
            control('unlock', 'Press release') + button('inspect-mount', 'Mount lens', undefined, 'wide')
          );
        case 'switches':
          return (
            control('af-switch', 'Manual focus') + button('limit', 'Limit distance', undefined, 'wide')
          );
        case 'controls':
          return (
            '<div class="choices pad">' +
            (['ae', 'af', 'record', 'info', 'wheel', 'set', 'menu', 'play'] as Keypad[])
              .map((k) => button('press-' + k, keyLabels[k]))
              .join('') +
            '</div>'
          );
        case 'shoe':
        case 'finder':
          return (
            (part === 'finder'
              ? slider('dioptre', 'Dioptre', m.p.dioptre, 44, Math.round(m.p.dioptre) + '°', -44)
              : '') + control('finder', o.finder ? 'Remove EVF' : 'Attach EVF', 'finder')
          );
        case 'hood':
        case 'barrel':
        case 'front':
          return control('hood', o.hood ? 'Remove hood' : 'Add hood', 'hood');
        case 'shutter':
          return (
            control('shutter', 'Press shutter', 'shutter') +
            button('photo', 'View photo', 'view', 'wide photo-action')
          );
        case 'dial':
          return turn('mode', 'mode', modeLabel(o.mode)) + control('rotate', 'Rotate dial', 'dial');
        case 'exposure':
          return turn('exposure', 'exposure', evLabel(o.ev));
        case 'lcd':
          return (
            slider('tilt', 'Tilt', o.tilt, 82, Math.round(o.tilt) + '°') +
            control('tilt', o.tilt > 3 ? 'Lower display' : 'Tilt display')
          );
        case 'scale':
        case 'focus':
          return (
            slider('focus', 'Manual focus', o.focus[lens] * 100, 100, distanceLabel(lens, o.focus[lens])) +
            control('turn-focus', 'Turn focus ring', 'dial')
          );
        case 'zoom':
          return (
            slider('focal', 'Focal length', o.focal, 45, o.focal + ' mm', 15) +
            control('lock', 'Retract lens')
          );
        case 'sensor':
          return control('shutter', 'Press shutter', 'shutter');
        case 'adapter':
          return (
            control('inspect-mount', m.mounted ? 'Detach lens' : 'Mount lens') +
            button('press-lensKey', 'Press EF catch', undefined, 'wide')
          );
        case 'mount':
          return control('inspect-mount', m.mounted ? 'Detach lens' : 'Mount lens');
        case 'grip':
        case 'body':
          return control('list', 'All parts', 'parts');
      }
    };
    return (
      this.heading(names[part], 'list') +
      '<div class="scroll details"><div class="loupe-wrap">' +
      '<div class="loupe"><canvas id="detail-image" tabindex="0" aria-label="Magnified ' +
      names[part] +
      '. Use the zoom buttons, scroll or pinch to adjust."></canvas></div>' +
      '<div class="loupe-tools">' +
      glyph('less', 'Reduce detail zoom', 'minus') +
      '<output id="loupe-reading">1×</output>' +
      glyph('more', 'Magnify detail', 'plus') +
      '</div></div>' +
      '<div class="metadata"><h3>' +
      (allParts(lens).indexOf(part) <= allParts(lens).indexOf('sensor') ? 'EOS M6' : optics[lens].name) +
      '</h3>' +
      '<dl>' +
      details.facts
        .map(([a, b], i) => '<div><dt>' + a + '</dt><dd id="fact-' + i + '">' + b + '</dd></div>')
        .join('') +
      '</dl>' +
      '<div class="operate">' +
      action() +
      '</div></div></div>'
    );
  }
  say(copy: string) {
    setText(this.dom.get('sr'), copy);
  }
  toast(copy: string) {
    const node = this.dom.get('toast');
    setText(node, copy);
    node.hidden = false;
    clearTimeout(this.notice);
    this.notice = window.setTimeout(() => (node.hidden = true), 1720);
  }
  open(mode: Panel, part: Part | null = null, focus = false) {
    if (this.panel === 'none')
      this.startFocus =
        this.dom.root.activeElement instanceof HTMLElement ? this.dom.root.activeElement : null;
    this.panel = mode;
    this.selection = part;
    this.zoom = 1;
    this.needFocus = focus;
    this.shape = '';
    this.root.hidden = false;
    this.root.setAttribute('role', 'region');
    this.root.setAttribute('aria-labelledby', 'panel-title');
    this.root.inert = false;
    this.motion.to({ gate: 1 }, times.panel);
    this.update();
  }
  close(focus = true) {
    const back = this.startFocus;
    if (this.panel !== 'none' && focus) {
      if (!back || back.hidden || !back.isConnected) this.dom.get('tools').focus({ preventScroll: true });
      else back.focus({ preventScroll: true });
    }
    this.panel = 'none';
    this.selection = null;
    this.root.inert = true;
    this.motion.to({ gate: 0 }, times.panel);
    this.startFocus = null;
    this.shape = '';
  }
  measure() {
    const r = this.root.getBoundingClientRect();
    this.target = { x: this.root.offsetLeft, y: this.root.offsetTop, w: r.width, h: r.height };
  }
  rect(safe: Rect): Rect {
    const p = this.motion.p.gate;
    if (!p) return safe;
    const phone = this.isSmall;
    const room = { ...safe };
    if (phone) room.h = Math.max(52, safe.h + (this.target.y - 9 - safe.y - safe.h) * p);
    else room.w = Math.max(60, safe.w + (this.target.x - 22 - safe.x - safe.w) * p);
    return room;
  }
  adjustZoom(delta: number) {
    this.zoom = clamp(this.zoom + delta, 1, 4);
    this.detailUi();
  }
  private detailUi() {
    const p = this.selection,
      m = this.motion;
    if (!p) return;
    setText(this.dom.get('loupe-reading'), +this.zoom.toFixed(1) + '×');
    const setDisabled = (key: string, value: boolean) => {
      const el = this.root.querySelector<HTMLButtonElement>('[data-do="' + key + '"]');
      if (el) el.disabled = value;
    };
    setDisabled('less', this.zoom <= 1);
    setDisabled('more', this.zoom >= 4);
    const o = m.options;
    if (p === 'finder') this.range('dioptre', m.p.dioptre, Math.round(m.p.dioptre) + '°');
    if (p === 'finder' || p === 'shoe') this.change('finder', o.finder ? 'Remove EVF' : 'Attach EVF');
    if (p === 'hood' || p === 'front' || p === 'barrel')
      this.change('hood', o.hood ? 'Remove hood' : 'Add hood');
    if (p === 'adapter') this.change('press-lensKey', o.ef ? 'Attach EF lens' : 'Release EF lens');
    if (p === 'adapter' || p === 'mount' || p === 'release')
      this.change('inspect-mount', m.mounted ? 'Detach lens' : 'Mount lens');
    if (p === 'dial' || p === 'exposure') {
      const txt = p === 'dial' ? modeLabel(o.mode) : evLabel(o.ev);
      setText(this.dom.get('fact-1'), txt);
      setText(this.dom.get('read-setting'), txt);
    }
    if (p === 'battery') {
      const unlocked = Math.min(1, Math.max(m.p.latch, m.p.door / 0.22));
      if (this.dom.root.activeElement !== this.root.querySelector('[data-input=interlock]'))
        this.range('interlock', 100 * unlocked, o.door ? 'Open' : unlocked > 0.05 ? 'Unlocking' : 'Locked');
      this.change('hatch', o.door ? 'Close hatch' : 'Open hatch');
      this.change('cell', o.cell ? 'Insert battery' : 'Eject battery');
      this.change('card', o.card ? 'Insert card' : 'Eject card');
    }
    if (p === 'microphone') this.change('audio', o.audio ? 'Close cover' : 'Open cover');
    if (p === 'terminals') this.change('remote', o.remote ? 'Close cover' : 'Open cover');
    if (p === 'flash') this.change('pop', o.flash ? 'Lower flash' : 'Raise flash');
    if (p === 'power') {
      this.change('power', o.power ? 'Power off' : 'Power on');
      setText(this.dom.get('fact-0'), o.power ? 'On' : 'Off');
    }
    if (p === 'shutter') this.root.querySelector<HTMLElement>('.photo-action')!.hidden = !this.hasPhoto;
    if (p === 'switches') {
      this.change('af-switch', o.af ? 'Manual focus' : 'Autofocus');
      this.change('limit', o.limiter ? 'Full range' : 'Limit distance');
      setText(this.dom.get('fact-0'), o.af ? 'AF' : 'MF');
      setText(this.dom.get('fact-1'), o.limiter ? '1.5 m – ∞' : 'Full');
    }
    if (p === 'electronics') this.change('circuit', 'Inspect board');
    if (p === 'lcd') {
      this.change('tilt', o.tilt > 3 ? 'Lower display' : 'Tilt display');
      this.range('tilt', o.tilt, Math.round(o.tilt) + '°');
    }
    if (p === 'focus' || p === 'scale')
      this.range('focus', o.focus[m.lens] * 100, distanceLabel(m.lens, o.focus[m.lens]));
    if (p === 'zoom') {
      this.change('lock', o.lock ? 'Extend lens' : 'Retract lens');
      this.range('focal', o.focal, o.focal + ' mm');
      const f = detail(p, m.lens, m.p).facts;
      setText(this.dom.get('fact-0'), f[0][1]);
      setText(this.dom.get('fact-1'), f[1][1]);
    }
  }
  private range(key: string, n: number, value: string) {
    const input = this.root.querySelector<HTMLInputElement>('[data-input="' + key + '"]');
    if (input && this.dom.root.activeElement !== input) input.value = String(n);
    setText(this.dom.get('out-' + key), value);
    if (input) attribute(input, 'aria-valuetext', value);
  }
  tech(): Frame['tech'] {
    if (this.panel !== 'part' || !this.selection) return;
    const m = this.motion;
    const desc = visibleSpan(this.selection, m.lens, m.p, this.zoom);
    const canvas = this.dom.get<HTMLCanvasElement>('detail-image');
    canvas.dataset.w = String(canvas.clientWidth);
    canvas.dataset.h = String(canvas.clientHeight);
    return { canvas, look: desc.crop, part: this.selection, span: desc.span };
  }
  update() {
    const m = this.motion,
      p = m.p;
    const stamp =
      this.panel +
      '/' +
      this.selection +
      '/' +
      (this.panel === 'part' || this.panel === 'list' ? m.lens : '');
    if (this.panel !== 'none' && this.shape !== stamp) {
      this.shape = stamp;
      this.root.dataset.panel = this.panel;
      this.root.innerHTML =
        this.panel === 'tools'
          ? this.tools()
          : this.panel === 'list'
            ? this.parts()
            : this.panel === 'explode'
              ? this.exploded()
              : this.description(this.selection!);
      this.measure();
      if (this.needFocus) {
        this.root.querySelector<HTMLElement>('[data-do="close"]')?.focus({ preventScroll: true });
        this.needFocus = false;
      }
    }
    if (!p.gate && this.panel === 'none') this.root.hidden = true;
    if (!this.root.hidden) {
      this.root.style.opacity = String(p.gate);
      this.root.style.translate = this.isSmall
        ? '0 ' + (1 - p.gate) * 16 + 'px'
        : (1 - p.gate) * 19 + 'px 0';
    }
    if (this.panel === 'part') this.detailUi();
    if (this.panel === 'explode')
      this.range('separate', Math.round(p.split * 100), Math.round(p.split * 100) + '%');
    if (this.panel === 'tools') {
      for (const k of ['markers', 'orbit']) {
        const node = this.root.querySelector('[data-do="' + k + '"]')!;
        attribute(node, 'aria-pressed', String(k === 'markers' ? m.options.markers : m.orbit));
      }
      this.change('dissolve', m.hidden ? 'Restore' : 'Dissolve');
    }
    const active = m.requested;
    for (const b of this.buttons) attribute(b, 'aria-pressed', String(b.dataset.lens === active));
    const label = m.mounted ? 'Detach lens' : 'Mount lens';
    setText(this.dom.get('mount'), label);
    const tour = m.touring ? 'Stop tour' : 'Play tour';
    const lead = this.dom.get('tour');
    if (lead.getAttribute('aria-label') !== tour) {
      lead.setAttribute('aria-label', tour);
      setText(this.dom.get('tour-text'), tour);
      lead.querySelector('path')!.setAttribute('d', m.touring ? symbols.stop : symbols.play);
      lead.classList.toggle('running', m.touring);
    }
    if (m.touring) lead.style.setProperty('--tour', m.progress * 360 + 'deg');
    const dirty =
      Math.abs(p.zoom - 1) > 0.022 ||
      Math.abs(p.panX) + Math.abs(p.panY) > 1 ||
      Math.abs(p.pitch - m.home.pitch) > 0.1 ||
      Math.abs(takeAngle(p.yaw, m.home.yaw) - p.yaw) > 0.1 ||
      Math.abs(takeAngle(p.roll, m.home.roll) - p.roll) > 0.1;
    this.dom.get('fit').hidden =
      !dirty || m.touring || this.panel !== 'none' || this.extra !== 'none' || m.hidden;
    attribute(
      this.dom.get('tools'),
      'aria-expanded',
      String(this.panel !== 'none' || this.extra !== 'none'),
    );
    this.dom.get('flash').style.opacity = String(m.reduced ? 0 : (p.flash > 0.9 ? 0.55 : 0.185) * p.press);
  }
}
