const $ = q => document.querySelector(q), $$ = q => [...document.querySelectorAll(q)];
const state = $('#viewer-state'), status = $('#viewer-status'), fallback = $('#viewer-fallback'), live = $('#live'), v = '?v=f3c99bf';
const skills = $$('[data-skill]'), names = Object.fromEntries(skills.map(b => [b.dataset.skill, b.lastChild.textContent]));
let viewer = null;

function showFallback() {
  if (!fallback.hidden) return;
  document.body.classList.remove('ready');
  $('#bar').hidden = true;
  state.hidden = false;
  status.textContent = 'The 3D viewer couldn’t start. Retry or return to the showcases.';
  fallback.querySelector('img').src = '../references/white-tiger-hammer.webp';
  fallback.hidden = false;
}

// Sound: short clips of real recordings, fetched only after the first press of an attack.
const sound = { on: true, ctx: null, gain: null, clips: new Map(), now: null };
const clip = id => {
  if (!sound.clips.has(id)) sound.clips.set(id, fetch(`sound/${id}.m4a${v}`).then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }).then(b => sound.ctx.decodeAudioData(b)).catch(() => { sound.clips.delete(id); return null; }));
  return sound.clips.get(id);
};
function hush(fade = .12) {
  if (!sound.now) return;
  const { source, gain } = sound.now, t = sound.ctx.currentTime;
  sound.now = null;
  gain.gain.setTargetAtTime(0, t, fade / 3);
  source.stop(t + fade * 2);
}
async function sing(id) {
  hush();
  if (!sound.on || !sound.ctx) return;
  const buffer = await clip(id), s = viewer.state();
  if (!buffer || s.id !== id || !sound.on) return;
  const at = viewer.elapsed();
  if (at >= buffer.duration) return;
  hush();
  const source = sound.ctx.createBufferSource(), gain = sound.ctx.createGain();
  source.buffer = buffer;
  source.connect(gain).connect(sound.gain);
  source.start(0, Math.max(0, at));
  sound.now = { source, gain, id };
}
function wakeSound() {
  if (!sound.ctx) {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    sound.ctx = new Audio();
    sound.gain = sound.ctx.createGain();
    sound.gain.gain.value = .85;
    sound.gain.connect(sound.ctx.destination);
  }
  if (sound.ctx.state !== 'running') sound.ctx.resume();
}

let asked = 0;
async function attack(id) {
  const turn = ++asked;
  if (sound.on) { wakeSound(); if (sound.ctx) clip(id); }
  const button = skills.find(b => b.dataset.skill === id), waiting = id === 'roar' && !viewer.state().spirit;
  if (waiting) { button.setAttribute('aria-busy', 'true'); live.textContent = 'Calling the white tiger…'; button.lastChild.textContent = 'Calling the tiger…'; }
  try {
    if (id === 'roar') await viewer.loadSpirit();
    if (turn === asked) await viewer.play(id);
  } catch {
    live.textContent = 'The white tiger could not be loaded. Try again.';
  } finally {
    if (waiting) { button.removeAttribute('aria-busy'); button.lastChild.textContent = names[id]; }
  }
}
function mark(id) {
  for (const b of skills) b.classList.toggle('playing', b.dataset.skill === id);
  live.textContent = id ? names[id] : '';
}

document.addEventListener('tiger-ready', ({ detail }) => {
  viewer = detail;
  state.hidden = true;
  document.body.classList.add('ready');
  $('#bar').hidden = $('#input-hint').hidden = false;
  for (const id of ['reset', 'sound', 'motion']) $('#' + id).disabled = false;
  $('#motion').setAttribute('aria-pressed', String(viewer.calm));
  if (location.hash.includes('test')) window.__tiger = Object.assign(viewer, { sound });
}, { once: true });
document.addEventListener('tiger-failed', showFallback);
document.addEventListener('tiger-play', ({ detail: id }) => { mark(id); sing(id); });
document.addEventListener('tiger-rest', () => { mark(null); hush(.5); });
document.addEventListener('visibilitychange', () => { if (document.hidden) hush(.05); });
document.addEventListener('tiger-back', ({ detail }) => { if (detail) sing(detail.id); });

for (const b of skills) {
  b.addEventListener('click', () => viewer && attack(b.dataset.skill));
  if (b.dataset.skill === 'roar') for (const e of ['pointerenter', 'focus']) b.addEventListener(e, () => viewer?.fetchSpirit(), { once: true });
}
$('#reset').addEventListener('click', () => { asked++; viewer.reset(); });
$('#sound').addEventListener('click', ({ currentTarget: b }) => {
  sound.on = !sound.on;
  b.setAttribute('aria-pressed', String(sound.on));
  b.title = sound.on ? 'Sound on' : 'Sound off';
  if (!sound.on) hush();
  else { wakeSound(); const s = viewer.state(); if (s.id) sing(s.id); }
});
$('#motion').addEventListener('click', ({ currentTarget: b }) => {
  viewer.calm = !viewer.calm;
  b.setAttribute('aria-pressed', String(viewer.calm));
});
$('#retry').addEventListener('click', () => location.reload());

const fullscreen = $('#fullscreen');
if (document.fullscreenEnabled && document.documentElement.requestFullscreen && document.exitFullscreen) {
  fullscreen.hidden = false;
  document.addEventListener('fullscreenchange', () => {
    const active = Boolean(document.fullscreenElement);
    fullscreen.setAttribute('aria-pressed', String(active));
    fullscreen.title = active ? 'Exit fullscreen' : 'Fullscreen';
  });
  fullscreen.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      live.textContent = 'Browser fullscreen is unavailable. The viewer still fills the page.';
    }
  });
}

const runtime = document.createElement('script');
runtime.src = `viewer.js${v}`;
runtime.addEventListener('error', showFallback, { once: true });
document.head.append(runtime);
