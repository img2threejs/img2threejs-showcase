const $ = (selector) => document.querySelector(selector);
const state = $('#viewer-state');
const fallback = $('#viewer-fallback');

function showFallback() {
  if (!fallback.hidden) return;
  document.body.classList.add('failed');
  $('#viewer-status').textContent = 'The 3D viewer couldn’t start. Retry or return to the showcases.';
  $('#attacks').hidden = $('#transport').hidden = true;
  $('#sound').disabled = true;
  fallback.prepend($('#fallback-picture').content.cloneNode(true));
  state.hidden = fallback.hidden = false;
}

$('#retry').addEventListener('click', () => location.reload());
$('#c').addEventListener('webglcontextlost', showFallback);
document.addEventListener('fan-ready', () => {
  if (!fallback.hidden) return;
  state.hidden = true;
  $('#attacks').hidden = $('#transport').hidden = false;
  $('#sound').disabled = false;
}, { once: true });

const fullscreen = $('#fullscreen');
if (document.fullscreenEnabled && document.documentElement.requestFullscreen && document.exitFullscreen) {
  fullscreen.hidden = false;
  document.addEventListener('fullscreenchange', () => {
    fullscreen.setAttribute('aria-pressed', String(Boolean(document.fullscreenElement)));
    $('#fullscreen-status').textContent = '';
  });
  fullscreen.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      $('#fullscreen-status').textContent = 'Browser fullscreen is unavailable.';
    }
  });
}

import('./viewer.js').catch((error) => {
  console.error(error);
  showFallback();
});
