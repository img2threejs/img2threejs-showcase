/** Covers the study's stage with a reload button, so the unfinished fallback figure is not shown as the result. */
export function offerReload(): void {
  if (typeof document === 'undefined') return;
  const stage = document.querySelector('.demo-page .ldr')?.parentElement;
  if (!stage || stage.querySelector('[data-warrior-reload]')) return;
  const text = document.createElement('div');
  text.className = 'ldr-phase mono';
  text.textContent = 'The Warrior did not load completely.';
  const button = document.createElement('button');
  button.className = 'btn';
  button.type = 'button';
  button.textContent = 'Reload';
  button.addEventListener('click', () => window.location.reload());
  const inner = document.createElement('div');
  inner.className = 'ldr-inner';
  inner.append(text, button);
  const cover = document.createElement('div');
  cover.className = 'ldr';
  cover.dataset.warriorReload = '';
  cover.style.background = 'var(--ink)';
  cover.setAttribute('role', 'alert');
  cover.append(inner);
  stage.append(cover);
}
