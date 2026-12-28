import styles from './view.css?inline';
import { BASE, GITHUB_SHOWCASE } from '../site-data';
import { serpentKatana } from './exhibit';
import { VIEWS, VIEW_IDS, type ViewId } from './framing';
import type { ModelCounts } from './metrics';
import { DURATION } from './playback';

/** The approved movie's closing caption: it fades in over 0.7 s from the sixteenth second. */
const CAPTION = { from: 16, fade: 0.7 };

const stamp = (seconds: number) => `0:${String(Math.floor(seconds)).padStart(2, '0')}`;
const whole = (count: number) => count.toLocaleString('en-US');
const short = (count: number) => (count >= 1e6 ? `${(count / 1e6).toFixed(2)}M`
  : count >= 1e3 ? `${(count / 1e3).toFixed(1)}k` : String(count));

// Short landscape screens show the short wording, so that the controls keep to one row.
const words = (long: string, short: string) => `<span class="long">${long}</span><span class="short">${short}</span>`;
const WATCH = 'Watch<span class="long"> full animation</span>';
const PREPARING = words('Preparing the shot…', 'Wait…');

/**
 * How soon and how near a second press is still a double: a finger strays up to half a 44 px button, anything else
 * hardly. So a quick second touch that near is taken for a double tap even if it was meant for another button.
 */
const DOUBLE_PRESS = { ms: 500, touch: 22, precise: 5 };

/** What cannot be used until the model is built. Back is not among them. */
const BUILT_ONLY = '#play, #views, #serpent, #toggle, #transport';

const markup = /* html */ `
  <div id="stage"></div>
  <p id="wait" role="status"><i aria-hidden="true"></i><span>Building the sword. This can take half a minute.</span></p>

  <p id="caption" aria-hidden="true"><b>Ling-3.3-flash</b><span>img2threejs</span></p>

  <div id="dock" role="group" aria-label="Serpent Katana controls">
    <div id="explorebar">
      <a id="back" href="${BASE}" aria-label="Back to Showcase"><span><span aria-hidden="true">&larr;</span>${words(' Back to Showcase', ' Back')}</span></a>
      <button id="play" type="button" class="main" inert><span aria-hidden="true">&#9654;</span> <span id="playtext">${WATCH}</span></button>
      <div id="views" role="group" aria-label="Views" inert>
        ${VIEW_IDS.map((id) => `<button type="button" data-view="${id}" aria-pressed="${id === 'sword'}">${VIEWS[id].label}</button>`).join('')}
      </div>
      <button id="serpent" type="button" aria-pressed="true" inert><span>${words('Small serpent', 'Serpent')}: <span id="serpentstate">on</span></span></button>
      <button id="toggle" type="button" aria-expanded="false" aria-controls="panel" inert>Specs</button>
    </div>
    <div id="transport" inert>
      <button id="pause" type="button">Pause</button>
      <button id="replay" type="button">Replay</button>
      <div id="timeline">
        <progress id="progress" max="${DURATION}" value="0" aria-label="Elapsed time"></progress>
        <span id="time">${stamp(0)} / ${stamp(DURATION)}</span>
      </div>
      <button id="explore" type="button">Explore</button>
    </div>
    <p id="credit">${serpentKatana.generatedWith}</p>
  </div>

  <aside id="panel" aria-label="Specs and notes" hidden>
    <h1>${serpentKatana.title}</h1>
    <p>A katana with an eye inside its blade. A small serpent winds round the steel; in the performance a great one wakes.</p>
    <ul id="profile" aria-label="Model profile">
      <li>Procedural Three.js</li><li>${serpentKatana.subjectClass}</li><li>${serpentKatana.status}</li>
    </ul>
    <h2>Model metrics</h2>
    <dl id="metrics"></dl>
    <p class="note">Counted from the model as built in your browser: every mesh and every instance, hidden ones included.
      Image textures are pictures bound to a material. The backdrop and the eye inside the blade are not counted.
      A single frame draws a different number, because shadows are drawn again and not every part is on show.</p>
    <h2>Model parts</h2>
    <ul id="parts"></ul>
    <h2>Controls</h2>
    <p>Drag to orbit, scroll or pinch to zoom, double-click to return. With a keyboard, focus the picture and use the arrow keys, plus, minus and 0.</p>
    <p>While you watch the animation the film camera leads and Escape returns to exploring. Space pauses and resumes with the picture or Pause focused; on Replay or Explore it presses that button.</p>
    <h2>How it was made</h2>
    <p>Everything here is procedural Three.js code. There is no imported mesh, texture file or reference photo. The sculpted head is computed ahead of time and loaded as data.</p>
    <p>Ling-3.3-flash rewrote the sword, serpent, materials, effects and motion modules from sample code.</p>
    <p>This study was not made with the img2threejs pipeline.</p>
    <a href="${GITHUB_SHOWCASE}/tree/main/src/${serpentKatana.id}" target="_blank" rel="noopener noreferrer">View the source</a>
  </aside>
`;

