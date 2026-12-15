import { StudioDom } from './dom';
import { lensDocumentTitle } from './exhibit';
import { makeStage, type Stage } from './stage';
import { Studio } from './studio';

/** Return teardown synchronously. Back and Forward must work even while the
 * renderer is waiting for its local surface data, or after a failed load. */
export function renderLensStudio(mount: HTMLElement, id: string, current: () => boolean) {
  const priorTitle = document.title;
  const title = lensDocumentTitle;
  let session: AbortController | undefined;
  let dom: StudioDom | undefined;
  let studio: Studio | undefined;

  function leave() {
    session?.abort();
    session = undefined;
    studio?.dispose();
    studio = undefined;
    // Removing our own element also releases fullscreen. Never remove the next route.
    dom?.host.remove();
    dom = undefined;
    if (document.title === title) document.title = priorTitle;
  }

  function enter() {
    if (!current()) return;
    leave();
    const controller = new AbortController();
    const view = new StudioDom();
    view.host.dataset.demoId = id;
    session = controller;
    dom = view;
    document.title = title;
    mount.replaceChildren(view.host);
    void load(view, controller);
  }

  async function load(view: StudioDom, controller: AbortController) {
    let stage: Stage | undefined;
    try {
      stage = await makeStage(view, controller.signal);
      if (!current() || controller.signal.aborted) {
        stage.dispose();
        return;
      }
      studio = new Studio(stage);
      studio.start();
    } catch (error) {
      if (controller.signal.aborted || !current()) return;
      controller.abort();
      if (studio) studio.dispose();
      else stage?.dispose();
      studio = undefined;
      console.error('Lens Studio could not start', error);
      view.fail(enter);
    }
  }

  enter();
  return leave;
}
