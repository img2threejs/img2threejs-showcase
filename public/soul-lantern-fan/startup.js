(() => {
  const body = document.body;
  const rail = document.querySelector('#attacks');
  const still = document.querySelector('#loading-still');
  const state = document.querySelector('#viewer-state');
  const note = document.querySelector('#attack-waiting');
  const sound = document.querySelector('#sound');
  const idle = document.querySelector('#idle');
  window.__mute = true;
  const phone = matchMedia('(pointer: coarse), (max-width: 699px)').matches || Math.min(screen.width, screen.height) < 700;
  window.__fanTier = phone ? 'phone' : 'desktop';

  // The rest camera and the two stills share this projection. Measure the actual
  // rail before the viewer starts: a side column and a bottom rail frame differently.
  const scale = (width, height) => {
    const aspect = width / height;
    const distance = 11 + 4.2 * Math.min(1, Math.max(0, (1 - aspect) / .54));
    return height / (2 * distance * Math.max(.28675, 3.6 / (distance * aspect)));
  };
  let image;
  function place() {
    const box = rail.getBoundingClientRect();
    const above = (box.top - 8) / innerHeight;
    const right = box.left > innerWidth / 2;
    const column = box.height && box.width < innerWidth * .6 && (right || box.right < innerWidth / 2);
    const fraction = box.height && !column && (above > .3 || box.bottom > innerHeight / 2) ? above : 1;
    const height = innerHeight * (fraction < .8 ? Math.max(.3, fraction) : 1);
    const offset = column ? .22 * (right ? 1 - box.left / innerWidth : -box.right / innerWidth) : 0;
    const tall = innerWidth < height;
    const [width, fullHeight, frameHeight] = tall ? [390, 1000, 620] : [2720, 1143, 800];
    const zoom = scale(innerWidth, height) / scale(width, frameHeight);
    Object.assign(still.style, {
      width: `${width * zoom}px`, height: `${fullHeight * zoom}px`,
      left: `${innerWidth * (.5 - offset) - width * zoom / 2}px`,
      top: `${(height - frameHeight * zoom) / 2}px`,
    });
    if (!column && box.height) state.style.setProperty('--loading-bottom', `${innerHeight - box.top + 6}px`);
    else state.style.removeProperty('--loading-bottom');
    const next = `assets/still-${tall ? 'tall' : 'wide'}.webp`;
    if (image !== next) still.src = image = next;
  }

  const pack = document.createElement('link');
  pack.rel = 'preload';
  pack.as = 'fetch';
  pack.crossOrigin = 'anonymous';
  pack.href = `assets/fan-${window.__fanTier}.pack`;
  document.head.append(pack);
  place();
  addEventListener('resize', place);
  const observer = new ResizeObserver(place);
  observer.observe(rail);

  let waiting;
  function showWaiting(id) {
    const button = id && rail.querySelector(`[data-id=${id}]`);
    if (waiting === button) return;
    waiting?.removeAttribute('aria-busy');
    waiting?.removeAttribute('aria-describedby');
    waiting = button || null;
    note.hidden = !waiting;
    if (waiting) {
      waiting.append(note);
      waiting.setAttribute('aria-busy', 'true');
      waiting.setAttribute('aria-describedby', note.id);
    }
  }
  function queue(event, button) {
    if (!button || button.disabled) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.repeat) return;
    window.__wish = button.dataset.id;
    showWaiting(window.__wish);
  }
  function clearWish(event) {
    event.preventDefault();
    event.stopImmediatePropagation();
    delete window.__wish;
    showWaiting(null);
  }
  function soundChoice(event) {
    event.stopImmediatePropagation();
    window.__mute = !window.__mute;
    sound.setAttribute('aria-pressed', String(!window.__mute));
  }
  const click = (event) => queue(event, event.target.closest('button[data-id]'));
  const key = (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === '0' || event.key === 'Escape') clearWish(event);
    else if (/^[1-7]$/.test(event.key)) queue(event, rail.children[Number(event.key) - 1]);
  };
  rail.addEventListener('click', click, true);
  idle.addEventListener('click', clearWish, true);
  sound.addEventListener('click', soundChoice, true);
  addEventListener('keydown', key, true);
  let finished = false;
  window.__fanStartup = {
    showWaiting,
    finish() {
      if (finished) return;
      finished = true;
      body.classList.remove('loading');
      observer.disconnect();
      removeEventListener('resize', place);
      rail.removeEventListener('click', click, true);
      idle.removeEventListener('click', clearWish, true);
      sound.removeEventListener('click', soundChoice, true);
      idle.textContent = 'Reset view';
      removeEventListener('keydown', key, true);
    },
  };
})();
