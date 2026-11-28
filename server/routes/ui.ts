/**
 * The approval UI (ui/, built by `yarn ui:build` or local-app/build.mjs):
 *
 *   GET /               ui/dist/index.html
 *   GET /assets/<file>  ui/dist/assets/<file> (hashed names; one level only)
 *
 * HEAD answers both exactly like GET (status and headers), with no body.
 * Only these two UI routes take HEAD; no /api route changes.
 *
 * Static files only. Nothing is generated per request: no token, no company
 * data. The UI reads everything through /api/approvals with the approver
 * token the Human enters, and /api/health. PACIOLI_UI_DIR overrides the
 * directory (tests build into a scratch directory).
 *
 * Routes in the UI are hash routes (#/a/APB-0001), so no fallback is needed.
 */
import fs from 'fs';
import path from 'path';
import { RouteContext, Router, sendJson } from '../http';

const DEFAULT_UI_DIR = path.resolve(__dirname, '..', '..', 'ui', 'dist');

export function uiDir(env: NodeJS.ProcessEnv = process.env): string {
  return path.resolve(env.PACIOLI_UI_DIR?.trim() || DEFAULT_UI_DIR);
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.json': 'application/json; charset=utf-8',
};

/**
 * Scripts and styles from this server only (nothing inline, no eval), API
 * calls to this server only. Framing is left to the RealTimeX Local App panel.
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'",
].join('; ');

function send(ctx: RouteContext, file: string, cache: string) {
  const body = fs.readFileSync(file);
  ctx.res.writeHead(200, {
    'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream',
    'content-length': body.length,
    'cache-control': cache,
    'content-security-policy': CSP,
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
  });
  ctx.res.end(ctx.method === 'HEAD' ? undefined : body);
}

function notBuilt(ctx: RouteContext) {
  const body =
    '<!doctype html><meta charset="utf-8"><title>Pacioli</title>' +
    '<p>Pacioli is running, but its approval UI is not built. ' +
    'Run <code>yarn ui:build</code> (or build the Local App with <code>yarn local-app:build</code>). ' +
    'The API is at <a href="api">/api</a>.</p>';
  ctx.res.writeHead(503, {
    'content-type': 'text/html; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    'content-security-policy': CSP,
    'x-content-type-options': 'nosniff',
  });
  ctx.res.end(ctx.method === 'HEAD' ? undefined : body);
}

function index(ctx: RouteContext) {
  const file = path.join(uiDir(), 'index.html');
  if (!fs.existsSync(file)) {
    notBuilt(ctx);
    return;
  }
  send(ctx, file, 'no-store');
}

const ASSET_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;

function asset(ctx: RouteContext) {
  const name = ctx.params.file;
  const dir = path.join(uiDir(), 'assets');
  const file = path.join(dir, name);
  if (
    !ASSET_NAME.test(name) ||
    name.includes('..') ||
    path.dirname(file) !== dir ||
    !fs.existsSync(file) ||
    !fs.statSync(file).isFile()
  ) {
    sendJson(ctx.res, 404, {
      error: { code: 'not_found', message: 'No such file' },
    });
    return;
  }
  // Vite names assets by content hash, so they never change in place.
  send(ctx, file, 'public, max-age=31536000, immutable');
}

export function register(router: Router) {
  router.get('/', index, { concurrent: true });
  router.get('/assets/:file', asset, { concurrent: true });
  router.route('HEAD', '/', index, { concurrent: true });
  router.route('HEAD', '/assets/:file', asset, { concurrent: true });
}
