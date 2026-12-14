import { Vector2 } from 'three';
import { type Part, type Lens, clamp } from './parts';
import type { Interface } from './interface';
import type { Exhibits } from './extras';
import { symbols } from './interface';
import type { Stage } from './stage';
import type { StudioDom } from './dom';
import type { Motion } from './motion';

export interface Controller {
  stage: Stage;
  ui: Interface;
  motion: Motion;
  extras: Exhibits;
  input: (stopOrbit?: boolean, resolve?: boolean) => void;
  request: () => void;
  action: (key: string, keyboard?: boolean) => void;
  part: (part: Part, keyboard?: boolean) => void;
  lens: (lens: Lens) => void;
  zoom: (factor: number, x?: number, y?: number, animate?: boolean) => void;
  pan: (x: number, y: number) => void;
  orbit: (x: number, y: number) => void;
  selectAt: (x: number, y: number) => void;
  range: (key: string, n: number) => void;
}
type Touch = {
  x: number;
  y: number;
  originX: number;
  originY: number;
  tap: boolean;
  pan: boolean;
  handle: Part | null;
  steps: number;
};
type Target = 'product' | 'detail' | 'match';
export function controls(app: Controller, signal: AbortSignal) {
  const { motion: m, stage, ui, extras } = app;
  const { canvas, dom } = stage;
  const room = dom.get('room');
  const contact = new Map<number, Touch>();
  let target: Target = 'product',
    element: HTMLElement | null = null,
    lastTouch = 0,
    lastTap = [0, 0];
  const drag = (node: HTMLElement): Target =>
    node.id === 'detail-image' ? 'detail' : node.hasAttribute('data-match') ? 'match' : 'product';
  const midpoint = () => {
    const [a, b] = [...contact.values()];
    return {
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
    };
  };
  const clear = (event: PointerEvent) => {
    const t = contact.get(event.pointerId);
    if (!t) return;
    const single = contact.size === 1;
    contact.delete(event.pointerId);
    if (event.type !== 'pointerup' || !t.tap || !single) return;
    const x = event.clientX,
      y = event.clientY;
    if (t.handle === 'shutter') return;
    if (t.handle === 'dial') {
      app.action('rotate');
      return;
    }
    if (t.handle === 'exposure') {
      app.action('exposure-forward');
      return;
    }
    if (target === 'detail') {
      ui.adjustZoom(0.5);
      app.request();
      return;
    }
    if (target === 'match') return;
    const now = performance.now();
    if (now - lastTouch < 320 && Math.hypot(lastTap[0] - x, lastTap[1] - y) < 18) {
      app.action('fit');
      lastTouch = 0;
      return;
    }
    lastTouch = now;
    lastTap = [x, y];
    app.selectAt(x, y);
  };
  room.addEventListener('pointerdown', (event) => {
    const el = event.target as HTMLElement;
    if (m.touring && !el.closest('#tour')) {
      app.input();
      app.request();
    }
    if (!el.matches('#scene,#detail-image,canvas[data-match]')) return;
    if (event.button !== 0 && event.button !== 1 && event.button !== 2) return;
    if (contact.size && el !== element) return;
    app.input();
    app.request();
    if (!contact.size) {
      target = drag(el);
      element = el;
    }
    if (contact.size >= 2) return;
    el.setPointerCapture(event.pointerId);
    if (target === 'product') m.stopView();
    const x = event.clientX,
      y = event.clientY;
    const pan = event.shiftKey || event.button !== 0;
    let handle: Part | null = null;
    if (!pan && target === 'product' && ui.selection && !contact.size) {
      const picked = stage.rig.pick(
        stage.camera,
        new Vector2((2 * x) / stage.width - 1, 1 - (2 * y) / stage.height),
      );
      if (picked === ui.selection) handle = picked;
      if (handle === 'shutter') app.action('shutter');
    }
    contact.set(event.pointerId, {
      x,
      y,
      originX: x,
      originY: y,
      pan,
      handle,
      steps: 0,
      tap: !pan && !contact.size,
    });
    if (contact.size > 1)
      for (const q of contact.values()) {
        q.tap = false;
        q.handle = null;
      }
  });
  room.addEventListener('pointermove', (event) => {
    const t = contact.get(event.pointerId);
    if (!t) return;
    const x = event.clientX,
      y = event.clientY;
    if (t.tap && Math.hypot(x - t.originX, y - t.originY) < 4) return;
    const dx = x - t.x,
      dy = y - t.y;
    t.tap = false;
    const start = contact.size >= 2 ? midpoint() : null;
    t.x = x;
    t.y = y;
    if (start) {
      const end = midpoint(),
        f = end.distance / start.distance;
      if (target === 'detail') ui.adjustZoom((f - 1) * 2.3);
      else if (target === 'match') extras.magnify(f);
      else {
        app.zoom(f, start.x, start.y, false);
        app.pan(end.x - start.x, end.y - start.y);
      }
    } else if (target === 'product') {
      if (t.pan || event.shiftKey) app.pan(dx, dy);
      else if (t.handle === 'focus')
        app.range('focus', m.options.focus[m.requested] * 100 + (dx - dy) * 0.53);
      else if (t.handle === 'zoom')
        app.range('focal', Math.round(clamp(m.options.focal + (dx - dy) * 0.25, 15, 45)));
      else if (t.handle === 'lcd') app.range('tilt', clamp(m.options.tilt + (dx - dy) * 0.57, 0, 82));
      else if (t.handle === 'dial' || t.handle === 'exposure') {
        const steps = Math.trunc((x - t.originX - (y - t.originY)) / 22);
        if (t.steps !== steps) {
          if (t.handle === 'dial') m.mode(steps - t.steps);
          else m.exposure(steps - t.steps);
          t.steps = steps;
        }
      } else if (event.pointerType === 'touch' && m.p.zoom > 1.76) app.pan(dx, dy);
      else app.orbit((-dx * 255) / stage.width, (dy * 156) / stage.height);
    } else if (target === 'match') extras.turn(-dx * 0.46, dy * 0.44);
    else ui.adjustZoom((dx - dy) * 0.008);
    app.request();
  });
  for (const key of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
    room.addEventListener(key, clear);
  window.addEventListener('blur', () => contact.clear(), { signal });
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  canvas.addEventListener('dblclick', (event) => {
    event.preventDefault();
    app.action('fit');
  });
  room.addEventListener(
    'wheel',
    (event) => {
      const el = event.target as Element;
      if (m.touring) {
        app.input();
        app.request();
      }
      if (!el.closest('#scene,#detail-image,canvas[data-match],.screen-frame')) return;
      event.preventDefault();
      app.input();
      const k = event.deltaMode === 1 ? 15 : event.deltaMode === 2 ? 250 : 1;
      const amount = clamp(-event.deltaY * k, -210, 210);
      if (el.id === 'detail-image') ui.adjustZoom(amount * 0.005);
      else if (extras.active) extras.magnify(Math.exp(amount * 0.00185));
      else {
        if ((event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY) * 1.6) && m.p.zoom > 1) {
          app.pan(-(event.deltaX || event.deltaY), event.shiftKey ? 0 : -event.deltaY);
        } else
          app.zoom(
            Math.exp(amount * (event.ctrlKey ? 0.0073 : 0.00184)),
            event.clientX,
            event.clientY,
            false,
          );
      }
      app.request();
    },
    { passive: false },
  );
  room.addEventListener('click', (event) => {
    const el = (event.target as HTMLElement).closest<HTMLButtonElement>('button');
    if (!el || el.disabled) return;
    const keyboard = event.detail === 0;
    const d = el.dataset;
    if (d.lens) app.lens(d.lens as Lens);
    else if (d.part || d.inspect) app.part((d.part || d.inspect) as Part, keyboard);
    else app.action(d.do ?? el.id, keyboard);
  });
  room.addEventListener('input', (event) => {
    const el = event.target as HTMLInputElement;
    if (el.dataset.input) app.range(el.dataset.input, Number(el.value));
  });
  room.addEventListener('change', (event) => {
    const el = event.target as HTMLSelectElement;
    if (el.dataset.compare) {
      app.input();
      extras.change(el.dataset.compare as 'A' | 'B', el.value as Lens);
      app.request();
    }
  });
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      const el = event.composedPath()[0];
      if (!(el instanceof Element) || (!room.contains(el) && el !== document.body && el !== dom.host))
        return;
      const k = event.key;
      const wasTour = m.touring;
      if (k.toLowerCase() === 't' && event.repeat) return;
      if (m.touring && k.toLowerCase() === 't' && !el.matches('input,select,textarea')) {
        event.preventDefault();
        app.action('tour', true);
        return;
      }
      if (m.touring && !(el.closest('#tour') && (k === 'Enter' || k === ' '))) {
        app.input();
        app.request();
        if (k === 'Escape') {
          event.preventDefault();
          return;
        }
      }
      if (k === 'Escape') {
        event.preventDefault();
        app.action(
          extras.active
            ? 'close-extra'
            : ui.panel !== 'none'
              ? 'close'
              : document.fullscreenElement || dom.host.classList.contains('zen')
                ? 'full'
                : 'fit',
          true,
        );
        return;
      }
      if (el.matches('input,select,textarea') || k === 'Tab') return;
      if (el.closest('button,a') && (k === 'Enter' || k === ' ')) return;
      const signs = {
        ArrowRight: [1, 0],
        ArrowLeft: [-1, 0],
        ArrowUp: [0, 1],
        ArrowDown: [0, -1],
      } as Record<string, number[]>;
      if (signs[k]) {
        event.preventDefault();
        app.input();
        const [x, y] = signs[k];
        if (el.id === 'detail-image') ui.adjustZoom((x + y) * 0.25);
        else if (ui.extra === 'compare') extras.turn(14 * x, 10 * y);
        else if (ui.extra === 'viewer')
          app.range('view-focus', 100 * (m.options.focus[m.requested] + (x + y) * 0.03));
        else if (event.shiftKey) app.pan(x * 34, -y * 34);
        else app.orbit(11 * x, 8 * y);
        app.request();
        return;
      }
      if (k === '+' || k === '=' || k === '-' || k === '_') {
        event.preventDefault();
        app.action(
          el.id === 'detail-image'
            ? k === '-' || k === '_'
              ? 'less'
              : 'more'
            : k === '-' || k === '_'
              ? 'minus'
              : 'plus',
          true,
        );
        return;
      }
      if (k === 'Enter' && el === canvas) {
        event.preventDefault();
        app.action('list', true);
        return;
      }
      if (k === ' ' && !wasTour) {
        event.preventDefault();
        app.action('mount', true);
        return;
      }
      if (['1', '2', '3'].includes(k)) {
        app.lens((['prime', 'kit', 'macro'] as Lens[])[Number(k) - 1]);
        return;
      }
      const shortcuts: Record<string, string> = {
        home: 'fit',
        '0': 'fit',
        f: 'full',
        r: 'reset',
        s: 'scan',
        t: 'tour',
        m: 'markers',
        i: 'list',
        o: 'orbit',
      };
      const action = shortcuts[k.toLowerCase()];
      if (action && !event.repeat) {
        event.preventDefault();
        app.action(action, true);
      }
    },
    { signal },
  );
  const fullscreenState = () => {
    const full = !!document.fullscreenElement || dom.host.classList.contains('zen');
    dom.get('full').setAttribute('aria-label', full ? 'Exit fullscreen' : 'Enter fullscreen');
    dom.get('full').title = full ? 'Exit fullscreen' : 'Fullscreen';
    dom
      .get('full')
      .querySelector('path')!
      .setAttribute('d', full ? symbols.exit : symbols.full);
  };
  document.addEventListener('fullscreenchange', fullscreenState, { signal });
  dom.host.addEventListener('studio-fullscreen', fullscreenState, { signal });
  fullscreenState();
}
export async function fullscreen(dom: StudioDom) {
  const zen = () => {
    dom.host.classList.toggle('zen');
    dom.host.dispatchEvent(new Event('studio-fullscreen'));
  };
  if (dom.host.classList.contains('zen')) {
    zen();
    return;
  }
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (document.fullscreenEnabled && dom.host.requestFullscreen) await dom.host.requestFullscreen();
    else zen();
  } catch {
    if (dom.host.isConnected && !document.fullscreenElement) zen();
  }
}
