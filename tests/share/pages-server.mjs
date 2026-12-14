import { createReadStream } from 'node:fs';
import { lstat, realpath, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const types = new Map(Object.entries({
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.xml': 'application/xml',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.avif': 'image/avif', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.mp4': 'video/mp4',
  '.gz': 'application/gzip', '.wasm': 'application/wasm',
}));

export async function startPagesServer(dir, { shell } = {}) {
  const root = await realpath(dir);
  const server = createServer(async (req, res) => {
    const missing = () => res.writeHead(404).end('Not found');
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end();
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      const decoded = decodeURIComponent(url.pathname);
      if (decoded.includes('\\') || decoded.includes('\0')) return missing();
      let file = path.resolve(root, '.' + decoded);
      if (file !== root && !file.startsWith(root + path.sep)) return missing();
      if (shell && /^\/demo\/[a-z0-9-]+\/$/.test(decoded)) {
        file = shell;
      } else {
        const info = await lstat(file);
        if (info.isDirectory()) {
          if (!url.pathname.endsWith('/')) {
            return res.writeHead(301, { location: url.pathname.replace(/^\/+/, '/') + '/' + url.search }).end();
          }
          file = path.join(file, 'index.html');
        }
        file = await realpath(file);
        if (!file.startsWith(root + path.sep)) return missing();
      }
      const info = await lstat(file);
      if (!info.isFile()) return missing();
      res.writeHead(200, { 'content-type': types.get(path.extname(file)) ?? 'application/octet-stream', 'content-length': info.size });
      if (req.method === 'HEAD') return res.end();
      const stream = createReadStream(file);
      stream.on('error', (error) => res.destroy(error));
      res.on('close', () => stream.destroy());
      stream.pipe(res);
    } catch (error) {
      if (!res.headersSent) missing();
      else res.destroy(error);
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , dir, flag, originFile] = process.argv;
  if (!dir || flag !== '--origin-file' || !originFile) throw new Error('Usage: pages-server.mjs <dir> --origin-file <file>');
  const server = await startPagesServer(dir);
  await writeFile(originFile, server.origin + '\n');
  for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => void server.close());
}
