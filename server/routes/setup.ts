/**
 * First run of a plugin install (Spike 07 WP3): show the Human the approver
 * token once, in the browser, and never again.
 *
 * On only when PACIOLI_SETUP_CLAIM_FILE is set; local-app/start.js sets it
 * in plugin mode, to <data dir>/approver.claimed. A developer install has no
 * /setup: its person reads <data dir>/approver.token.
 *
 *   GET  /                 → 302 /setup while the token has not been shown
 *   GET  /setup            the page (static: no token, no company data)
 *   GET  /setup/:file      its script and stylesheet
 *   GET  /api/setup        { firstRun: "pending" | "shown", shownAt, dataDir (~/…) }
 *   POST /api/setup/claim  { token, shownAt }, exactly once
 *
 * The claim:
 *   - answers only a same-origin request from a browser page: Sec-Fetch-Site
 *     "same-origin", and an Origin that is this server on the loopback
 *     address. A page on another site cannot read the answer, and an
 *     Authorization header (an agent's credential) is refused;
 *   - refuses a request that came through a web server (it says so in a
 *     forwarding header): the token is for a browser on this computer only.
 *     On a server the Human opens a tunnel and the page on their own side;
 *   - creates approver.claimed with O_EXCL and mode 0600 *before* answering.
 *     Two requests cannot both get the token, and a failed answer loses it
 *     rather than showing it twice (reset below);
 *   - after that answers 410 already_shown with the time, and /api/health and
 *     the page say when it was shown. A Human who finds it already shown
 *     knows someone else took it.
 *
 * Reset needs the data folder, which is the point: move approver.claimed away
 * to show the same token again (read at each request: no restart). Or stop the
 * app, move approver.token and approver.claimed away for a new token, start it
 * (what that ends: APPROVALS.md, "Token rotation"). The page says both.
 *
 * What this does not stop: an agent running as the same OS user can forge
 * the browser headers, or read approver.token from the data folder. That is
 * the case APPROVALS.md says token separation does not defend; here it at
 * least leaves the token marked as shown, which the Human sees.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { approverToken } from 'agent-tools/approvals';
import { runInCompany } from 'agent-tools/companyContext';
import { mainCompany } from '../companies';
import { HttpError, RouteContext, Router, sendJson } from '../http';
import {
  assertNotThroughWebServer,
  assertOwnPage,
  spendRelease,
  webServerRefusal,
} from '../ownPage';
import type { KeyGate } from '../ownPage';
import { phraseOpens, releaseNotShown } from '../keyRelease';
import { fromThisComputer } from 'utils/throughWebServer';

const PAGE_DIR = path.resolve(__dirname, '..', 'setup');
const FILES: Record<string, string> = {
  'setup.js': 'text/javascript; charset=utf-8',
  'setup.css': 'text/css; charset=utf-8',
};
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "connect-src 'self'",
  "img-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'",
].join('; ');

export interface SetupState {
  firstRun: 'pending' | 'shown';
  shownAt: string | null;
}

export function claimFile(env: NodeJS.ProcessEnv = process.env): string | null {
  const file = env.PACIOLI_SETUP_CLAIM_FILE?.trim();
  return file ? path.resolve(file) : null;
}

/** The first-run state, or null when this install has no /setup. */
export function setupState(
  env: NodeJS.ProcessEnv = process.env
): SetupState | null {
  const file = claimFile(env);
  if (!file) {
    return null;
  }

  // lstat, not exists: a dangling link is something there, as the claim's
  // O_EXCL create sees it (it refuses it), so the page must say shown too.
  if (!lstatOrNull(file)) {
    return { firstRun: 'pending', shownAt: null };
  }

  let shownAt: string | null = null;
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as {
      shownAt?: unknown;
    };
    shownAt = typeof parsed.shownAt === 'string' ? parsed.shownAt : null;
  } catch {
    // An unreadable marker still means shown: never show the token twice.
  }

  return { firstRun: 'shown', shownAt };
}

function lstatOrNull(file: string): fs.Stats | null {
  try {
    return fs.lstatSync(file);
  } catch {
    return null;
  }
}

/** The home folder as ~, so the answer does not carry the OS user name. */
export function tildeHome(p: string, home: string = os.homedir()): string {
  // HOME as given and as resolved: the data folder is a resolved path, and
  // HOME itself may hold a symbolic link (/tmp → /private/tmp on macOS).
  let real = home;
  try {
    real = fs.realpathSync.native(home);
  } catch {
    // HOME does not exist: compare with it as given
  }
  for (const h of [home, real]) {
    if (p === h || p.startsWith(h + path.sep)) return '~' + p.slice(h.length);
  }
  return p;
}

export function setupPending(env: NodeJS.ProcessEnv = process.env): boolean {
  return setupState(env)?.firstRun === 'pending';
}

function requireSetup(): string {
  const file = claimFile();
  if (!file) {
    throw new HttpError(
      404,
      'not_found',
      'This install has no first-run setup'
    );
  }

  return file;
}

function send(ctx: RouteContext, body: Buffer | string, type: string) {
  const buf = typeof body === 'string' ? Buffer.from(body) : body;
  ctx.res.writeHead(200, {
    'content-type': type,
    'content-length': buf.length,
    'cache-control': 'no-store',
    'content-security-policy': CSP,
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
  });
  ctx.res.end(ctx.method === 'HEAD' ? undefined : buf);
}

