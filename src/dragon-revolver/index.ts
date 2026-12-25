import { isCaptureRun } from '../capture-run';
import { dragonDocumentTitle } from './exhibit';
import { VIEWS, isView } from './framing';
import type { Stage } from './stage';
import { DragonView } from './view';

/** Heavy first frames: count a few before calling the picture ready. */
const READY_FRAMES = 3;

const nextPaint = () => new Promise<void>((resolve) => {
  requestAnimationFrame(() => setTimeout(resolve));
});

/**
 * Mount the study and return its teardown at once, so Back works while the model
 * is still loading or after it failed.
 */
export function renderDragonRevolver(mount: HTMLElement, id: string, current: () => boolean): () => void {
  const priorTitle = document.title;
  let stop = () => {};

  function enter(): void {
    stop();
    if (!current()) return;
    const requested = new URLSearchParams(location.search).get('view');
    const capture = isCaptureRun() ? (isView(requested) ? requested : 'hero') : null;
    const view = new DragonView(capture !== null);
    view.host.dataset.demoId = id;
    let stage: Stage | undefined;
    let active = true;

    stop = () => {
      active = false;
      stage?.dispose();
      stage = undefined;
      view.host.remove();
      if (document.title === dragonDocumentTitle) document.title = priorTitle;
    };
    const fail = (error: unknown) => {
      if (!active) return;
      console.error('Dragon Revolver could not run', error);
      stage?.dispose();
      stage = undefined;
      view.fail(enter);
    };

    async function load(): Promise<void> {
      const { Stage } = await import('./stage');
      // Building blocks the main thread for a moment: let the loading message paint first.
      await nextPaint();
      if (!active || !current()) return;
      let frames = 0;
      const built = new Stage(
        view.stage,
        { capture, reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches },
        {
          change(heat, open) { view.showHeat(heat); view.showOpen(open); },
          pick(part) { view.showPart(part, true); built.select(part); },
          frame() { if (++frames === READY_FRAMES) view.ready(); },
          lost() { fail(new Error('The WebGL context was lost')); },
        },
      );
      stage = built;
      view.showHeat(VIEWS[capture ?? 'fire'].heat);
      view.connect({
        heat: (value) => built.setHeat(value),
        open: (value) => built.setOpen(value),
        sequence: (on) => built.setSequence(on),
        look: (name) => built.look(name),
        part: (part) => built.select(part, true),
      }, (part) => built.triangles(part));
    }

    document.title = dragonDocumentTitle;
    mount.replaceChildren(view.host);
    load().catch(fail);
  }

  enter();
  return () => stop();
}
