import './style.css';
import { createEngine } from './engine';
import { createDirector } from './director';
import { createHud } from './hud';
import { STAGES } from './stages';

/**
 * The Life of a Silk Scarf: a camera-driven tour from a finished silk scarf back to the mulberry tree
 * and the egg. Every model, texture and effect is generated in code at load.
 *
 * `?capture` switches to deterministic frame stepping for video export: the page exposes
 * `window.__silk.frame(t)`, which renders tour time `t` exactly, HUD included.
 */
const params = new URLSearchParams(location.search);
const capture = params.has('capture');

const canvas = document.querySelector<HTMLCanvasElement>('#sj-canvas')!;
const hudRoot = document.querySelector<HTMLElement>('#sj-hud')!;
const loader = document.querySelector<HTMLElement>('#sj-loader')!;
const loaderFill = document.querySelector<HTMLElement>('#sj-loader-fill')!;
const loaderText = document.querySelector<HTMLElement>('#sj-loader-text')!;

const engine = createEngine(canvas, { pixelRatio: capture ? 1 : Math.min(window.devicePixelRatio, 1.6) });

function resize() {
  engine.setSize(window.innerWidth, window.innerHeight);
}
resize();
window.addEventListener('resize', resize);

async function start() {
  const director = await createDirector(engine, STAGES, (i) => {
    loaderFill.style.transform = `scaleX(${(i + 1) / STAGES.length})`;
    loaderText.textContent = `Spinning stage ${i + 1} of ${STAGES.length} · ${STAGES[i].short}`;
  });
  director.prewarm();
  const compose = () => director.setFilmOffset(window.innerWidth < 760 || window.innerHeight > window.innerWidth ? 0 : -4.2);
  compose();
  window.addEventListener('resize', compose);

  const hud = createHud(hudRoot, director, { capture });
  let t = params.has('t') ? Number(params.get('t')) || 0 : 0;
  let playing = !capture;
  let last = performance.now();
  const pointer = { x: 0, y: 0 };

  hud.onSeek = (v) => {
    t = Math.max(0, Math.min(director.duration - 0.01, v));
  };
  hud.onToggle = () => {
    if (t >= director.duration - 0.05) t = 0;
    playing = !playing;
  };

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space') {
      e.preventDefault();
      hud.onToggle();
    } else if (e.code === 'ArrowRight' || e.code === 'ArrowLeft') {
      const i = director.indexAt(t) + (e.code === 'ArrowRight' ? 1 : -1);
      const j = Math.max(0, Math.min(director.stages.length - 1, i));
      hud.onSeek(director.starts[j] + 1.2);
    }
  });
  window.addEventListener('pointermove', (e) => {
    pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
    pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
  });

  function frame(time: number, dt: number) {
    director.update(time, dt);
    hud.update(time, playing);
    engine.render();
  }

  loader.classList.add('is-done');

  if (capture) {
    (window as unknown as { __silk: unknown }).__silk = {
      duration: director.duration,
      starts: director.starts,
      frame(time: number, dt = 1 / 30) {
        frame(time, dt);
        return true;
      },
    };
    frame(0, 1 / 30);
  } else {
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (playing) {
        t += dt;
        if (t >= director.duration) {
          t = director.duration;
          playing = false;
        }
      }
      director.parallax.x += (pointer.x - director.parallax.x) * Math.min(1, dt * 2);
      director.parallax.y += (pointer.y - director.parallax.y) * Math.min(1, dt * 2);
      frame(t, dt);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
}

void start();
