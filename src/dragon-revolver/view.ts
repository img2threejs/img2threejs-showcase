import styles from './view.css?inline';
import { BASE, GITHUB_SHOWCASE } from '../site-data';
import { dragonRevolver } from './exhibit';
import { VIEWS, type ViewId } from './framing';
import { PARTS } from './parts';
import type { PartId } from './model/weapon.js';

const markup = /* html */ `
  <div id="stage"></div>
  <p id="wait" role="status"><i aria-hidden="true"></i><span>Building the model. This takes a few seconds.</span></p>

  <a id="back" href="${BASE}"><span aria-hidden="true">&larr;</span> Back to Showcase</a>
  <button id="toggle" type="button" aria-expanded="false" aria-controls="panel" disabled>Parts &amp; notes</button>

  <aside id="panel" aria-label="Parts and notes" hidden>
    <h1>${dragonRevolver.title}</h1>
    <p>An invented fantasy prop. The head is the muzzle, the neck is the barrel shroud and the tail is the trigger guard.</p>
    <h2>Parts</h2>
    <ul id="parts">
      ${PARTS.map(({ id, label, note }) => `
        <li><button type="button" data-part="${id}" aria-pressed="false">
          <strong>${label}</strong><small>${note}</small><em></em>
        </button></li>`).join('')}
    </ul>
    <h2>How it was made</h2>
    <p>Everything here is procedural Three.js code. There is no imported mesh, texture file or reference photo.</p>
    <p>Claude Opus 5.6 made the concept, the formulas and the sample code. Ling-3.3-flash rewrote the model, materials, motion and fire modules from that sample code.</p>
    <p>This study was not made with the img2threejs pipeline.</p>
    <a href="${GITHUB_SHOWCASE}/tree/main/src/${dragonRevolver.id}" target="_blank" rel="noopener noreferrer">View the source</a>
  </aside>

  <div id="dock" role="group" aria-label="Dragon Revolver controls" inert>
    <label id="fire"><span>Fire</span><input id="heat" type="range" min="0" max="100" step="1"><output id="level" for="heat"></output></label>
    <div id="actions">
      <button id="open" type="button" class="main">Open cylinder</button>
      <button id="sequence" type="button" aria-pressed="false">Play sequence</button>
    </div>
    <div id="views" role="group" aria-label="Camera views">
      ${Object.entries(VIEWS).map(([id, { label }]) => `<button type="button" data-view="${id}">${label}</button>`).join('')}
    </div>
  </div>
`;

export interface ViewEvents {
  heat(value: number): void;
  open(value: boolean): void;
  sequence(on: boolean): void;
  look(view: ViewId): void;
  part(part: PartId | null): void;
}

/** The study's page. A shadow root keeps its controls apart from the gallery's styles. */
export class DragonView {
  readonly host = document.createElement('div');
  private readonly root = this.host.attachShadow({ mode: 'open' });
  private isOpen = false;
  private playing = false;
  private part: PartId | null = null;

  constructor(capture: boolean) {
    this.host.id = dragonRevolver.id;
    this.host.setAttribute('aria-busy', 'true');
    this.host.toggleAttribute('data-capture', capture);
    const sheet = document.createElement('style');
    sheet.textContent = styles;
    const template = document.createElement('template');
    template.innerHTML = markup;
    this.root.append(sheet, template.content);
  }

  get stage(): HTMLElement {
    return this.get('stage');
  }

  connect(events: ViewEvents, triangles: (part: PartId) => number): void {
    const heat = this.get<HTMLInputElement>('heat');
    heat.oninput = () => {
      this.setSequence(false);
      events.heat(heat.valueAsNumber / 100);
      this.showHeat(heat.valueAsNumber / 100);
    };
    this.get('open').onclick = () => {
      this.setSequence(false);
      this.showOpen(!this.isOpen);
      events.open(this.isOpen);
    };
    this.get('sequence').onclick = () => {
      this.setSequence(!this.playing);
      events.sequence(this.playing);
    };
    for (const button of this.root.querySelectorAll<HTMLButtonElement>('[data-view]')) {
      button.onclick = () => events.look(button.dataset.view as ViewId);
    }
    for (const button of this.root.querySelectorAll<HTMLButtonElement>('[data-part]')) {
      const id = button.dataset.part as PartId;
      button.querySelector('em')!.textContent = `${triangles(id).toLocaleString('en')} triangles`;
      button.onclick = () => {
        this.showPart(id === this.part ? null : id);
        events.part(this.part);
      };
    }
    const toggle = this.get<HTMLButtonElement>('toggle');
    toggle.onclick = () => this.showPanel(this.get('panel').hidden);
    toggle.disabled = false;
    this.root.addEventListener('keydown', (event) => {
      if ((event as KeyboardEvent).key !== 'Escape' || this.get('panel').hidden) return;
      this.showPanel(false);
      toggle.focus();
    });
  }

  ready(): void {
    this.get('wait').hidden = true;
    this.get('dock').inert = false;
    this.host.removeAttribute('aria-busy');
    this.host.dataset.ready = 'yes';
  }

  showHeat(heat: number): void {
    const percent = Math.round(heat * 100);
    this.get<HTMLInputElement>('heat').value = String(percent);
    this.get<HTMLOutputElement>('level').value = `${percent}%`;
  }

  showOpen(open: boolean): void {
    if (open === this.isOpen) return;
    this.isOpen = open;
    this.get('open').textContent = open ? 'Close cylinder' : 'Open cylinder';
  }

  /** Reflect a part picked on the model, and open the panel to name it. */
  showPart(part: PartId | null, reveal = false): void {
    this.part = part;
    for (const button of this.root.querySelectorAll<HTMLButtonElement>('[data-part]')) {
      const selected = button.dataset.part === part;
      button.setAttribute('aria-pressed', String(selected));
      if (selected && reveal) {
        this.showPanel(true);
        button.scrollIntoView({ block: 'nearest' });
      }
    }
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
    message.textContent = 'The 3D view could not start or stopped. It needs WebGL 2 and enough free graphics memory.';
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

  private setSequence(on: boolean): void {
    this.playing = on;
    const button = this.get('sequence');
    button.setAttribute('aria-pressed', String(on));
    button.textContent = on ? 'Stop sequence' : 'Play sequence';
  }

  private get<T extends HTMLElement = HTMLElement>(id: string): T {
    const node = this.root.getElementById(id);
    if (!node) throw new Error('Missing element: ' + id);
    return node as T;
  }
}
