import type { Stage } from './stage';
import type { Motion } from './motion';
import {
  type Transport,
  chapter,
  marks,
  assemblyLength,
  chapters,
  lastAssemblyShot,
} from './assembly-plan';
import { storyStops, titleAt, storyLength } from './story';
import { glyph, button, setText, icon } from './interface';
import { neutralPose } from './rig';
import { clamp, optics } from './parts';
import type { Rect } from './composition';

const clock = (t: number) => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
const control = (id: string, label: string, sign: Parameters<typeof glyph>[2]) =>
  glyph('seq-' + id, label, sign);
const recording =
  '<div class="scrub"><div class="cue">' +
  '<select id="chapter" aria-label="Jump to chapter"></select><output id="playhead"></output></div>' +
  '<input id="scrub" aria-label="Timeline" data-input="sequence" type="range" min="0" step=".01"></div>';
const timeline = (story: boolean) =>
  (story ? '' : control('reverse', 'Disassemble in reverse', 'reverse')) +
  control('run', story ? 'Pause tour' : 'Assemble', 'play') +
  recording +
  (story
    ? control('previous', 'Previous chapter', 'left') + control('next', 'Next chapter', 'right')
    : control('previous', 'Remove previous piece', 'left') +
      control('next', 'Install next piece', 'right') +
      control('parts', 'Find a component', 'parts') +
      control('exit', 'Leave assembly table', 'close'));
const commands =
  button('seq-loose', 'All loose', 'expand') +
  button('seq-complete', 'Assembled', 'view') +
  control('smaller', 'Zoom out on table', 'minus') +
  control('fit', 'Fit assembly table', 'fit') +
  control('larger', 'Zoom in on table', 'plus');
const inspector =
  '<div class="bar"><h2 id="component-title">Component</h2>' +
  control('dismiss', 'Close component', 'close') +
  '</div>' +
  '<div class="component-body"><div class="part-visual"><canvas id="component-image" tabindex="0" aria-label="Part preview. Drag or use arrow keys to rotate."></canvas>' +
  button('seq-seat', 'Socket', undefined, 'seat-view') +
  '<div class="part-scale">' +
  control('out', 'Reduce part', 'minus') +
  control('in', 'Magnify part', 'plus') +
  '</div></div>' +
  '<div class="component-controls"><input id="piece-filter" type="search" placeholder="Find a component" aria-label="Find a component" spellcheck="false">' +
  '<select id="piece-index" aria-label="Individual component"></select><small id="piece-status"></small>' +
  '<div class="fit-one">' +
  control('prev-part', 'Previous component', 'left') +
  button('seq-toggle', 'Install', undefined, 'solid') +
  control('next-part', 'Next component', 'right') +
  '</div></div></div>';

/** Controls common to the authored film and the manual parts table. The
 * inspector is never generated on the normal showroom path. */
