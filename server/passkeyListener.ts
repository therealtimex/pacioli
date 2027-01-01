/**
 * Issue 360, part 6: the approval listener, the only place where a passkey is
 * made or used. It is a second way in, on a port of its own and off unless
 * the System admin turns it on (PACIOLI_APPROVAL_PORT), and it can be reached
 * only through the web server whose certificate the owner has set:
 *
 * 1. The connection shows a client certificate that the System admin has
 *    listed (server/approvalWebServers.ts) and some open company has set, and
 *    the request names that company's address. Otherwise nothing is answered,
 *    not even the page. The owner's setting alone opens nothing: before the
 *    first passkey, the owner's key makes it.
 * 2. After the sign-in it has to be that person's own company's certificate
 *    and address. Both before anything of the body is read.
 * 3. Only the routes listed here exist. The rest of Pacioli doesn't.
 *
 * So a program on this machine that can read the owner's key and the data
 * folder can't reach the listener itself: it doesn't have the web server's
 * private key. It could still go through the web server's front, as any
 * browser does, and before there is a passkey register the first one. So the
 * machine that runs Pacioli and the agents must not reach that front
 * (server/README.md says how to see to it).
 * The address a request comes from is never asked for; it proves nothing.
 */
import type http from 'http';
import https from 'https';
import type { AddressInfo } from 'net';
import path from 'path';
import type { TLSSocket } from 'tls';
import {
  approvalAddress,
  newCertificateUsed,
} from '../agent-tools/approvalAddress';
import {
  ApproverWho,
  authorizeApproverWho,
  credentialOf,
} from '../agent-tools/approverHttp';
import { CompanyContext, runInCompany } from '../agent-tools/companyContext';
import { httpStatusFor, toAgentToolError } from '../agent-tools/errors';
import { serialized } from '../agent-tools/invoke';
import type { ApprovalAddress } from '../agent-tools/passkeyViewTypes';
import { TlsPair, tlsPairIn } from './approvalTls';
import {
  NoWebServers,
  NoWebServersError,
  WEB_SERVERS_FILE,
  webServersIn,
} from './approvalWebServers';
import { companies } from './companies';
import type { ApprovalListenerConfig } from './config';
import { HttpError, RouteContext, Router, sendLast } from './http';
import { refuseInCopy } from './copyGuard';
import { admitOwnersPassword } from './ownerPasswordMay';
import { passkeyGuard, refusalOf } from './passkeyGuard';
import { assertPhoneSignIn, ByAddress, noteReached } from './phoneDoor';
import { DEVICE_ROUTES, register } from './routes/device';

/**
 * What the pages on a device need of the main server, each as it is there.
 * A route that isn't named doesn't exist on the listener, one added later
 * neither.
 */
export const HANDED_ON: readonly [method: string, pattern: string][] = [
  ['GET', '/'],
  ['GET', '/assets/:file'],
  ['GET', '/api/session'],
  ['GET', '/api/approvals/whoami'],
  ['GET', '/api/approvals'],
  // Before the next one, which would take them for a request's id.
  ['GET', '/api/approvals/settings'],
  ['GET', '/api/approvals/credentials'],
  ['GET', '/api/approvals/:id'],
  // What a request's page says beside the request: how many decimals the
  // company has, and the documents that the request belongs with.
  ['GET', '/api/view/company'],
  ['GET', '/api/view/document/:schemaName/:name'],
  // The papers that a person reads before they decide.
  ['GET', '/api/view/sources/:schemaName/:name'],
  ['GET', '/api/view/source-file/:sha256'],
  // Refusing needs no passkey. Approving here without one is refused too.
  ['POST', '/api/approvals/:id/decide'],
  // Issue 268: it only stops. What a passkey approved is refused here too.
  ['POST', '/api/approvals/:id/withdraw'],
  // And what became of its money; it approves and posts nothing.
  ['POST', '/api/approvals/:id/money'],
  ['POST', '/api/approvals/changes/discard'],
  // Issue 414 U3.2a: an approver's name and password, over https only, and
  // whether their browser still waits for the owner (server/phoneDoor.ts).
  ['POST', '/api/sign-in'],
  ['GET', '/api/my-sign-in/waiting'],
  // And signing out there, of a browser that waits and of one that is in:
  // a password lets in also a borrowed phone (core-dev's S3).
  ['POST', '/api/my-sign-in/waiting/sign-out'],
  ['POST', '/api/my-sign-in/sign-out'],
];

export interface ApprovalListener {
  /** Null: it isn't up, and `problem` says why. */
  port: number | null;
  host: string;
  /** Also while it is up, if the list of web servers no longer counts. */
  problem: string | null;
  /** The same as a code, for the page's own words. */
  why: ListenerProblem | null;
  /** Its own certificate, which the web server has to trust. */
  certificate: string | null;
  fingerprint: string | null;
  close: () => Promise<void>;
}

export type ListenerProblem = NoWebServers | 'PORT_TAKEN' | 'NOT_STARTED';

let current: ApprovalListener | null = null;
/** Null: the System admin hasn't turned it on. */
export const approvalListener = () => current;

