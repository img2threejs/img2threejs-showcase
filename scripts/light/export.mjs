// Selected-only source ZIP: the unchanged portable archiver run over the generation's authored
// inputs (pinned archiver bytes, raw catalog, selected demo files and selected public assets).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { fail, sha256 } from './selection.mjs';

export async function createArchive(ctx) {
  const authored = path.join(ctx.dir, 'authored');
  const archiver = await import(pathToFileURL(path.join(authored, 'scripts/source-archives.mjs')).href);
  const entry = (await archiver.sourceCatalog(authored)).find((item) => item.id === ctx.manifest.id);
  if (!entry) fail('catalog-mismatch', `${ctx.manifest.id} is not in the synced catalog`);
  const publicFiles = Object.keys(ctx.manifest.authored).filter((name) => name.startsWith('public/')).map((name) => name.slice('public/'.length));
  return Buffer.from(await archiver.createSourceArchive(authored, entry, publicFiles));
}

/**
 * Write `<out>/<id>-source.zip` exclusively; never overwrite. `outDir` must already be validated
 * by the caller. For the tool-owned default destination an identical existing file is verified and
 * reported instead of failing; any differing file is a refusal.
 */
export async function exportZip(ctx, outDir, { reuseIdentical = false, recheck = null } = {}) {
  const bytes = await createArchive(ctx);
  // The destination may have changed while the archive was assembled: re-validate it now.
  if (recheck && recheck() !== outDir) fail('output-changed', `${outDir} no longer resolves to the validated destination; nothing was written`);
  const file = path.join(outDir, `${ctx.manifest.id}-source.zip`);
  if (existsSync(file)) {
    if (reuseIdentical && sha256(readFileSync(file)) === sha256(bytes)) return { file, sha256: sha256(bytes), bytes: bytes.byteLength, reused: true };
    fail('export-exists', `${file} exists; choose another --out`);
  }
  mkdirSync(outDir, { recursive: true });
  writeFileSync(file, bytes, { flag: 'wx' });
  return { file, sha256: sha256(bytes), bytes: bytes.byteLength, reused: false };
}
