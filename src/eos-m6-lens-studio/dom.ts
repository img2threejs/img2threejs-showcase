import controls from './assembly.css?inline';
import styles from './studio.css?inline';
import wordmark from './assets/wordmark.path?raw';
import { markup } from './markup';
import { lensStudio } from './exhibit';

/** One shadow tree per visit isolates native controls from the workbench theme. */
export class StudioDom {
  readonly host = document.createElement('div');
  readonly root = this.host.attachShadow({ mode: 'open' });

  constructor() {
    this.host.id = lensStudio.id;
    this.host.setAttribute('aria-busy', 'true');
    const sheet = document.createElement('style');
    sheet.textContent = styles + '\n' + controls;
    const template = document.createElement('template');
    template.innerHTML = markup;
    this.root.append(sheet, template.content);
    this.root.getElementById('wordmark')!.setAttribute('d', wordmark.trim());
  }

  get<T extends HTMLElement = HTMLElement>(id: string): T {
    const node = this.root.getElementById(id);
    if (!node) throw new Error('Missing studio element: ' + id);
    return node as T;
  }

  show() {
    this.get('wait').hidden = true;
    for (const el of this.root.querySelectorAll<HTMLElement>('[inert]')) {
      el.inert = false;
    }
    this.host.dataset.ready = 'yes';
    this.host.removeAttribute('aria-busy');
  }

  fail(retry: () => void) {
    this.host.removeAttribute('aria-busy');
    const status = this.get('wait');
    status.className = 'error';
    status.setAttribute('role', 'alert');
    const message = document.createElement('div');
    message.textContent =
      'Unable to open Lens Studio. Check your connection and that WebGL 2 is available.';
    const button = document.createElement('button');
    button.className = 'solid';
    button.textContent = 'Try again';
    button.onclick = retry;
    status.replaceChildren(message, button);
  }
}
