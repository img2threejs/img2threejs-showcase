const $ = q => document.querySelector(q), $$ = q => [...document.querySelectorAll(q)];
const state = $('#viewer-state'), status = $('#viewer-status'), fallback = $('#viewer-fallback'), live = $('#live'), v = '?v=1e8c35f';
const skills = $$('[data-skill]'), names = Object.fromEntries(skills.map(b => [b.dataset.skill, b.lastChild.textContent]));
const ultimate = skills.find(b => b.dataset.skill === 'roar'), small = ultimate.querySelector('small'), smallText = small.textContent;
let viewer = null, failed = false;

// The 3D view cannot start or was lost: nothing may go on behind the still picture.
function showFallback() {
  if (failed) return;
  failed = true;
  asked++;
  voice++;
  status.textContent = `The 3D viewer ${viewer ? 'stopped' : 'couldn’t start'}. Retry or return to the showcases.`;
  viewer = null;
  sound.now?.source.stop();
  sound.now = null;
  sound.ctx?.close();
  mark(null);
  document.body.classList.remove('ready');
  $('#bar').hidden = $('#input-hint').hidden = true;
  for (const b of $$('.toolbar button')) b.disabled = true;
  state.hidden = false;
  fallback.querySelector('img').src = '../references/white-tiger-hammer.webp';
  fallback.hidden = false;
}

// Sound: short clips of real recordings, fetched only after the first press of an attack.
const sound = { on: true, ctx: null, gain: null, clips: new Map(), now: null };
let asked = 0, voice = 0; // the latest attack asked for, and the latest sound: an older one that arrives late is dropped
const clip = id => {
  if (!sound.clips.has(id)) sound.clips.set(id, fetch(`sound/${id}.m4a${v}`).then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }).then(b => sound.ctx.decodeAudioData(b)).catch(() => { sound.clips.delete(id); return null; }));
  return sound.clips.get(id);
};
function hush(fade = .12) {
  voice++;
  if (!sound.now) return;
  const { source, gain } = sound.now, t = sound.ctx.currentTime;
  sound.now = null;
  gain.gain.setTargetAtTime(0, t, fade / 3);
  source.stop(t + fade * 2);
}
async function sing(id) {
  hush();
  const turn = voice;
  if (!sound.on || !sound.ctx || document.hidden) return;
  const buffer = await clip(id);
  // meanwhile the page may have been hidden, muted, reset or lost
  if (!buffer || turn !== voice || document.hidden || viewer.state().id !== id) return;
  const at = viewer.elapsed();
  if (at >= buffer.duration) return;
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

async function attack(id) {
  const turn = ++asked;
  if (sound.on) { wakeSound(); if (sound.ctx) clip(id); }
  const button = skills.find(b => b.dataset.skill === id), waiting = id === 'roar' && !viewer.state().spirit;
  if (id === 'roar') { button.classList.remove('failed'); small.textContent = smallText; button.lastChild.textContent = names.roar; }
  if (waiting) { button.setAttribute('aria-busy', 'true'); live.textContent = 'Calling the white tiger…'; button.lastChild.textContent = 'Calling the tiger…'; }
  try {
    if (id === 'roar') await viewer.loadSpirit();
    if (turn === asked) await viewer.play(id);
    if (waiting) button.lastChild.textContent = names.roar;
  } catch {
    if (failed) return;
    // the button itself says what went wrong and tries again
    button.classList.add('failed');
    small.textContent = 'The white tiger did not load';
    button.lastChild.textContent = 'Try again';
    live.textContent = 'The white tiger did not load. Press Try again.';
  } finally {
    if (waiting) button.removeAttribute('aria-busy');
  }
}
function mark(id) {
  for (const b of skills) b.classList.toggle('playing', b.dataset.skill === id);
  live.textContent = id ? names[id] : '';
}

document.addEventListener('tiger-ready', ({ detail }) => {
  if (failed) return;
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
document.addEventListener('tiger-back', ({ detail }) => { if (detail && sound.on && sound.ctx) { wakeSound(); sing(detail.id); } });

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
