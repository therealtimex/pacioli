/**
 * The approval UI (ui/, built by `yarn ui:build` or local-app/build.mjs):
 *
 *   GET /               ui/dist/index.html
 *   GET /assets/<file>  ui/dist/assets/<file> (hashed names; one level only)
 *   GET /pdf-frame/<file>        the PDF viewer's frame (#36): its page,
 *                                script and styles, under frameCsp()
 *   GET /pdf-frame/pdfjs/<file>  pdf.js: pdf.min.mjs, pdf.worker.min.mjs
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
import { companies } from '../companies';
import { companySetupPending } from '../companySetup';
import { takesPasswords } from '../users';
import { redirectToSetup } from './setup';

const DEFAULT_UI_DIR = path.resolve(__dirname, '..', '..', 'ui', 'dist');

export function uiDir(env: NodeJS.ProcessEnv = process.env): string {
  return path.resolve(env.PACIOLI_UI_DIR?.trim() || DEFAULT_UI_DIR);
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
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
 * `img-src blob:` (#36): a source image the page fetched with the token is
 * shown from a blob URL (only this page's own scripts make them). A PDF is
 * drawn in the PDF frame, this server's own page (`frame-src 'self'`).
 */
export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "frame-src 'self'",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'",
].join('; ');

/**
 * The PDF frame's own policy (#36, ui/pdf-frame/). It runs sandboxed
 * (allow-scripts only: an opaque origin) and may load its own script and
 * styles and pdf.js from this server, start a worker from a blob (which
 * imports pdf.worker from this server), and draw images from blob: or data:
 * URLs. Nothing else: no connect-src (no fetch, XHR or WebSocket), no
 * frames, objects, fonts or media by URL (default-src 'none'), no form
 * submission, no <base>.
 *
 * This server is named by its address as well as 'self': in an opaque
 * origin, WebKit matches 'self' to nothing (it refused the frame's own
 * script), and a blob worker's 'self' is opaque everywhere. The address is
 * the Host the browser asked for, used only when it is a plain host[:port];
 * otherwise 'self' alone (the frame then runs in Chrome and Firefox only).
 */
const HOST =
  /^(?:[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*|\[[0-9A-Fa-f:.]+\])(?::\d{1,5})?$/;

export function frameCsp(host?: string): string {
  const self = host && HOST.test(host) ? `'self' http://${host}` : "'self'";
  return [
    "default-src 'none'",
    `script-src ${self}`,
    `worker-src blob: ${self}`,
    `style-src ${self}`,
    'img-src blob: data:',
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
}

function send(
  ctx: RouteContext,
  file: string,
  cache: string,
  extra: Record<string, string> = {}
) {
  const body = fs.readFileSync(file);
  ctx.res.writeHead(200, {
    'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream',
    'content-length': body.length,
    'cache-control': cache,
    'content-security-policy': CSP,
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    ...extra,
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

/** The PDF frame's files (ui/pdf-frame/, copied by ui/build.mjs). */
const FRAME_FILES = new Set([
  'pdf-frame.html',
  'pdf-frame.js',
  'pdf-frame.css',
]);
/** pdf.js, as shipped: these two only (no sandbox, viewer, maps or fonts). */
const PDFJS_FILES = new Set(['pdf.min.mjs', 'pdf.worker.min.mjs']);

function frameFile(dir: string, name: string, allowed: Set<string>) {
  const file = path.join(uiDir(), dir, name);
  return allowed.has(name) && fs.existsSync(file) && fs.statSync(file).isFile()
    ? file
    : null;
}

function noSuchFile(ctx: RouteContext) {
  sendJson(ctx.res, 404, {
    error: { code: 'not_found', message: 'No such file' },
  });
}

function pdfFrame(ctx: RouteContext) {
  const file = frameFile('pdf-frame', ctx.params.file, FRAME_FILES);
  if (!file) return noSuchFile(ctx);
  send(ctx, file, 'no-cache', {
    'content-security-policy': frameCsp(ctx.req.headers.host),
  });
}

/**
 * pdf.js modules, imported by the sandboxed frame. Its origin is opaque, so
 * a module import is a CORS request (Origin: null): they answer any origin.
 * They are the published pdf.js files, the same for everyone: no token, no
 * company data.
 */
function pdfjsFile(ctx: RouteContext) {
  const file = frameFile(
    path.join('pdf-frame', 'pdfjs'),
    ctx.params.file,
    PDFJS_FILES
  );
  if (!file) return noSuchFile(ctx);
  send(ctx, file, 'no-cache', {
    'content-security-policy': frameCsp(ctx.req.headers.host),
    'access-control-allow-origin': '*',
    'cross-origin-resource-policy': 'cross-origin',
  });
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
 *
 * `password` (issue 414): the page asks for a name and a password first.
 */
async function signInHelp(ctx: RouteContext) {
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
    // Never a reason for the page not to open: then it asks for the key.
    password: await takesPasswords(companies()).catch(() => false),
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
  router.get('/api/sign-in-help', signInHelp, {
    concurrent: true,
    noCompany: true,
  });
  router.get('/', index, { concurrent: true, noCompany: true });
  router.get('/assets/:file', asset, { concurrent: true, noCompany: true });
  router.get('/pdf-frame/:file', pdfFrame, {
    concurrent: true,
    noCompany: true,
  });
  router.get('/pdf-frame/pdfjs/:file', pdfjsFile, {
    concurrent: true,
    noCompany: true,
  });
  router.route('HEAD', '/', index, { concurrent: true });
  router.route('HEAD', '/assets/:file', asset, { concurrent: true });
}