export class Timeline {
  manual = false;
  private current = '';
  private panel: HTMLElement;
  private strip: HTMLElement;
  private commands: HTMLElement;
  private room: HTMLElement;
  private last = 0;
  private preview = { turn: -14, tilt: 11, zoom: 1 };
  private matches: number[] = [];
  private seat = false;
  private label: string;
  constructor(
    readonly stage: Stage,
    readonly m: Motion,
  ) {
    const { dom } = stage;
    this.panel = dom.get('component');
    this.strip = dom.get('sequence');
    this.commands = dom.get('table-commands');
    this.room = dom.get('room');
    this.label = stage.canvas.getAttribute('aria-label')!;
  }
  get active() {
    return this.manual || this.m.extended;
  }
  get moving() {
    return this.manual && this.player.moving;
  }
  get player(): Transport {
    return this.stage.bench.transport;
  }
  get inspecting() {
    return this.manual && !this.panel.hidden;
  }
  open(installed = false, filter = '') {
    this.manual = true;
    const t = this.stage.bench.start(this.m.requested, true, true, true);
    t.seek(installed ? assemblyLength : 0);
    this.setup('bench');
    if (filter) {
      this.browse(filter);
      this.seat = filter === 'Base screw';
    } else this.strip.querySelector<HTMLButtonElement>('[data-do=seq-run]')?.focus({ preventScroll: true });
    this.last = performance.now();
  }
  leave(focus = false) {
    this.manual = false;
    this.setup('');
    if (focus) this.stage.dom.get('tools').focus({ preventScroll: true });
  }
  private setup(mode: string) {
    if (mode === this.current) return;
    this.current = mode;
    this.strip.hidden = !mode;
    this.panel.hidden = true;
    this.commands.hidden = mode !== 'bench';
    this.stage.canvas.setAttribute(
      'aria-label',
      mode === 'bench'
        ? '3D assembly table. Select a piece, press Enter for the directory or use Space to assemble.'
        : this.label,
    );
    if (!mode) {
      delete this.room.dataset.work;
      this.room.removeAttribute('data-table');
      this.strip.replaceChildren();
      this.commands.replaceChildren();
      this.panel.replaceChildren();
      return;
    }
    this.room.dataset.work = mode;
    const story = mode === 'story';
    this.strip.innerHTML = timeline(story);
    const jump = this.get<HTMLSelectElement>('chapter');
    for (const t of story ? storyStops : marks.slice(0, -1)) {
      jump.add(new Option(story ? titleAt(t) : chapter(t), String(t)));
    }
    this.get<HTMLInputElement>('scrub').max = String(story ? storyLength : assemblyLength);
    if (!story) {
      this.commands.innerHTML = commands;
      this.panel.innerHTML = inspector;
    }
  }
  private get<T extends HTMLElement = HTMLElement>(key: string) {
    return this.stage.dom.get<T>(key);
  }
  private show(i: number) {
    const t = this.player;
    t.direction = 0;
    t.selected = i;
    this.panel.querySelector<HTMLButtonElement>('[data-do=seq-toggle]')!.disabled = i < 0;
    this.preview = { turn: -14, tilt: 11, zoom: 1 };
    this.seat = t.focus?.support !== undefined && t.time >= lastAssemblyShot;
    this.get<HTMLSelectElement>('piece-index').value = String(i);
    setText(this.get('component-title'), i < 0 ? 'No matches' : t.focus.article.name);
    this.panel.hidden = false;
  }
  filter(value: string) {
    const select = this.get<HTMLSelectElement>('piece-index'),
      t = this.player;
    const term = value.trim().toLowerCase();
    const options = document.createDocumentFragment();
    this.matches = [];
    for (const q of t.plan) {
      const label =
        (q.component.assembly === 'camera' ? 'Body' : optics[q.component.assembly].label) +
        ' · ' +
        q.article.name;
      if (!label.toLowerCase().includes(term)) continue;
      this.matches.push(q.index);
      options.append(new Option(label, String(q.index)));
    }
    select.replaceChildren(options);
    select.disabled = this.matches.length === 0;
    this.show(this.matches[0] ?? -1);
  }
  browse(key = '') {
    const search = this.get<HTMLInputElement>('piece-filter');
    const selected = this.player.selected;
    search.value = key;
    this.filter(key);
    if (!key && selected !== -1) this.show(selected);
  }
  pick(x: number, y: number) {
    const index = this.stage.bench.pick(x, y);
    if (index < 0) {
      this.player.selected = -1;
      this.panel.hidden = true;
    } else {
      if (!this.matches.includes(index) || this.panel.hidden) this.browse();
      this.show(index);
    }
  }
  select(i: number) {
    if (this.matches.includes(i)) this.show(i);
  }
  turn(x: number, y: number) {
    this.preview.turn += x;
    this.preview.tilt = clamp(this.preview.tilt + y, -88, 88);
  }
  scale(factor: number) {
    this.preview.zoom = clamp(this.preview.zoom * factor, 0.53, 6);
  }
  pan(x: number, y: number) {
    const t = this.player;
    const { w, h } = this.rect();
    t.panX = clamp(t.panX + x, -w * t.zoom * 0.62, w * t.zoom * 0.62);
    t.panY = clamp(t.panY + y, -h * t.zoom * 0.62, h * t.zoom * 0.62);
  }
  zoom(factor: number, x?: number, y?: number) {
    const t = this.player;
    const box = this.rect(),
      before = t.zoom;
    t.zoom = clamp(before * factor, 0.64, 24);
    const dx = x === undefined ? 0 : x - box.x - box.w * 0.5,
      dy = y === undefined ? 0 : y - box.y - box.h * 0.5;
    this.pan((t.panX - dx) * (t.zoom / before - 1), (t.panY - dy) * (t.zoom / before - 1));
    if (t.zoom <= 1) t.panX = t.panY = 0;
  }
  rotate(x: number, y: number) {
    const t = this.player;
    if (!t.count || t.zoom > 1.45) this.pan((-x * this.stage.width) / 255, (y * this.stage.height) / 156);
    else {
      t.yaw += x;
      t.pitch = clamp(t.pitch + y, -96, 72);
    }
  }
  stop() {
    if (this.manual) this.player.direction = 0;
  }
  seek(t: number) {
    if (this.manual) this.player.seek(t);
    else if (this.m.extended) this.m.seek(t);
  }
  action(key: string, keyboard = false) {
    if (!this.active) return;
    if (!this.manual) {
      const m = this.m;
      m.now(performance.now());
      if (key === 'run') m.pause();
      if (key === 'previous') m.seek([...storyStops].reverse().find((t) => t < m.elapsed - 0.34) ?? 0);
      if (key === 'next') m.seek(storyStops.find((t) => t > m.elapsed + 0.1) ?? storyLength - 0.2);
      return;
    }
    const t = this.player;
    this.last = performance.now();
    switch (key) {
      case 'exit':
        this.leave(true);
        break;
      case 'loose':
      case 'complete':
        t.seek(key === 'loose' ? 0 : assemblyLength);
        t.resetView();
        break;
      case 'run':
      case 'reverse':
        t.play(key === 'run' ? 1 : -1);
        break;
      case 'previous':
      case 'next':
        t.direction = 0;
        t.step(key === 'previous' ? -1 : 1, this.m.reduced);
        if (t.selected >= 0) {
          const index = t.selected;
          if (this.panel.hidden || !this.matches.includes(index)) this.browse();
          this.show(index);
        }
        break;
      case 'parts':
        this.browse();
        if (keyboard) this.get('piece-filter').focus({ preventScroll: true });
        break;
      case 'prev-part':
      case 'next-part': {
        const n = this.matches.length;
        if (n)
          this.show(
            this.matches[(this.matches.indexOf(t.selected) + (key === 'prev-part' ? -1 : 1) + n) % n],
          );
        break;
      }
      case 'seat':
        this.seat = !this.seat;
        this.preview = { turn: -14, tilt: 11, zoom: 1 };
        break;
      case 'in':
      case 'out':
        this.scale(key === 'in' ? 1.3 : 1 / 1.3);
        break;
      case 'toggle':
        if (t.focus) t.toggle(t.selected, this.m.reduced);
        break;
      case 'dismiss':
        this.panel.hidden = true;
        t.selected = -1;
        if (keyboard)
          this.strip
            .querySelector<HTMLButtonElement>('[data-do=seq-parts]')
            ?.focus({ preventScroll: true });
        break;
      case 'fit':
        t.resetView();
        break;
      case 'smaller':
      case 'larger':
        this.zoom(key === 'larger' ? 1.45 : 1 / 1.45);
        break;
    }
  }
  rect(): Rect {
    const { width: w } = this.stage;
    const gap = Math.min(49, w * 0.048);
    const x = gap,
      top = this.room.querySelector('header')!.getBoundingClientRect().bottom;
    const y =
      (this.manual ? Math.max(top, this.commands.getBoundingClientRect().bottom) : top) + gap * 0.64;
    let bottom = this.strip.getBoundingClientRect().top - gap * 0.54;
    let right = w - gap;
    if (this.inspecting) {
      const p = this.panel.getBoundingClientRect();
      if (p.width > w * 0.62) bottom = Math.min(bottom, p.top - 9);
      else right = Math.min(right, p.left - 11);
    }
    return { x, y, w: Math.max(60, right - x), h: Math.max(60, bottom - y) };
  }
  private updateStrip() {
    const story = this.m.extended,
      t = story ? this.m.elapsed : this.player.time;
    const paused = story ? this.m.paused : !this.player.direction;
    const stamps = story ? storyStops : marks.slice(0, -1);
    const jump = this.get<HTMLSelectElement>('chapter');
    const current = stamps.filter((s) => s <= t).length - 1;
    if (jump.selectedIndex !== current) jump.selectedIndex = current;
    const seek = this.get<HTMLInputElement>('scrub');
    seek.value = String(t);
    const label = story
      ? clock(t) + ' / ' + clock(storyLength)
      : this.player.count + ' / ' + this.player.plan.length;
    setText(this.get('playhead'), label);
    const running = this.strip.querySelector<HTMLButtonElement>('[data-do=seq-run]')!;
    const active = story ? !paused : this.player.direction > 0;
    const name = active ? 'Pause' : story ? 'Resume tour' : 'Assemble';
    if (running.title !== name) {
      running.setAttribute('aria-label', name);
      running.title = name;
      running.innerHTML = icon(active ? 'pause' : 'play');
    }
    if (!story) {
      const rev = this.strip.querySelector<HTMLButtonElement>('[data-do=seq-reverse]')!;
      if (rev.getAttribute('aria-pressed') !== String(this.player.direction < 0)) {
        rev.setAttribute('aria-pressed', String(this.player.direction < 0));
        rev.innerHTML = icon(this.player.direction < 0 ? 'pause' : 'reverse');
        rev.setAttribute(
          'aria-label',
          this.player.direction < 0 ? 'Pause reverse' : 'Disassemble in reverse',
        );
      }
    }
  }
  private inspect() {
    const { stage: s, player: t } = this;
    const canvas = this.get<HTMLCanvasElement>('component-image');
    const btn = this.panel.querySelector<HTMLButtonElement>('[data-do=seq-toggle]')!;
    btn.disabled = !t.focus;
    const toggle = this.panel.querySelector<HTMLButtonElement>('.seat-view')!;
    toggle.hidden = !s.bench.fixtures[t.selected]?.item.screw;
    setText(toggle.querySelector('span'), this.seat ? 'View screw' : 'View socket');
    if (!t.focus) {
      canvas.width = canvas.width;
      setText(this.get('piece-status'), 'Try another component name');
      return;
    }
    const f = t.fraction(t.selected);
    setText(
      this.get('piece-status'),
      chapters[t.focus.phase] + ' · ' + (f <= 0 ? 'On table' : f >= 1 ? 'Installed' : 'Moving'),
    );
    setText(btn.querySelector('span'), f >= 0.5 ? 'Remove' : 'Install');
    canvas.dataset.w = String(canvas.clientWidth);
    canvas.dataset.h = String(canvas.clientHeight);
    const { turn, tilt, zoom } = this.preview;
    s.mini(canvas, () =>
      s.bench.inspect(s.renderer, canvas.width, canvas.height, turn, tilt, zoom, this.seat),
    );
  }
  draw() {
    const { stage: s, m } = this;
    if (!this.active) {
      this.setup('');
      return false;
    }
    this.setup(this.manual ? 'bench' : 'story');
    const onTable = this.manual || m.elapsed < lastAssemblyShot;
    this.room.toggleAttribute('data-table', onTable);
    if (!onTable) {
      this.updateStrip();
      return false;
    }
    const bench = s.bench;
    if (this.manual) {
      const now = performance.now();
      this.player.frame(clamp(now - this.last, 0, 125));
      this.last = now;
      s.rig.arrange(m.requested, { ...neutralPose(), mount: 1, hood: 1 });
    } else {
      const t = bench.start(m.lens, m.options.hood, m.options.finder);
      const sec = m.elapsed;
      t.seek(m.reduced ? marks.filter((v) => v <= sec + 0.68).slice(-1)[0] : sec);
      s.rig.arrange(m.lens, m.p);
    }
    this.updateStrip();
    s.canvas.style.opacity = '1';
    bench.update(s.width, s.height, this.rect(), !this.manual, this.inspecting && this.seat);
    if (this.inspecting) this.inspect();
    bench.surface.draw(s.renderer);
    return true;
  }
}
