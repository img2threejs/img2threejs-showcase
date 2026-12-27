const probe = location.hash.includes('probe');
document.body.classList.toggle('probe', probe);

const state = document.querySelector('#viewer-state');
const status = document.querySelector('#viewer-status');
const fallback = document.querySelector('#viewer-fallback');
const runtime = document.createElement('script');
runtime.src = './viewer.js';

function showFallback() {
  if (probe || !state || state.hidden || !fallback.hidden) return;
  status.textContent = 'The 3D viewer couldn’t start. Retry or return to the showcases.';
  fallback.querySelector('img').src = '../references/phoenix-bow.webp';
  fallback.hidden = false;
}
runtime.addEventListener('error', showFallback, { once: true });
window.addEventListener('error', event => {
  if (event.filename === runtime.src) showFallback();
});
document.querySelector('#retry').addEventListener('click', () => location.reload());
document.addEventListener('phoenix-ready', () => {
  state.hidden = true;
  document.querySelector('#bar').hidden = false;
  document.querySelector('#input-hint').hidden = false;
  document.querySelector('#reset').disabled = false;
}, { once: true });

const fullscreen = document.querySelector('#fullscreen');
const fullscreenStatus = document.querySelector('#fullscreen-status');
if (document.fullscreenEnabled && document.documentElement.requestFullscreen && document.exitFullscreen) {
  fullscreen.hidden = false;
  document.addEventListener('fullscreenchange', () => {
    const active = Boolean(document.fullscreenElement);
    fullscreen.setAttribute('aria-pressed', String(active));
    fullscreen.title = active ? 'Exit fullscreen' : 'Fullscreen';
    fullscreenStatus.textContent = '';
  });
  fullscreen.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      fullscreenStatus.textContent = 'Browser fullscreen is unavailable. The viewer still fills the page.';
    }
  });
}

document.head.append(runtime);
