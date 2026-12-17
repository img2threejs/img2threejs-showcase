#!/usr/bin/env node
// Browser evidence for one light workspace (not part of test:light; needs CloakBrowser).
//   node tests/light/browser.mjs --workspace <light worktree> --out <empty external dir> [--mode dev|preview]
//        [--expect-zip <CLI-exported zip>] [--deny /a,/b] [--cloak <module specifier or file URL>]
// Checks route identity, ready marker, first-frame pixels, reload, a real click on the existing
// Export tab's source button (download filename + digest against the served bytes and the CLI
// ZIP), 404 for physically present excluded canaries, and that no request leaves loopback.
// Records a video of the selected demo only.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const workspace = realpathSync(path.resolve(arg('--workspace')));
const mode = arg('--mode', 'dev');
const { canonicalPath, donorOwnedPaths, git, inside, registrations } = await import('../../scripts/light/git-store.mjs');
// Evidence goes only to a fresh directory this run creates exclusively, outside the workspace, the
// tool checkout, the light root (private store, trees, generations), the donor clone and every
// registered worktree of either. Canonical paths (no symlinked component) are compared.
const out = canonicalPath(arg('--out')).canonical;
const repoRoot = realpathSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'));
const common = realpathSync(git(['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: workspace }).toString().trim());
const lightRoot = path.dirname(common);
const owned = [workspace, repoRoot, lightRoot, ...registrations(null, common)];
try {
  const donorCommonDir = JSON.parse(readFileSync(path.join(lightRoot, 'namespace.json'), 'utf8')).donorCommonDir;
  owned.push(...donorOwnedPaths({ commonDir: donorCommonDir, mainTop: path.basename(donorCommonDir) === '.git' ? path.dirname(donorCommonDir) : donorCommonDir }));
} catch (error) { throw new Error(`cannot inventory the donor clone of ${workspace} (${error.message}); refusing to write evidence`); }
for (const item of owned) {
  if (inside(out, item) || inside(item, out)) throw new Error(`--out ${out} overlaps ${item}; choose an external directory`);
}
mkdirSync(out, { mode: 0o700 }); // exclusive: fails if anything (even an empty directory) is already there
const cli = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../scripts/light/workspace.mjs');
const { launch } = await import(arg('--cloak', 'cloakbrowser'));

const server = spawn(process.execPath, [cli, mode, '--port', '0'], { cwd: workspace });
const origin = await new Promise((resolve, reject) => {
  let log = '';
  const on = (d) => { log += d; const m = /(http:\/\/127\.0\.0\.1:\d+)\//.exec(log); if (m) resolve(m[1]); };
  server.stdout.on('data', on); server.stderr.on('data', on);
  server.on('exit', (code) => reject(new Error(`${mode} exited ${code}: ${log}`)));
});
// The selected id comes from the served page, not the folder name (custom --path workspaces).
const id = /data-light-id="([^"]+)"/.exec(await (await fetch(`${origin}/`)).text())?.[1];
assert.ok(id, 'served page has no data-light-id');
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const report = { origin, mode, id, requests: [], external: [], denied: {} };
for (const route of (arg('--deny', '/other.html,/src/demos/other/probe.ts,/other.txt,/references/other.png')).split(',')) {
  report.denied[route] = (await fetch(origin + route)).status;
  assert.equal(report.denied[route], 404, `${route} was served`);
}
const browser = await launch({ headless: true });
try {
  const context = await browser.newContext({ recordVideo: { dir: out, size: { width: 1280, height: 800 } }, viewport: { width: 1280, height: 800 }, acceptDownloads: true, serviceWorkers: 'block' });
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    report.requests.push(`${route.request().method()} ${url.pathname}`);
    if (url.hostname !== '127.0.0.1') { report.external.push(url.href); return route.abort(); }
    return route.continue();
  });
  const page = await context.newPage();
  for (const step of ['first', 'reload']) {
    if (step === 'first') await page.goto(`${origin}/demo/${id}/`);
    else await page.reload();
    await page.waitForSelector(`#app[data-light-ready="${id}"]`, { timeout: 60_000 });
    await page.waitForTimeout(1500);
    const shot = await page.screenshot({ path: path.join(out, `${step}.png`) });
    report[`${step}Sha256`] = createHash('sha256').update(shot).digest('hex');
    // A WebGL drawing buffer is cleared after presentation, so read the composited screenshot of
    // the canvas element instead of the canvas itself.
    const png = (await page.locator('canvas').first().screenshot()).toString('base64');
    const canvas = await page.evaluate(async (data) => {
      const c = document.querySelector('canvas');
      if (!c) return null;
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const probe = document.createElement('canvas');
      probe.width = 64; probe.height = 64;
      const g = probe.getContext('2d');
      g.drawImage(image, 0, 0, 64, 64);
      const d = g.getImageData(0, 0, 64, 64).data;
      const colors = new Set();
      for (let i = 0; i < d.length; i += 4) colors.add(`${d[i] >> 4},${d[i + 1] >> 4},${d[i + 2] >> 4}`);
      return { width: c.width, height: c.height, colors: colors.size };
    }, png);
    assert.ok(canvas && canvas.colors > 8, `${step}: flat or missing canvas ${JSON.stringify(canvas)}`);
    report[`${step}Canvas`] = canvas;
    report.title = await page.title();
  }
  const served = Buffer.from(await (await fetch(`${origin}/source/${id}.zip`)).arrayBuffer());
  // Real click on the existing Export UI (tab, then the source button) and capture the download.
  await page.click('#demo-tab-export');
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), page.click('#demo-export-source')]);
  const saved = path.join(out, `clicked-${download.suggestedFilename()}`);
  await download.saveAs(saved);
  const clicked = readFileSync(saved);
  report.zip = { suggestedFilename: download.suggestedFilename(), url: new URL(download.url()).pathname, bytes: clicked.byteLength, sha256: sha(clicked), servedSha256: sha(served) };
  assert.equal(download.suggestedFilename(), `${id}-source.zip`);
  assert.equal(report.zip.url, `/source/${id}.zip`);
  assert.equal(report.zip.sha256, report.zip.servedSha256, 'clicked download differs from served bytes');
  if (arg('--expect-zip')) {
    report.zip.cliSha256 = sha(readFileSync(path.resolve(arg('--expect-zip'))));
    assert.equal(report.zip.sha256, report.zip.cliSha256, 'clicked download differs from the CLI export');
  }
  assert.deepEqual(report.external, [], 'non-loopback request attempted');
  await context.close();
} finally {
  await browser.close();
  server.kill('SIGTERM');
}
writeFileSync(path.join(out, 'browser.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ ...report, requests: report.requests.length }, null, 2));
