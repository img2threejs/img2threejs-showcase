import type { Director } from './director';
import { INTRO, OUTRO, TRANSITION } from './director';
import { seg, smooth } from './kit';

/** Every HUD animation is a pure function of tour time, so playback, seeking and frame capture agree. */

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

const roman = (n: number) => String(n).padStart(2, '0');

export interface Hud {
  update(t: number, playing: boolean): void;
  onSeek: (t: number) => void;
  onToggle: () => void;
}

export function createHud(root: HTMLElement, director: Director, opts: { capture: boolean }): Hud {
  const { stages, starts, duration } = director;
  const hud: Hud = { update: () => {}, onSeek: () => {}, onToggle: () => {} };

  // --- top: brand + chapter rail -----------------------------------------------------------------
  const top = el('header', 'sj-top');
  const brand = el('div', 'sj-brand');
  brand.append(el('span', 'sj-brand-mark', 'SILK'), el('span', 'sj-brand-sub', 'from scarf to seed'));
  const rail = el('nav', 'sj-rail');
  rail.setAttribute('aria-label', 'Chapters');
  const ticks = stages.map((s, i) => {
    const b = el('button', 'sj-tick');
    b.type = 'button';
    b.title = `${roman(i + 1)} · ${s.short}`;
    b.setAttribute('aria-label', `Chapter ${i + 1}: ${s.title}`);
    const fill = el('span', 'sj-tick-fill');
    b.append(fill, el('span', 'sj-tick-label', s.short));
    b.addEventListener('click', () => hud.onSeek(starts[i] + TRANSITION * 0.5));
    rail.append(b);
    return { b, fill };
  });
  top.append(brand, rail);

  // --- caption block -----------------------------------------------------------------------------
  const cap = el('section', 'sj-caption');
  const num = el('div', 'sj-num');
  const kicker = el('div', 'sj-kicker');
  const title = el('h2', 'sj-title');
  const line = el('p', 'sj-line');
  const facts = el('ul', 'sj-facts');
  cap.append(num, kicker, title, line, facts);

  const scale = el('div', 'sj-scale');
  const scaleBar = el('span', 'sj-scale-bar');
  const scaleText = el('span', 'sj-scale-text');
  scale.append(scaleBar, scaleText);

  // --- intro / outro cards -----------------------------------------------------------------------
  const intro = el('div', 'sj-card sj-intro');
  intro.append(
    el('div', 'sj-card-eyebrow', 'A cinematic journey in 20 stages'),
    el('div', 'sj-card-title', 'The Life of a Silk Scarf'),
    el('div', 'sj-card-sub', 'From finished cloth back through thread, cocoon and silkworm to the mulberry tree'),
  );
  const outro = el('div', 'sj-card sj-outro');
  outro.append(
    el('div', 'sj-card-eyebrow', 'Bombyx mori · Morus alba'),
    el('div', 'sj-card-title', '…and the cycle begins again'),
    el('div', 'sj-card-sub', 'One egg, one leaf, one filament: about a kilometre of silk in every cocoon'),
  );

  // --- controls ----------------------------------------------------------------------------------
  const ctrl = el('div', 'sj-controls');
  const prev = el('button', 'sj-btn', '‹');
  prev.setAttribute('aria-label', 'Previous chapter');
  const play = el('button', 'sj-btn sj-play', '❚❚');
  play.setAttribute('aria-label', 'Play or pause');
  const next = el('button', 'sj-btn', '›');
  next.setAttribute('aria-label', 'Next chapter');
  const clock = el('span', 'sj-clock');
  ctrl.append(prev, play, next, clock);
  const progress = el('div', 'sj-progress');
  const progressFill = el('div', 'sj-progress-fill');
  progress.append(progressFill);
  progress.addEventListener('click', (e) => {
    const r = progress.getBoundingClientRect();
    hud.onSeek(((e.clientX - r.left) / r.width) * duration);
  });

  let lastT = 0;
  prev.addEventListener('click', () => {
    const i = director.indexAt(lastT);
    const target = lastT - starts[i] > 2.5 ? i : Math.max(0, i - 1);
    hud.onSeek(starts[target] + TRANSITION * 0.5);
  });
  next.addEventListener('click', () => {
    const i = Math.min(stages.length - 1, director.indexAt(lastT) + 1);
    hud.onSeek(starts[i] + TRANSITION * 0.5);
  });
  play.addEventListener('click', () => hud.onToggle());

  root.append(top, cap, scale, intro, outro);
  if (!opts.capture) root.append(ctrl, progress);
  else root.classList.add('sj-capture');

  let shown = -1;
  const reveal = (node: HTMLElement, k: number, dy = 14) => {
    node.style.opacity = String(k);
    node.style.transform = `translateY(${(1 - k) * dy}px)`;
  };

  hud.update = (t, playing) => {
    lastT = t;
    const i = director.indexAt(t);
    const s = stages[i];
    if (shown !== i) {
      shown = i;
      num.textContent = `${roman(i + 1)} / ${roman(stages.length)}`;
      kicker.textContent = s.kicker;
      title.textContent = s.title;
      line.textContent = s.caption;
      facts.replaceChildren(...s.facts.map((f) => el('li', undefined, f)));
      scaleText.textContent = s.scale;
      root.style.setProperty('--sj-accent', s.palette.accent);
    }
    // text enters after the transition settles and leaves just before the next one
    const local = t - starts[i];
    const half = TRANSITION / 2;
    const isLast = i === stages.length - 1;
    const outAt = s.duration - half * 0.9 + (isLast ? OUTRO * 0.4 : 0);
    const k = (d: number) => smooth(seg(local, half * 0.55 + d, half * 0.55 + d + 0.7)) * (1 - smooth(seg(local, outAt - 0.5, outAt)));
    const introGate = 1 - smooth(seg(t, INTRO - 0.6, INTRO + 0.4));
    const gate = (v: number) => v * (1 - introGate);
    reveal(num, gate(k(0)));
    cap.style.setProperty('--sj-scrim', String(gate(k(0))));
    reveal(kicker, gate(k(0.08)));
    reveal(title, gate(k(0.16)), 22);
    reveal(line, gate(k(0.32)));
    Array.from(facts.children).forEach((li, j) => reveal(li as HTMLElement, gate(k(0.55 + j * 0.22)), 10));
    reveal(scale, gate(k(0.4)), 6);
    scaleBar.style.transform = `scaleX(${0.2 + 0.8 * gate(k(0.45))})`;

    const ik = smooth(seg(t, 0.3, 1.3)) * introGate;
    intro.style.opacity = String(ik);
    intro.style.transform = `scale(${1.04 - 0.04 * smooth(seg(t, 0, INTRO))})`;
    const ok = smooth(seg(t, duration - OUTRO + 0.6, duration - OUTRO + 1.8));
    outro.style.opacity = String(ok);
    outro.style.transform = `scale(${1 + 0.03 * (1 - ok)})`;

    ticks.forEach(({ b, fill }, j) => {
      const a = starts[j];
      const f = seg(t, a, a + stages[j].duration);
      fill.style.transform = `scaleX(${f})`;
      b.classList.toggle('is-active', j === i);
    });
    progressFill.style.transform = `scaleX(${t / duration})`;
    play.textContent = playing ? '❚❚' : '►';
    const mm = (v: number) => `${Math.floor(v / 60)}:${String(Math.floor(v % 60)).padStart(2, '0')}`;
    clock.textContent = `${mm(t)} / ${mm(duration)}`;
  };
  return hud;
}