export interface ViewEvents {
  play(): void;
  look(view: ViewId): void;
  serpent(on: boolean): void;
  pause(): void;
  resume(): void;
}

/** The study's page. A shadow root keeps its controls apart from the gallery's styles. */
export class SerpentView {
  readonly host = document.createElement('div');
  private readonly root = this.host.attachShadow({ mode: 'open' });
  private serpentOn = true;
  private watching = false;
  private paused = false;
  private events?: ViewEvents;
  /** The last control pressed with a pointer, and where. */
  private pressed?: { control: Element; x: number; y: number; at: number };
  /** What is pressing, from its pointerdown until its click: some browsers give the click no type, or the wrong one. */
  private pointer?: string;

  constructor(capture: boolean) {
    this.host.id = serpentKatana.id;
    this.host.setAttribute('aria-busy', 'true');
    this.host.toggleAttribute('data-capture', capture);
    const sheet = document.createElement('style');
    sheet.textContent = styles;
    const template = document.createElement('template');
    template.innerHTML = markup;
    this.root.append(sheet, template.content);

    const toggle = this.get('toggle');
    toggle.onclick = () => this.showPanel(this.get('panel').hidden);
    this.root.addEventListener('keydown', (event) => this.key(event as KeyboardEvent));
    this.root.addEventListener('pointerdown', (event) => { this.pointer = (event as PointerEvent).pointerType; }, true);
    this.root.addEventListener('click', (event) => this.press(event as MouseEvent), true);
  }

  get stage(): HTMLElement {
    return this.get('stage');
  }

  connect(events: ViewEvents): void {
    this.events = events;
    this.get('play').onclick = () => events.play();
    this.get('replay').onclick = () => events.play();
    this.get('explore').onclick = () => events.look('sword');
    this.get('pause').onclick = () => (this.paused ? events.resume() : events.pause());
    this.get('serpent').onclick = () => events.serpent(!this.serpentOn);
    for (const button of this.root.querySelectorAll<HTMLButtonElement>('[data-view]')) {
      button.onclick = () => events.look(button.dataset.view as ViewId);
    }
  }

  /** Reflect what the stage is showing. */
  show(view: ViewId | 'film', ended: boolean, paused: boolean, serpentOn: boolean): void {
    const watching = view === 'film';
    this.paused = paused;
    this.serpentOn = serpentOn;
    const serpent = this.get('serpent');
    serpent.setAttribute('aria-pressed', String(serpentOn));
    this.get('serpentstate').textContent = serpentOn ? 'on' : 'off';
    const pause = this.get<HTMLButtonElement>('pause');
    pause.textContent = paused ? 'Resume' : 'Pause';
    // Disabling a focused button drops the focus to the page, where Escape is not heard.
    if (ended && this.root.activeElement === pause) this.get('replay').focus({ preventScroll: true });
    pause.disabled = ended;
    this.get('replay').classList.toggle('main', ended);
    if (watching !== this.watching) {
      this.watching = watching;
      this.host.toggleAttribute('data-watching', watching);
      if (watching) {
        this.showPanel(false);
        this.preparing(false);
      } else this.time(0);
      // The button that was used is now out of sight: keep the keyboard on the controls.
      this.get(watching ? 'pause' : 'play').focus({ preventScroll: true });
    }
    for (const button of this.root.querySelectorAll<HTMLButtonElement>('[data-view]')) {
      button.setAttribute('aria-pressed', String(button.dataset.view === view));
    }
    this.host.dataset.view = view;
    this.host.toggleAttribute('data-ended', ended);
  }