const NOT_HERE =
  'Approvals are signed only through the web server that the owner has set. This connection, or the address it asks for, is another one.';

const certificateOf = (req: http.IncomingMessage): string | null =>
  (req.socket as TLSSocket).getPeerCertificate?.()?.fingerprint256 || null;

/** Whether it comes through this company's web server, by its own address. */
function comesBy(address: ApprovalAddress, req: http.IncomingMessage) {
  const certificate = certificateOf(req);
  if (!certificate || !address.origin) return false;
  if (
    certificate !== address.certificate &&
    certificate !== address.oldCertificate
  )
    return false;
  if (req.headers.host?.toLowerCase() !== new URL(address.origin).host)
    return false;
  const { origin } = req.headers;
  // A browser names it with every write.
  return origin === undefined
    ? req.method === 'GET' || req.method === 'HEAD'
    : origin === address.origin;
}

/**
 * In the company's turn: outside it, an address could be read that a request
 * is only trying out (passkeyChanges.ts).
 */
const addressOf = (company: CompanyContext) =>
  runInCompany(company, async () => {
    const fyo = company.fyo();
    return fyo ? await serialized(() => approvalAddress(fyo)) : null;
  });

/** Every company whose own web server and address this request came by. */
async function companiesBy(req: http.IncomingMessage): Promise<ByAddress[]> {
  const out: ByAddress[] = [];
  for (const company of companies()) {
    const address = await addressOf(company);
    if (address && comesBy(address, req)) out.push({ company, address });
  }
  return out;
}

/** Refused in the shape that the page's sign-in reads. */
function signedInAs(req: http.IncomingMessage): ApproverWho {
  try {
    return authorizeApproverWho(req.headers, 'device').who;
  } catch (error) {
    const { code, message } = toAgentToolError(error);
    throw new HttpError(httpStatusFor(code), code, message);
  }
}

/** After the sign-in: this company's own way in, and somebody who approves. */
async function admit(
  req: http.IncomingMessage,
  company: CompanyContext
): Promise<void> {
  const fyo = company.fyo();
  if (!fyo)
    throw new HttpError(
      503,
      'core_not_ready',
      'The company file is still opening; retry shortly'
    );
  await serialized(async () => {
    const address = await approvalAddress(fyo);
    if (!comesBy(address, req))
      throw new HttpError(403, 'other_address', NOT_HERE);
    const who = signedInAs(req);
    const certificate = certificateOf(req)!;
    if (address.oldCertificate && certificate === address.certificate)
      await newCertificateUsed(
        fyo,
        certificate,
        who.kind === 'owner' ? credentialOf(who) : who.fullName
      );
  });
}

/**
 * Issue 414 U3.2a: the sign-in page's first question at the phone address.
 * The computer's answer names the token's file and its platform: none of
 * that here, so the key's help says what it said before. A password is asked
 * for first, whoever has one: the answer tells nobody whether an approver
 * has one.
 */
export function phoneSignInHelp(ctx: RouteContext): void {
  const body = JSON.stringify({
    mode: 'source',
    tokenFile: null,
    fromEnv: false,
    setup: null,
    platform: '',
    password: true,
  });
  ctx.res.writeHead(200, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'x-content-type-options': 'nosniff',
  });
  ctx.res.end(body);
}

/** The listener's own router, in the main one's queue. */
export function deviceRouter(main: Router): Router {
  const router = new Router(main);
  for (const [method, pattern] of HANDED_ON)
    router.handOn(main, method, pattern);
  router.get('/api/sign-in-help', phoneSignInHelp, {
    concurrent: true,
    noCompany: true,
  });
  register(router, main);
  router.admitBy(admit);
  router.askSignInBy((req) => assertPhoneSignIn(req, companiesBy));
  router.checkWrites(refuseInCopy);
  router.checkPasswords(admitOwnersPassword);
  const guard = passkeyGuard(main);
  router.guardWrites((route, ctx, run) =>
    DEVICE_ROUTES.has(`${route.method} ${route.pattern}`)
      ? run()
      : guard(route, ctx, run)
  );
  return router;
}

/** For the System admin, once for each in a row: anyone can knock. */
let lastRefused: string | null = null;
function logRefused(certificate: string, why: string) {
  const what = `${certificate} ${why}`;
  if (what === lastRefused) return;
  lastRefused = what;
  // eslint-disable-next-line no-console
  console.error(
    `[pacioli] approval listener: refused a connection: ${why.replace(
      /\.$/,
      ''
    )}. Its certificate: ${certificate}`
  );
}

/**
 * Why this connection doesn't come in, or null. The list is read for each
 * request: a web server keeps its connections open, and a line taken out ends
 * them too.
 */
