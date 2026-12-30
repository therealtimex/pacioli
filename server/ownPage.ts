/**
 * Which requests may come from where (the Lead, 28 December 2026): a page of
 * another address, open in the owner's browser, can send Pacioli on this
 * computer a request without asking first when it carries no key in a header
 * and only a simple type. It can't read the answer, but whatever the route
 * counts, records or runs happens. So the routes that answer without a key
 * and count, record or run ask here first (testKeylessRoutes.spec.ts lists
 * every route that answers without a key, and goes red at a new one).
 *
 * A browser says where a request comes from: `Origin` on every POST, and
 * `Sec-Fetch-Site` to this computer's names. Pacioli's own page, in a browser
 * or in RealTimeX's frame, asks its own origin, so both say this server. A
 * program sends neither.
 */
import type http from 'http';
import { HttpError } from './http';
import { openRelease, useRelease } from './keyRelease';
import type { OpenRelease } from './keyRelease';
import { throughWebServer } from 'utils/throughWebServer';

/**
 * The names Pacioli may be asked under here: only the loopback address, with
 * its port or without (a browser leaves out port 80).
 */
export const LOOPBACK_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d{1,5})?$/i;

export const FROM_ANOTHER_SITE = 'from_another_site';

/**
 * `browserOnly`: only a script on Pacioli's own page, in a browser (the
 * first-run claim: it shows the approver token once).
 * `notFromAnotherSite`: also a program, which says nothing of where it comes
 * from; never a page of another origin (another site, another port, a
 * sandboxed frame's `null`). A name that isn't the loopback address is
 * refused, since a page under a name made to point here is "same-origin" to
 * itself; but not with `anyHost` (the right agent key, behind a proxy), and
 * with `hostOnlyForBrowsers` only for a request that says where it comes
 * from: a program under another name keeps the answers it had.
 */
export function assertOwnPage(
  req: http.IncomingMessage,
  mode: 'browserOnly' | 'notFromAnotherSite',
  {
    anyHost = false,
    hostOnlyForBrowsers = false,
    refused,
  }: {
    anyHost?: boolean;
    hostOnlyForBrowsers?: boolean;
    refused?: HttpError;
  } = {}
): void {
  const { headers } = req;
  const host = headers.host ?? '';
  const site = headers['sec-fetch-site'];
  const origin = headers.origin;
  const own = `http://${host.toLowerCase()}`;
  const fits =
    mode === 'browserOnly'
      ? site === 'same-origin' && origin?.toLowerCase() === own
      : (site === undefined || site === 'same-origin' || site === 'none') &&
        (origin === undefined || origin.toLowerCase() === own);
  const fromBrowser = origin !== undefined || site !== undefined;
  const hostAsked = !anyHost && (fromBrowser || !hostOnlyForBrowsers);
  if (fits && (!hostAsked || LOOPBACK_HOST.test(host))) return;
  throw (
    refused ??
    new HttpError(
      403,
      FROM_ANOTHER_SITE,
      'Refused: only Pacioli’s own page, or a program on this computer, may ask this.'
    )
  );
}

/** A name of this computer, as in a Host or an Origin (`name[:port]`). */
const isLoopback = (host: string) => LOOPBACK_HOST.test(host);
/** `name:port`, with port 80 where none is written. */
const withPort = (host: string) =>
  /:\d{1,5}$/.test(host) ? host : `${host}:80`;

/**
 * The sign-in's own rule (the Lead, 28 December 2026, 22:07Z; 339177b3's).
 * There a page can only make somebody wait, while somebody who comes in
 * through a web server under another name must go on signing in. So it
 * refuses in three cases only:
 * 1. `Origin: null` (a sandboxed frame, a file);
 * 2. `Sec-Fetch-Site` is there and is neither `same-origin` nor `none`;
 * 3. Host and Origin are both names of this computer, but not the same
 *    (port included, none = 80).
 * Everything else passes. The exact type application/json does the rest: a
 * page can't send it to another site without asking first, and Pacioli never
 * agrees (testKeylessRoutes.spec.ts holds both).
 */
export function assertSignInNotFromAnotherSite(
  req: http.IncomingMessage
): void {
  const { headers } = req;
  const site = headers['sec-fetch-site'];
  const origin = headers.origin;
  const host = (headers.host ?? '').toLowerCase();
  const refuse = () =>
    new HttpError(
      403,
      FROM_ANOTHER_SITE,
      'Refused: only Pacioli’s own page, or a program, may sign in here.'
    );
  if (origin === 'null') throw refuse();
  if (site !== undefined && site !== 'same-origin' && site !== 'none')
    throw refuse();
  if (origin === undefined) return;
  let from: string;
  try {
    from = new URL(origin).host.toLowerCase();
  } catch {
    return;
  }
  if (isLoopback(host) && isLoopback(from) && withPort(from) !== withPort(host))
    throw refuse();
}

/**
 * Where a key may go: `null`, a browser on this computer; else a request that
 * came through a web server while the owner's release is open
 * (server/keyRelease.ts). It is used up only at the showing (`spendRelease`).
 */
export type KeyGate = OpenRelease | null;

/**
 * An answer that shows the owner's key goes only to this computer: a request
 * that came through a web server is refused, with what to do on a server (a
 * tunnel from one's own computer, and the page on that side), unless the
 * owner's release is open. The refusal never says whether one is open.
 */
export function assertNotThroughWebServer(
  req: http.IncomingMessage,
  { code, shows, page }: { code: string; shows: string; page: string }
): KeyGate {
  if (!throughWebServer(req.headers)) return null;
  const open = openRelease();
  if (open) return open;
  throw webServerRefusal(req, { code, shows, page });
}

/**
 * The refusal through a web server, word for word the same whether a release
 * is open, missing, or (at the first key) its phrase was wrong (D3).
 */
export function webServerRefusal(
  req: http.IncomingMessage,
  { code, shows, page }: { code: string; shows: string; page: string }
): HttpError {
  const port = req.socket.localPort ?? 7430;
  const tunnel = `ssh -L ${port}:127.0.0.1:${port} you@the-server`;
  const at = `http://127.0.0.1:${port}${page}`;
  return new HttpError(
    403,
    code,
    `Pacioli cannot show ${shows} at this web address without one-time permission. Nothing was changed. If this address is your only way in, follow ‘Show keys once’ in the README, then try again here. Otherwise, open Pacioli in a browser on the computer where it runs. Technical help if you can sign in to the server running Pacioli: from your own computer, open a tunnel (${tunnel}), then open ${at} in your browser.`,
    { tunnel, page: at }
  );
}

/**
 * Just before the key is shown, after every other check (D2): a release is
 * used up here, and the time goes into the act's record. Nothing for a
 * browser on this computer.
 */
export function spendRelease(
  gate: KeyGate,
  /** Whose keys: a company's id. */
  company: string
): { throughWebServerAt: string } | Record<string, never> {
  if (!gate) return {};
  return { throughWebServerAt: useRelease(gate, company).shownAt };
}

/** A company's keys (making a company, showing its key, a copy's new keys). */
export const KEYS_THROUGH_WEB_SERVER = {
  code: 'keys_through_web_server',
  shows: "a company's approver key",
  page: '/',
};