  /** The shot will start after a moment in which the page cannot answer. */
  preparing(on = true): void {
    this.get('playtext').innerHTML = on ? PREPARING : WATCH;
  }

  /** How far into the shot the picture is. */
  time(clock: number): void {
    const seconds = Math.min(clock, DURATION);
    this.get<HTMLProgressElement>('progress').value = seconds;
    const text = `${stamp(seconds)} / ${stamp(DURATION)}`;
    const time = this.get('time');
    if (time.textContent !== text) time.textContent = text;
    this.get('caption').style.opacity = String(Math.min(1, Math.max(0, (clock - CAPTION.from) / CAPTION.fade)));
  }

  /** The model's numbers, counted by the stage from what it built. */
  specs(counts: ModelCounts): void {
    const facts = { Triangles: counts.triangles, 'Mesh nodes': counts.meshes, Materials: counts.materials, 'Image textures': counts.imageTextures };
    this.get('metrics').replaceChildren(...Object.entries(facts).map(([name, value]) => {
      const row = document.createElement('div');
      row.append(Object.assign(document.createElement('dt'), { textContent: name }),
        Object.assign(document.createElement('dd'), { textContent: whole(value) }));
      return row;
    }));
    this.get('parts').replaceChildren(...counts.parts.map((part) => {
      const item = document.createElement('li');
      item.append(Object.assign(document.createElement('b'), { textContent: part.name }),
        Object.assign(document.createElement('span'), { textContent: `${short(part.triangles)} triangles · ${whole(part.meshes)} meshes` }));
      return item;
    }));
  }

  ready(): void {
    this.get('wait').hidden = true;
    this.lock(false);
    this.host.removeAttribute('aria-busy');
    this.host.dataset.ready = 'yes';
  }

  fail(retry: () => void): void {
    this.host.removeAttribute('aria-busy');
    delete this.host.dataset.ready;
    this.lock(true);
    // Back is one of the exploring controls: show them, also when the shot was on.
    this.host.removeAttribute('data-watching');
    const wait = this.get('wait');
    wait.hidden = false;
    wait.className = 'error';
    wait.setAttribute('role', 'alert');
    const message = document.createElement('span');
    message.textContent = 'The 3D view could not start or stopped. It needs WebGL 2, enough free graphics memory and a working connection.';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'main';
    button.textContent = 'Try again';
    button.onclick = retry;
    wait.replaceChildren(message, button);
  }

  private key(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      if (!this.get('panel').hidden) {
        this.showPanel(false);
        this.get('toggle').focus();
      } else if (this.watching) this.events?.look('sword');
    } else if (event.key === ' ' && this.watching && !(event.target instanceof HTMLButtonElement)) {
      event.preventDefault();
      this.get('pause').click();
    }
  }

  private lock(locked: boolean): void {
    for (const node of this.root.querySelectorAll<HTMLElement>(BUILT_ONLY)) node.inert = locked;
  }

  // The two sets of controls trade places under the pointer, so the second half of a double
  // click would press whatever took the first one's place.
  private press(event: MouseEvent): void {
    const near = this.pointer === 'touch' ? DOUBLE_PRESS.touch : DOUBLE_PRESS.precise;
    this.pointer = undefined;
    const control = (event.target as Element).closest('button, a');
    // Keyboard and script clicks have no count and no place.
    if (!control || !event.detail) return;
    const last = this.pressed;
    if (last && event.timeStamp - last.at < DOUBLE_PRESS.ms
      && Math.hypot(event.clientX - last.x, event.clientY - last.y) < near
      && getComputedStyle(last.control).visibility === 'hidden') {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    this.pressed = { control, x: event.clientX, y: event.clientY, at: event.timeStamp };
  }

  private showPanel(show: boolean): void {
    this.get('panel').hidden = !show;
    this.get('toggle').setAttribute('aria-expanded', String(show));
  }

  private get<T extends HTMLElement = HTMLElement>(id: string): T {
    const node = this.root.getElementById(id);
    if (!node) throw new Error('Missing element: ' + id);
    return node as T;
  }
}
