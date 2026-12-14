import { type Interface, type Extra, glyph, setText, slider } from './interface';
import { type Lens, optics, clamp, lenses } from './parts';
import { atFocal, distanceLabel, evLabel } from './catalogue';
import { Viewfinder } from './viewfinder';
import type { Stage } from './stage';

const select = (side: string, lens: Lens) =>
  '<select aria-label="Lens ' +
  side +
  '" data-compare="' +
  side +
  '">' +
  lenses
    .map(
      (x) =>
        '<option value="' + x + '" ' + (lens === x ? 'selected' : '') + '>' + optics[x].label + '</option>',
    )
    .join('') +
  '</select>';

export class Exhibits {
  readonly root: HTMLElement;
  private viewer?: Viewfinder;
  private photo?: HTMLCanvasElement;
  private caption = '';
  get hasPhoto() {
    return !!this.photo;
  }
  photograph() {
    const m = this.ui.motion,
      p = m.p,
      lens = m.lens;
    const { mm, wide } = atFocal(lens, p.focal),
      stop = Math.max(this.fStop(lens), wide);
    const chart = this.viewer ?? new Viewfinder(document.createElement('div'));
    this.photo = chart.expose(lens, p.focal, p.focus, stop, parseFloat(evLabel(p.ev)));
    this.caption = mm + ' mm   ·   f/' + Number(stop.toFixed(1)) + '   ·   ' + evLabel(p.ev);
    this.stage.lighting.display.setPhoto(this.photo);
    m.p.playback = 1;
    return this.photo;
  }
  save() {
    if (!this.photo) return;
    const link = document.createElement('a');
    link.download = 'EOS-M6-studio-simulation.jpg';
    link.href = this.photo.toDataURL('image/jpeg', 0.96);
    link.click();
  }
  private last = '';
  private compareKey = '';
  private pair: [Lens, Lens] = ['macro', 'kit'];
  private stop: Record<Lens, number> = { macro: 3.5, prime: 2, kit: 3.5 };
  private rotation = { yaw: -58, pitch: 15, roll: 0 };
  private zoom = 1;
  constructor(
    private ui: Interface,
    private stage: Stage,
  ) {
    this.root = stage.dom.get('extra');
  }
  get active() {
    return this.ui.extra !== 'none';
  }
  private section(i: number, lens: Lens) {
    return (
      '<section class="comparison">' +
      select(i === 0 ? 'A' : 'B', lens) +
      '<canvas tabindex="0" aria-label="Rotate both lenses. Drag or use the arrow keys." data-match="' +
      i +
      '"></canvas>' +
      '<h3 id="compare-name-' +
      i +
      '"></h3><dl id="compare-info-' +
      i +
      '"></dl></section>'
    );
  }
  private bar(name: string) {
    return (
      '<div class="bar"><h2 id="extra-title">' +
      name +
      '</h2>' +
      glyph('close-extra', 'Close', 'close') +
      '</div>'
    );
  }
  open(mode: Exclude<Extra, 'none'>, keyboard = false) {
    this.ui.extra = mode;
    this.last = '';
    this.compareKey = '';
    this.zoom = 1;
    const m = this.ui.motion;
    const lens = m.requested;
    this.root.hidden = false;
    this.root.dataset.show = mode;
    this.root.classList.remove('arrive');
    this.rotation = { yaw: -58, pitch: 15, roll: 0 };
    if (mode === 'photo' && this.photo) {
      this.root.innerHTML =
        this.bar('Simulated photo') +
        '<div id="saved-frame" class="screen-frame"></div><div class="photo-row">' +
        glyph('minus', 'Zoom out', 'minus') +
        glyph('plus', 'Zoom in', 'plus') +
        '<span id="settings"></span><button class="solid" data-do="save">Save JPEG</button></div>';
      this.stage.dom.get('saved-frame').append(this.photo);
      this.photo.setAttribute('aria-label', 'Simulated flower exposure');
      this.stage.dom.get('settings').textContent = this.caption;
    } else if (mode === 'compare') {
      this.pair = [lens, lens === 'kit' ? 'prime' : 'kit'];
      this.root.innerHTML =
        this.bar('Compare lenses') +
        '<div class="two-up">' +
        this.section(0, this.pair[0]) +
        this.section(1, this.pair[1]) +
        '</div>' +
        '<div class="scale-note">Same scale · Drag to rotate</div>';
    } else {
      this.root.innerHTML =
        this.bar('Viewfinder') +
        '<div class="screen-frame"><div class="sensor"><div id="flower"></div>' +
        '<div class="finder-grid"></div><button id="aim" aria-label="Focus on flower" title="Focus on flower" data-do="refocus"></button><span id="hud-name"></span><span id="hud"></span></div></div>' +
        '<div class="finder-controls">' +
        slider('view-focus', 'Manual focus', 38, 100, '') +
        slider('aperture', 'Aperture', 3.5, 22, '', 2, 0.1) +
        glyph('shutter', 'Press shutter', 'shutter') +
        '</div>';
      this.viewer = new Viewfinder(this.stage.dom.get('flower'));
    }
    this.stage.dom.get('room').dataset.exhibit = mode;
    this.stage.canvas.inert = true;
    this.root.classList.add('arrive');
    if (keyboard) this.root.querySelector('button')!.focus({ preventScroll: true });
    this.update();
  }
  close(restoreFocus = true) {
    if (!this.active) return;
    this.ui.extra = 'none';
    this.root.hidden = true;
    this.root.innerHTML = '';
    this.viewer = undefined;
    delete this.stage.dom.get('room').dataset.exhibit;
    this.stage.canvas.inert = false;
    if (restoreFocus) this.stage.dom.get('tools').focus({ preventScroll: true });
  }
  change(side: 'A' | 'B', which: Lens) {
    const a = side === 'A' ? 0 : 1,
      b = 1 - a;
    if (this.pair[b] === which) this.pair[b] = this.pair[a];
    this.pair[a] = which;
    this.compareKey = '';
    this.update();
  }
  dock(lens: Lens) {
    if (this.ui.extra === 'compare') this.change('A', lens);
    this.last = '';
  }
  lens() {
    return this.ui.motion.requested;
  }
  fStop(lens: Lens) {
    return this.stop[lens];
  }
  aperture(value: number) {
    const l = this.lens();
    this.stop[l] = clamp(value, atFocal(l, this.ui.motion.options.focal).wide, 22);
    this.last = '';
  }
  turn(x: number, y: number) {
    this.rotation.yaw += x;
    this.rotation.pitch = clamp(this.rotation.pitch + y, -82, 82);
    this.compareKey = '';
  }
  magnify(factor: number) {
    this.zoom = clamp(
      this.zoom * factor,
      this.ui.extra === 'compare' ? 0.82 : 1,
      this.ui.extra === 'photo' ? 5 : 2.5,
    );
    this.last = this.compareKey = '';
  }
  defaults() {
    this.stop = { macro: 3.5, prime: 2, kit: 3.5 };
    this.reset();
  }
  reset() {
    this.rotation = { yaw: -58, pitch: 15, roll: 0 };
    this.zoom = 1;
    this.last = this.compareKey = '';
  }
  update() {
    if (!this.active) return;
    const m = this.ui.motion,
      o = m.options;
    if (this.ui.extra === 'photo' && this.photo) {
      this.photo.style.transform = 'scale(' + this.zoom + ')';
      return;
    }
    if (this.ui.extra === 'viewer') {
      const l = this.lens();
      const focal = m.p.focal;
      const { wide, mm } = atFocal(l, focal);
      const focus = l === m.lens ? m.p.focus : o.focus[l];
      this.stop[l] = Math.max(wide, this.stop[l]);
      const stop = this.stop[l];
      const ev = parseFloat(evLabel(m.p.ev));
      const stamp = [l, mm, stop, focus, ev, this.zoom, this.viewer?.root.clientWidth].join('-');
      if (this.last === stamp) return;
      this.last = stamp;
      this.viewer?.update(l, focal, focus, stop, ev, this.zoom);
      const fmt = distanceLabel(l, focus),
        ap = 'f/' + Number(stop.toFixed(1));
      setText(this.stage.dom.get('hud-name'), mm + ' mm · ' + (l === 'macro' ? 'USM' : 'STM'));
      setText(this.stage.dom.get('hud'), 'MF   ' + fmt + '     ' + ap + '     ISO 100');
      setText(this.stage.dom.get('out-view-focus'), fmt);
      setText(this.stage.dom.get('out-aperture'), ap);
      const a = this.root.querySelector<HTMLInputElement>('[data-input=aperture]')!;
      a.min = String(wide);
      a.value = String(stop);
      a.setAttribute('aria-valuetext', ap);
      const b = this.root.querySelector<HTMLInputElement>('[data-input=view-focus]')!;
      b.value = String(focus * 100);
      b.setAttribute('aria-valuetext', fmt);
      this.stage.dom.get('aim').classList.toggle('sharp', Math.abs(focus - 0.38) < 0.055 + 0.008 * stop);
      return;
    }
    const stamp = [
      ...this.pair,
      o.hood,
      o.focal,
      ...Object.values(o.focus),
      this.root.offsetWidth,
      this.root.offsetHeight,
      this.zoom,
      this.rotation.yaw,
      this.rotation.pitch,
    ].join('-');
    if (stamp === this.compareKey) return;
    this.compareKey = stamp;
    this.pair.forEach((lens, i) => {
      const spec = optics[lens];
      const { mm, wide } = atFocal(lens, o.focal);
      const select = this.root.querySelectorAll('select')[i];
      select.value = lens;
      const canvas = this.root.querySelectorAll('canvas')[i];
      canvas.dataset.w = String(canvas.clientWidth);
      canvas.dataset.h = String(canvas.clientHeight);
      this.stage.thumbnail(
        canvas,
        lens,
        this.rotation,
        true,
        o.hood,
        this.zoom,
        o.focal,
        o.focus[lens],
        this.pair.includes('macro'),
      );
      const facts = [
        ['Focal length', mm + ' mm'],
        ['Max. aperture', 'f/' + wide],
        ['Length', spec.length + ' mm' + (lens === 'kit' ? ' stored' : '')],
        ['Mount', spec.adapter ? 'EF + 26 mm adapter' : 'EF-M'],
      ];
      const title = this.stage.dom.get('compare-name-' + i);
      if (title.textContent !== spec.name) title.textContent = spec.name;
      const specBox = this.stage.dom.get('compare-info-' + i);
      const key = facts.join('|');
      if (specBox.dataset.signature !== key) {
        specBox.dataset.signature = key;
        specBox.innerHTML = facts
          .map(([term, value]) => '<div><dt>' + term + '</dt><dd>' + value + '</dd></div>')
          .join('');
      }
    });
  }
}
