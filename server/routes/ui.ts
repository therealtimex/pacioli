/**
 * The approval UI (ui/, built by `yarn ui:build` or local-app/build.mjs):
 *
 *   GET /               ui/dist/index.html
 *   GET /assets/<file>  ui/dist/assets/<file> (hashed names; one level only)
 *
 *   GET /api/sign-in-help  where the approver token is (its path, never the
 *                          token), for the sign-in page; see signInHelp
 *
 * HEAD answers / and /assets exactly like GET (status and headers), no body.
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
import { companySetupPending } from '../companySetup';
import { redirectToSetup } from './setup';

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
 * `blob:` (#36): a source file the page fetched with the token is shown from
 * a blob URL, an image in an <img>, a PDF in a frame. Only this page's own
 * scripts make blob URLs (script-src 'self', nothing inline).
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  'frame-src blob:',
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
  // A plugin install's first run: show the approver token first (setup.ts).
  // #25: while the company is still to be created (PACIOLI_COMPANY_SETUP=
  // page), the UI's setup page shows the token itself (POST
  // /api/setup/claim), keeps it in memory, and creates the company with it.
  if (!companySetupPending() && redirectToSetup(ctx)) {
    return;
  }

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

/**
 * GET /api/sign-in-help: where the Human finds the approver token, for the
 * sign-in page. Read-only and unauthenticated (it is read before sign-in),
 * never cached, and same-origin only: no CORS header, so another site's page
 * cannot read it. It names the token FILE this server read, never the token:
 *
 * - a source install (local-app/start.js): `tokenFile`, the file start.js
 *   read (it sets PACIOLI_APPROVER_TOKEN_FILE to it), or null when the token
 *   came from PACIOLI_APPROVER_TOKEN (`fromEnv`);
 * - a plugin install (PACIOLI_INSTALL_MODE=plugin, or PACIOLI_SETUP_CLAIM_FILE
 *   set, as the plugin's launcher does): no path; `setup`, the relative URL
 *   of the setup page with its reset steps.
 *
 * `platform` (the server's) picks the clipboard command the page shows.
 */
function signInHelp(ctx: RouteContext) {
  const token = process.env.PACIOLI_APPROVER_TOKEN?.trim() ?? '';
  // A plugin install: the flag, or the setup claim file its launcher sets
  // (whichever lands first; the plugin's /setup is on exactly when it is set).
  const plugin =
    process.env.PACIOLI_INSTALL_MODE?.trim() === 'plugin' ||
    Boolean(process.env.PACIOLI_SETUP_CLAIM_FILE?.trim());
  const file = process.env.PACIOLI_APPROVER_TOKEN_FILE?.trim() || null;
  // A path that is (or holds) the token itself is never sent.
  const safeFile =
    !plugin && file && !(token && file.includes(token)) ? file : null;
  const body = JSON.stringify({
    mode: plugin ? 'plugin' : 'source',
    tokenFile: safeFile,
    fromEnv: !plugin && !safeFile && Boolean(token),
    setup: plugin ? 'setup' : null,
    platform: process.platform,
  });
  ctx.res.writeHead(200, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
  });
  ctx.res.end(body);
}

export function register(router: Router) {
  router.get('/api/sign-in-help', signInHelp, { concurrent: true });
  router.get('/', index, { concurrent: true });
  router.get('/assets/:file', asset, { concurrent: true });
  router.route('HEAD', '/', index, { concurrent: true });
  router.route('HEAD', '/assets/:file', asset, { concurrent: true });
}
