const $ = (selector) => document.querySelector(selector);
const state = $('#viewer-state');
const status = $('#viewer-status');
const fallback = $('#viewer-fallback');
const sound = $('#sound');
const soundStatus = $('#sound-status');
const attackList = $('#attacks');
const messages = {
  unsupported: 'This browser needs WebGL 2 to show the fan. Turn on hardware acceleration or try another browser.',
  failed: 'The 3D viewer stopped. Retry or return to the showcases.',
  lost: 'The graphics card stopped drawing. Retry to restore the 3D viewer.',
};
const soundMessages = {
  loading: 'Loading sound…',
  unavailable: 'Sound is unavailable.',
  missing: 'Sound is unavailable for this attack.',
  blocked: 'The browser blocked sound.',
};

let slow = false;
const loadNotice = setTimeout(() => {
  slow = true;
  renderStatus(window.__fan?.status ?? { view: 'loading' });
}, 8000);

function renderStatus(fan) {
  if (!fallback.hidden) return;
  if (fan.view === 'loading') {
    const text = fan.step === 'build'
      ? 'The scene files didn’t load. Building the fan here may take a moment…'
      : fan.step === 'paint' ? 'This browser can’t read the fan’s textures. The viewer is painting them instead.'
        : slow ? 'Still preparing the 3D scene. This may take a moment.'
        : 'Loading Nine Soul Lanterns in 3D…' + (fan.progress > 0 && fan.progress < 1 ? ` ${Math.round(fan.progress * 100)}%` : '');
    if (status.textContent !== text) status.textContent = text;
    return;
  }

  clearTimeout(loadNotice);
  const ready = fan.view === 'ready';
  window.__fanStartup?.finish();
  window.__fanStartup?.showWaiting(ready ? fan.waiting : null);
  state.hidden = ready;
  attackList.hidden = $('#transport').hidden = !ready;
  sound.disabled = $('#fold').disabled = $('#idle').disabled = !ready;
  const audio = ready ? soundMessages[fan.sound] ?? '' : '';
  if (soundStatus.textContent !== audio) soundStatus.textContent = audio;
  if (ready) return;

  document.body.classList.add('failed');
  status.textContent = messages[fan.view];
  fallback.prepend($('#fallback-picture').content.cloneNode(true));
  fallback.hidden = false;
}

$('#retry').addEventListener('click', () => location.reload());
document.addEventListener('fan-status', (event) => renderStatus(event.detail));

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

window.__mute ??= true;
window.__fanTier ??= matchMedia('(pointer: coarse), (max-width: 699px)').matches || Math.min(screen.width, screen.height) < 700 ? 'phone' : 'desktop';
import('./viewer.js?v=2').then(() => {
  if (window.__fan?.status) renderStatus(window.__fan.status);
}).catch((error) => {
  console.error(error);
  renderStatus({ view: 'failed' });
});
