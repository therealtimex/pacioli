#!/usr/bin/env node
/**
 * Serve the built Pacioli design gallery (#77) to this computer only, to
 * review it locally. Opening index.html as a file gives a blank page: the
 * browser refuses its script from file://.
 *
 *   yarn gallery:build && yarn gallery:preview
 *   node ui/gallery/preview.mjs [--dir <dir>] [--port <n>] [--base <path>]
 *
 * --dir is the build (ui/gallery/dist by default); --port 0 takes any free
 * port; --base serves it under a path, as GitHub Pages does (/pacioli/):
 * nothing outside that path is answered. Loopback only (127.0.0.1); it
 * serves the build's files and nothing else, read-only. The first line
 * printed is the address.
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
  '.ttf': 'font/ttf',
  '.json': 'application/json',
};

function arg(name) {
  const i = process.argv.indexOf(name);
  if (i === -1) return undefined;
  const v = process.argv[i + 1];
  if (!v || v.startsWith('--')) {
    console.error(
      'usage: node ui/gallery/preview.mjs [--dir <dir>] [--port <n>] [--base <path>]'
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
// "/pacioli/" from "pacioli", "/pacioli" or "/pacioli/"; "/" by default.
const base = `/${(arg('--base') ?? '').replace(/^\/+|\/+$/g, '')}/`.replace(
  /^\/\/$/,
  '/'
);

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
  // Under --base only (the path as the browser sent it, before any ..).
  if (base !== '/') {
    if (rel === base.slice(0, -1)) {
      // As Pages does: /pacioli → /pacioli/.
      res.writeHead(301, { location: base }).end();
      return;
    }
    if (!rel.startsWith(base)) {
      res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
      return;
    }
    rel = rel.slice(base.length - 1);
  }
  let file = path.resolve(root, `.${rel}`);
  if (rel.endsWith('/')) file = path.join(file, 'index.html');
  // Only the build's own files: nothing outside it, through .. or a link.
  let real;
  let isFile = false;
  try {
    real = fs.realpathSync(file);
    isFile = fs.statSync(real).isFile();
  } catch {
    real = '';
  }
  if (
    !real ||
    !(real === root || real.startsWith(root + path.sep)) ||
    !isFile
  ) {
    res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
    return;
  }
  const headers = {
    'content-type': TYPES[path.extname(real)] ?? 'application/octet-stream',
    'cache-control': 'no-store',
  };
  // verifier-2 r84 note 3 (lead r117): a file that can't be read answers
  // 500 (404 if it went), and once the answer has begun the connection is
  // dropped: never an unhandled error that stops the server.
  const failed = (err) => {
    if (res.headersSent) res.destroy();
    else
      res
        .writeHead(err.code === 'ENOENT' ? 404 : 500, {
          'content-type': 'text/plain',
        })
        .end(err.code === 'ENOENT' ? 'Not found' : 'Cannot read the file');
  };
  if (req.method === 'HEAD') {
    fs.access(real, fs.constants.R_OK, (err) => {
      if (err) failed(err);
      else res.writeHead(200, headers).end();
    });
    return;
  }
  const stream = fs.createReadStream(real);
  stream.on('error', failed);
  stream.on('open', () => {
    res.writeHead(200, headers);
    stream.pipe(res);
  });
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
  console.log(`http://127.0.0.1:${server.address().port}${base}`);
});
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(0));
