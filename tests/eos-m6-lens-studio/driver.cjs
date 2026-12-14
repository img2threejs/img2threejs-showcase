const { chromium, webkit } = require('playwright-core');

const root = new URL(process.argv[2] || 'http://127.0.0.1:5173/');
if (!['localhost', '127.0.0.1', '[::1]'].includes(root.hostname)) {
  throw Error('Run this check against a local dev or preview server.');
}

async function launch() {
  const engine = process.env.ENGINE === 'webkit' ? webkit : chromium;
  const browser = await engine.launch(
    engine === webkit
      ? { headless: true }
      : {
          headless: true,
          ...(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' }),
          args: [
            '--enable-gpu',
            '--enable-webgl',
            '--ignore-gpu-blocklist',
            ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []),
          ],
        },
  );
  console.log(engine.name(), browser.version(), root.origin);
  return browser;
}
module.exports = { launch, root };
