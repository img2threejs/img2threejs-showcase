import { getDemo } from '../demos/registry';

/**
 * Light-workspace source provider. The light dev/preview servers answer `/source/<id>.zip` for the
 * one selected exhibit with bytes identical to `npm run light:export`; there is no release index,
 * no GitHub request and no fallback to another exhibit.
 */
export interface ShowcaseSourceDownload {
  filename: string;
  bytes?: number;
}

export async function downloadShowcaseSource(id: string, signal?: AbortSignal): Promise<ShowcaseSourceDownload> {
  if (!getDemo(id)) throw new Error(`Only the selected showcase is available in this light workspace (${id} is not).`);
  signal?.throwIfAborted();
  const filename = `${id}-source.zip`;
  const anchor = document.createElement('a');
  anchor.href = `${import.meta.env.BASE_URL}source/${encodeURIComponent(id)}.zip`;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.append(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
  }
  return { filename };
}
