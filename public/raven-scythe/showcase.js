const probe = location.hash.includes('probe');
document.body.classList.toggle('probe', probe);

const state = document.querySelector('#viewer-state');
const status = document.querySelector('#viewer-status');
const fallback = document.querySelector('#viewer-fallback');

function showFallback() {
  if (probe || !fallback.hidden) return;
  state.hidden = false;
  document.querySelector('#bar').hidden = true;
  document.querySelector('.viewer-note').hidden = true;
  document.querySelector('#reset').disabled = document.querySelector('#sound').disabled = true;
  status.textContent = 'The 3D viewer couldn’t start. Retry or return to the showcases.';
  fallback.querySelector('img').src = '../references/raven-scythe.webp';
  fallback.hidden = false;
}
document.querySelector('#retry').addEventListener('click', () => location.reload());
document.addEventListener('raven-lost', showFallback);
document.addEventListener('raven-ready', () => {
  if (!fallback.hidden) return;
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
    fullscreen.setAttribute('aria-label', fullscreen.title);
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

// The graphics card is woken as soon as the page has been shown, while the viewer is still on its way.
requestAnimationFrame(() => setTimeout(() => { if (window.ravenGl === undefined) window.ravenGl = document.createElement('canvas').getContext('webgl2', { alpha: true, depth: true, stencil: false, antialias: false, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: false }); }));
import('./viewer.js').catch(error => { console.error(error); showFallback(); });