async function whyNot(
  listed: () => Set<string>,
  req: http.IncomingMessage
): Promise<string | null> {
  const certificate = certificateOf(req);
  if (!certificate) return 'it shows no certificate';
  try {
    if (!listed().has(certificate))
      return "the System admin's list doesn't have it; add it only if it is your own web server's";
  } catch (error) {
    if (!(error instanceof NoWebServersError)) throw error;
    return error.message;
  }
  const by = await companiesBy(req);
  noteReached(
    req,
    by.map(({ company }) => company)
  );
  return by.length
    ? null
    : 'no company has set it for the address that was asked for';
}

async function answer(
  router: Router,
  listed: () => Set<string>,
  req: http.IncomingMessage,
  res: http.ServerResponse
) {
  // Issue 414 U3.2a: https only, and nothing kept by a cache, on every
  // answer, a refusal too, whatever a route says of itself.
  onEveryAnswer(res, {
    'strict-transport-security': 'max-age=31536000',
    'cache-control': 'no-store',
  });
  try {
    const why = await whyNot(listed, req);
    if (why !== null) {
      logRefused(certificateOf(req) ?? 'none', why);
      const error = { code: 'other_address', message: NOT_HERE };
      sendLast(res, 403, { error }, req);
      return;
    }
  } catch (error) {
    const { status, payload } = refusalOf(error);
    sendLast(res, status, payload, req);
    return;
  }
  // Nobody shows the page inside another one, to have it clicked.
  res.setHeader('content-security-policy', "frame-ancestors 'none'");
  res.setHeader('x-frame-options', 'DENY');
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('referrer-policy', 'no-referrer');
  await router.handle(req, res);
}

/**
 * These headers on every answer, over what a route set itself. A route's own
 * ones are taken out only when it gives them to writeHead as an object; given
 * as an array of pairs they would go beside these. No route here does that
 * (core-dev's S4).
 */
function onEveryAnswer(
  res: http.ServerResponse,
  headers: Record<string, string>
): void {
  const writeHead = res.writeHead.bind(res) as (...a: unknown[]) => unknown;
  res.writeHead = ((...args: unknown[]) => {
    for (const a of args)
      if (a && typeof a === 'object' && !Array.isArray(a))
        for (const name of Object.keys(a))
          if (name.toLowerCase() in headers)
            delete (a as Record<string, unknown>)[name];
    for (const [name, value] of Object.entries(headers))
      res.setHeader(name, value);
    return writeHead(...args);
  }) as typeof res.writeHead;
}

const PORT_TAKEN =
  "Another program holds the approval port. Don't type your recovery code or the owner's key on the approval pages until this is solved.";

function listProblem(listed: () => Set<string>): NoWebServersError | null {
  try {
    listed();
    return null;
  } catch (error) {
    if (error instanceof NoWebServersError) return error;
    throw error;
  }
}

/**
 * Starts it. If it can't, the rest of Pacioli runs on: approvals wait, and
 * Home says why.
 */
export async function startApprovalListener(
  main: Router,
  {
    host,
    port,
    webServers = () => webServersIn(WEB_SERVERS_FILE),
  }: ApprovalListenerConfig,
  dbPath: string
): Promise<ApprovalListener> {
  const down = (
    why: ListenerProblem,
    problem: string,
    pair?: TlsPair
  ): ApprovalListener => {
    // eslint-disable-next-line no-console
    console.error(`[pacioli] approval listener not started: ${problem}`);
    return (current = {
      host,
      problem,
      why,
      port: null,
      certificate: pair?.cert ?? null,
      fingerprint: pair?.fingerprint ?? null,
      close: () => {
        current = null;
        return Promise.resolve();
      },
    });
  };
  if (dbPath === ':memory:')
    return down(
      'NOT_STARTED',
      'a company in memory has no folder to keep its key in'
    );
  let pair: TlsPair;
  try {
    pair = tlsPairIn(path.dirname(dbPath));
  } catch (error) {
    return down('NOT_STARTED', (error as Error).message);
  }
  const noList = listProblem(webServers);
  if (noList) return down(noList.why, noList.message, pair);
  const router = deviceRouter(main);
  const server = https.createServer(
    {
      key: pair.key,
      cert: pair.cert,
      // Any certificate is let through here and judged by its fingerprint
      // above. That its holder has the key is proved in the handshake.
      requestCert: true,
      rejectUnauthorized: false,
    },
    (req, res) => void answer(router, webServers, req, res)
  );
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, () => {
        server.off('error', reject);
        resolve();
      });
    });
  } catch (error) {
    // Whoever may start programs here could hold the port and pose as the
    // listener. It can use nothing that is typed there; the page says so.
    return (error as NodeJS.ErrnoException).code === 'EADDRINUSE'
      ? down('PORT_TAKEN', PORT_TAKEN, pair)
      : down('NOT_STARTED', (error as Error).message, pair);
  }
  return (current = {
    host,
    port: (server.address() as AddressInfo).port,
    get problem() {
      return listProblem(webServers)?.message ?? null;
    },
    get why() {
      return listProblem(webServers)?.why ?? null;
    },
    certificate: pair.cert,
    fingerprint: pair.fingerprint,
    close: async () => {
      current = null;
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        (
          server as unknown as { closeAllConnections?: () => void }
        ).closeAllConnections?.();
      });
    },
  });
}
