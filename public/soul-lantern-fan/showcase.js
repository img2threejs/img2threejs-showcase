const $ = (selector) => document.querySelector(selector);
const state = $('#viewer-state');
const status = $('#viewer-status');
const fallback = $('#viewer-fallback');

const loadNotice = setTimeout(() => {
  status.textContent = 'Still preparing the 3D scene. This may take a moment.';
}, 8000);

function showFallback() {
  if (!fallback.hidden) return;
  clearTimeout(loadNotice);
  document.body.classList.add('failed');
  status.textContent = 'The 3D viewer stopped. Retry or return to the showcases.';
  $('#attacks').hidden = $('#transport').hidden = true;
  $('#sound').disabled = true;
  fallback.prepend($('#fallback-picture').content.cloneNode(true));
  state.hidden = fallback.hidden = false;
}

$('#retry').addEventListener('click', () => location.reload());
$('#c').addEventListener('webglcontextlost', showFallback);
document.addEventListener('fan-ready', () => {
  if (!fallback.hidden) return;
  clearTimeout(loadNotice);
  state.hidden = true;
  $('#attacks').hidden = $('#transport').hidden = false;
  $('#sound').disabled = false;
}, { once: true });

const fold = $('#fold');
fold.addEventListener('input', () => {
  const open = Math.round(Number(fold.value) * 100);
  fold.setAttribute('aria-valuetext', open === 0 ? 'Closed' : open === 100 ? 'Open' : `${open}% open`);
});

const time = $('#time');
let timeUpdates;
function describeTime() {
  const seconds = Math.floor(Number(time.value));
  const text = `${seconds} ${seconds === 1 ? 'second' : 'seconds'}`;
  if (time.getAttribute('aria-valuetext') !== text) time.setAttribute('aria-valuetext', text);
}
time.addEventListener('focus', () => {
  describeTime();
  timeUpdates = setInterval(describeTime, 250);
});
time.addEventListener('input', () => {
  if (document.activeElement === time) describeTime();
});
time.addEventListener('blur', () => {
  clearInterval(timeUpdates);
  time.removeAttribute('aria-valuetext');
});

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
