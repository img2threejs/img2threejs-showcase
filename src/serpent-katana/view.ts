import styles from './view.css?inline';
import { BASE, GITHUB_SHOWCASE } from '../site-data';
import { serpentKatana } from './exhibit';
import { VIEWS, VIEW_IDS, type ViewId } from './framing';

const markup = /* html */ `
  <div id="stage"></div>
  <p id="wait" role="status"><i aria-hidden="true"></i><span>Building the sword. This can take half a minute.</span></p>

  <a id="back" href="${BASE}"><span aria-hidden="true">&larr;</span> Back to Showcase</a>
  <button id="toggle" type="button" aria-expanded="false" aria-controls="panel">Notes</button>

  <aside id="panel" aria-label="Notes" hidden>
    <h1>${serpentKatana.title}</h1>
    <p>A katana with an eye inside its blade. A small serpent winds round the steel; in the performance a great one wakes.</p>
    <h2>Controls</h2>
    <p>Drag to orbit, scroll or pinch to zoom, double-click to return. With a keyboard, focus the picture and use the arrow keys, plus, minus and 0.</p>
    <h2>How it was made</h2>
    <p>Everything here is procedural Three.js code. There is no imported mesh, texture file or reference photo. The sculpted head is computed ahead of time and loaded as data.</p>
    <p>Ling-3.3-flash rewrote the sword, serpent, materials, effects and motion modules from sample code.</p>
    <p>This study was not made with the img2threejs pipeline.</p>
    <a href="${GITHUB_SHOWCASE}/tree/main/src/${serpentKatana.id}" target="_blank" rel="noopener noreferrer">View the source</a>
  </aside>

  <div id="dock" role="group" aria-label="Serpent Katana controls" inert>
    <div id="actions">
      <button id="play" type="button" class="main">Play performance</button>
      <button id="serpent" type="button" aria-pressed="true">Small serpent: on</button>
    </div>
    <div id="views" role="group" aria-label="Views">
      ${VIEW_IDS.map((id) => `<button type="button" data-view="${id}" aria-pressed="${id === 'sword'}">${VIEWS[id].label}</button>`).join('')}
    </div>
    <p id="credit">${serpentKatana.generatedWith}</p>
  </div>
`;

export interface ViewEvents {
  play(): void;
  look(view: ViewId): void;
  serpent(on: boolean): void;
}

/** The study's page. A shadow root keeps its controls apart from the gallery's styles. */
export class SerpentView {
  readonly host = document.createElement('div');
  private readonly root = this.host.attachShadow({ mode: 'open' });
  private serpentOn = true;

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
    this.root.addEventListener('keydown', (event) => {
      if ((event as KeyboardEvent).key !== 'Escape' || this.get('panel').hidden) return;
      this.showPanel(false);
      toggle.focus();
    });
  }

  get stage(): HTMLElement {
    return this.get('stage');
  }

  connect(events: ViewEvents): void {
    this.get('play').onclick = () => {
      // While it runs the button stops it and goes back to the opening view.
      if (this.get('play').dataset.running) events.look('sword');
      else events.play();
    };
    const serpent = this.get('serpent');
    serpent.onclick = () => {
      this.serpentOn = !this.serpentOn;
      serpent.setAttribute('aria-pressed', String(this.serpentOn));
      serpent.textContent = `Small serpent: ${this.serpentOn ? 'on' : 'off'}`;
      events.serpent(this.serpentOn);
    };
    for (const button of this.root.querySelectorAll<HTMLButtonElement>('[data-view]')) {
      button.onclick = () => events.look(button.dataset.view as ViewId);
    }
  }

  /** Reflect what the stage is showing. */
  show(view: ViewId | 'film', ended: boolean): void {
    const running = view === 'film' && !ended;
    const play = this.get('play');
    play.textContent = running ? 'Stop performance' : view === 'film' ? 'Play again' : 'Play performance';
    if (running) play.dataset.running = 'yes';
    else delete play.dataset.running;
    for (const button of this.root.querySelectorAll<HTMLButtonElement>('[data-view]')) {
      button.setAttribute('aria-pressed', String(button.dataset.view === view));
    }
    this.host.dataset.view = view;
    this.host.toggleAttribute('data-ended', ended);
  }

  ready(): void {
    this.get('wait').hidden = true;
    this.get('dock').inert = false;
    this.host.removeAttribute('aria-busy');
    this.host.dataset.ready = 'yes';
  }

  fail(retry: () => void): void {
    this.host.removeAttribute('aria-busy');
    delete this.host.dataset.ready;
    this.get('dock').inert = true;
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
