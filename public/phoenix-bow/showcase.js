const film = document.querySelector('#film');
const scene = document.querySelector('#scene');
const watch = document.querySelector('#watch');
const inspect = document.querySelector('#inspect');
const status = document.querySelector('#screen-status');
const filmHint = status.textContent;

function show3D(on) {
  film.hidden = on;
  scene.hidden = !on;
  inspect.setAttribute('aria-pressed', String(on));
  watch.setAttribute('aria-pressed', String(!on));
  status.textContent = on ? 'Drag to rotate · Scroll or pinch to zoom · Use the buttons inside the viewer for motion' : filmHint;
}
watch.addEventListener('click', async () => {
  scene.replaceChildren();
  show3D(false);
  film.muted = false;
  try { await film.play(); }
  catch { status.textContent = 'Playback could not start. Use the video controls or download the film.'; }
});
inspect.addEventListener('click', () => {
  if (!scene.hidden) return;
  film.pause();
  show3D(true);
  const view = document.createElement('iframe');
  view.title = 'Phoenix Bow interactive 3D viewer';
  view.src = './viewer.html';
  scene.replaceChildren(view);
});
film.addEventListener('error', () => {
  if (!film.hidden) status.textContent = 'The film could not load. Try opening the video file directly.';
});