function page(ctx: RouteContext) {
  requireSetup();
  send(
    ctx,
    fs.readFileSync(path.join(PAGE_DIR, 'setup.html')),
    'text/html; charset=utf-8'
  );
}

function pageFile(ctx: RouteContext) {
  requireSetup();
  const type = FILES[ctx.params.file];
  if (!type) {
    throw new HttpError(404, 'not_found', 'No such file');
  }

  send(ctx, fs.readFileSync(path.join(PAGE_DIR, ctx.params.file)), type);
}

function state() {
  const file = requireSetup();
  return { ...setupState()!, dataDir: tildeHome(path.dirname(file)) };
}

/**
 * Only a script on this server's own page, in a browser, may claim: on this
 * computer, or through a web server with the owner's release and its phrase
 * (server/keyRelease.ts).
 */
function assertMayClaim(ctx: RouteContext): KeyGate {
  const { headers } = ctx.req;
  if (headers.authorization !== undefined) {
    throw new HttpError(
      403,
      'setup_not_for_agents',
      'The first-run setup takes no credentials. It is for the Human, in the browser; agents must not call it.'
    );
  }

  const browserOnly = new HttpError(
    403,
    'setup_browser_only',
    'Open Pacioli in RealTimeX (or at /setup in a browser) on the computer that runs Pacioli to see the approver token.'
  );
  // A socket from elsewhere: never (the listener binds 127.0.0.1 only today;
  // core-dev, v0.4.94).
  if (!fromThisComputer(ctx.req.socket.remoteAddress ?? '')) throw browserOnly;

  // Shown already: said before anything about a web server, so nothing
  // changes for an owner who has the key, at the computer or through one;
  // still only to the page in a browser.
  if (setupState()?.firstRun === 'shown') {
    assertOwnPage(ctx.req, 'browserOnly', { refused: browserOnly });
    throw alreadyShown();
  }

  const body = ctx.body as { confirm?: unknown; release?: unknown } | undefined;
  const confirmed = body?.confirm === 'show-once';
  const gate = assertNotThroughWebServer(ctx.req, CLAIM_THROUGH_WEB_SERVER);
  if (gate) {
    // Through a web server the first key has no sign-in behind it. Whatever
    // is wrong gets the one refusal, as with no release at all: nobody learns
    // that one is open (D3). The phrase is compared last, so a program's or
    // another site's request can't use up the wrong tries.
    if (!isOwnPage(ctx.req) || !confirmed || !phraseOpens(gate, body?.release))
      throw webServerRefusal(ctx.req, CLAIM_THROUGH_WEB_SERVER);
    return gate;
  }

  // The same check as the sign-in's and the agent's tools' (server/ownPage.ts).
  assertOwnPage(ctx.req, 'browserOnly', { refused: browserOnly });
  if (!confirmed)
    throw new HttpError(
      400,
      'confirm_required',
      'Send { "confirm": "show-once" }'
    );
  return gate;
}

function isOwnPage(req: RouteContext['req']): boolean {
  try {
    assertOwnPage(req, 'browserOnly');
    return true;
  } catch {
    return false;
  }
}

const CLAIM_THROUGH_WEB_SERVER = {
  code: 'setup_through_web_server',
  shows: 'the approver token',
  page: '/setup',
};

function alreadyShown(): HttpError {
  const shown = setupState();
  return new HttpError(
    410,
    'already_shown',
    `The approver token was already shown${
      shown?.shownAt ? ` at ${shown.shownAt}` : ''
    }. Pacioli shows it once.`
  );
}

function claim(ctx: RouteContext) {
  const file = requireSetup();
  const gate = assertMayClaim(ctx);

  // #46 (lead r50/r52): the setup page is main's by design, and this route
  // takes no token, so it reads main's approver token in main's own
  // context: with several companies open, a token read outside a request is
  // refused (approvals.ts).
  const token = runInCompany(mainCompany(), approverToken);
  if (!token) {
    throw new HttpError(
      503,
      'approver_not_configured',
      'The server has no approver token'
    );
  }

  // Shown already: refused before a release is used up (D2).
  if (setupState()?.firstRun === 'shown') throw alreadyShown();
  const through = spendRelease(gate, 'main');
  const shownAt = new Date().toISOString();
  try {
    fs.writeFileSync(file, JSON.stringify({ shownAt, ...through }) + '\n', {
      flag: 'wx',
      mode: 0o600,
    });
  } catch (error) {
    releaseNotShown(gate);
    if ((error as NodeJS.ErrnoException).code === 'EEXIST')
      throw alreadyShown();
    throw error;
  }

  sendJson(ctx.res, 200, { token, shownAt });
}

/** GET / while the token has not been shown: the setup page instead. */
export function redirectToSetup(ctx: RouteContext): boolean {
  if (!setupPending()) {
    return false;
  }

  ctx.res.writeHead(302, { location: '/setup', 'cache-control': 'no-store' });
  ctx.res.end();
  return true;
}

export function register(router: Router) {
  router.get('/setup', page, { concurrent: true, noCompany: true });
  router.get('/setup/:file', pageFile, { concurrent: true, noCompany: true });
  router.get('/api/setup', state, { concurrent: true, noCompany: true });
  router.post('/api/setup/claim', claim, { concurrent: true, noCompany: true });
}
