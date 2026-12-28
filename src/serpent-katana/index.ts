import { isCaptureRun } from '../capture-run';
import { serpentDocumentTitle } from './exhibit';
import type { Stage } from './stage';
import { SerpentView } from './view';

const nextPaint = () => new Promise<void>((resolve) => {
  requestAnimationFrame(() => setTimeout(resolve));
});

/**
 * Mount the study and return its teardown at once, so Back works while the model
 * is still loading or after it failed.
 */
export function renderSerpentKatana(mount: HTMLElement, id: string, current: () => boolean): () => void {
  const priorTitle = document.title;
  let stop = () => {};

  function enter(): void {
    stop();
    if (!current()) return;
    const query = new URLSearchParams(location.search);
    const capture = isCaptureRun()
      ? { view: query.get('view') ?? 'sword', time: Number(query.get('t')) || 0 }
      : null;
    const view = new SerpentView(capture !== null);
    view.host.dataset.demoId = id;
    let stage: Stage | undefined;
    const loading = new AbortController();
    let retry = enter;

    stop = () => {
      loading.abort();
      stage?.dispose();
      stage = undefined;
      view.host.remove();
      if (document.title === serpentDocumentTitle) document.title = priorTitle;
    };
    const fail = (error: unknown) => {
      if (loading.signal.aborted) return;
      console.error('Serpent Katana could not run', error);
      stage?.dispose();
      stage = undefined;
      view.fail(retry);
    };

    async function load(): Promise<void> {
      // A browser remembers a module that failed to download, so only a new page can ask for it again.
      const { Stage, loadHead } = await import('./stage').catch((error: unknown) => {
        retry = () => location.reload();
        throw error;
      });
      await loadHead(loading.signal);
      // Building blocks the main thread for a moment: let the loading message paint first.
      await nextPaint();
      if (loading.signal.aborted || !current()) return;
      const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
      let drawn = false;
      const built: Stage = new Stage(view.stage, { capture, reducedMotion }, {
        change(shown, ended, paused, serpent) { view.show(shown, ended, paused, serpent); },
        time(clock) { view.time(clock); },
        frame() {
          if (drawn) return;
          drawn = true;
          // A still picture stops drawing, so wait two of the browser's frames, not the stage's.
          requestAnimationFrame(() => requestAnimationFrame(() => {
            if (!loading.signal.aborted && stage === built) view.ready();
          }));
        },
        lost() { fail(new Error('The WebGL context was lost')); },
      });
      stage = built;
      view.specs(built.counts);
      view.connect({
        play: () => {
          if (built.warmed) return built.play();
          view.preparing();
          // Let the label paint before the first run holds the page.
          nextPaint().then(() => { if (stage === built) built.play(); });
        },
        look: (name) => built.look(name),
        serpent: (on) => built.setSerpent(on),
        pause: () => built.pause(),
        resume: () => built.resume(),
      });
    }

    document.title = serpentDocumentTitle;
    mount.replaceChildren(view.host);
    load().catch(fail);
  }

  enter();
  return () => stop();
}
