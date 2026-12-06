#!/usr/bin/env node
/**
 * Serve the built Pacioli design gallery (#77) to this computer only, to
 * review it locally. Opening index.html as a file gives a blank page: the
 * browser refuses its script from file://.
 *
 *   yarn gallery:build && yarn gallery:preview
 *   node ui/gallery/preview.mjs [--dir <dir>] [--port <n>]
 *
 * --dir is the build (ui/gallery/dist by default); --port 0 takes any free
 * port. Loopback only (127.0.0.1); it serves the build's files and nothing
 * else, read-only. The first line printed is the address.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const galleryDir = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_PORT = 7468;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.json': 'application/json',
};

function arg(name) {
  const i = process.argv.indexOf(name);
  if (i === -1) return undefined;
  const v = process.argv[i + 1];
  if (!v || v.startsWith('--')) {
    console.error(
      'usage: node ui/gallery/preview.mjs [--dir <dir>] [--port <n>]'
    );
    process.exit(2);
  }
  return v;
}

const dir = path.resolve(arg('--dir') ?? path.join(galleryDir, 'dist'));
const port = Number(arg('--port') ?? DEFAULT_PORT);
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error(`not a port: ${arg('--port')}`);
  process.exit(2);
}
if (!fs.existsSync(path.join(dir, 'index.html'))) {
  console.error(`no gallery build in ${dir}: run yarn gallery:build first`);
  process.exit(2);
}
const root = fs.realpathSync(dir);

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { allow: 'GET, HEAD' }).end();
    return;
  }
  let rel;
  try {
    rel = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
  } catch {
    res.writeHead(400).end();
    return;
  }
  let file = path.resolve(root, `.${rel}`);
  if (rel.endsWith('/')) file = path.join(file, 'index.html');
  // Only the build's own files: nothing outside it, through .. or a link.
  let real;
  try {
    real = fs.realpathSync(file);
  } catch {
    real = '';
  }
  if (
    !real ||
    !(real === root || real.startsWith(root + path.sep)) ||
    !fs.statSync(real).isFile()
  ) {
    res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
    return;
  }
  res.writeHead(200, {
    'content-type': TYPES[path.extname(real)] ?? 'application/octet-stream',
    'cache-control': 'no-store',
  });
  if (req.method === 'HEAD') res.end();
  else fs.createReadStream(real).pipe(res);
});
server.on('error', (err) => {
  console.error(
    err.code === 'EADDRINUSE'
      ? `port ${port} is in use: give another with --port`
      : String(err)
  );
  process.exit(1);
});
server.listen(port, '127.0.0.1', () => {
  console.log(`http://127.0.0.1:${server.address().port}/`);
});
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(0));
