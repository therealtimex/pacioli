/* eslint-disable no-console */
/**
 * Pacioli headless server: minimal JSON router on node:http.
 *
 * Stable API for route modules:
 *
 *   import { Router, HttpError } from 'server/http';
 *   export function register(router: Router) {
 *     router.post('/api/agent-tools/:tool', async ({ params, body, fyo }) => {
 *       ...
 *       return { ok: true };          // serialised as JSON, status 200
 *     });
 *   }
 *
 * - Handlers return a JSON-serialisable value, or write `res` themselves.
 * - `body` is the parsed JSON request body (`undefined` when empty).
 * - Throw `HttpError(status, code, message)` for client errors. fyo errors
 *   (ValidationError, NotFoundError, ...) map to their `statusCode`.
 * - Requests are handled one at a time (a single queue) unless the route is
 *   registered with `{ concurrent: true }`. fyo holds one SQLite connection
 *   and docs are multi-step async; serialising keeps a submit from
 *   interleaving with another write or a report read.
 * - While an approval is tried (issue 259), up to minutes for thousands of
 *   documents, that one connection holds postings that are then undone. A
 *   concurrent route that reads or writes a company's documents then would see
 *   them, or lose its write. GET /api/session writes who read: that is kept
 *   because it goes through `serialized` (agent-tools/invoke.ts), as every
 *   trial does. A new one has to as well; every other request holds that
 *   queue as a whole (issue 401, server/oneQueue.ts).
 */
import { decodePathPart, parseRequestTarget } from 'utils/requestTarget';
import {
  DATABASE_ERROR_MESSAGE,
  FILE_BUSY,
  FILE_BUSY_MESSAGE,
  isFileBusy,
  isRawDatabaseError,
  NotSavedError,
} from 'utils/sqlError';
import type { Fyo } from 'fyo';
import { BaseError } from 'fyo/utils/errors';
import http from 'http';
import { CompanyContext, runInCompany } from '../agent-tools/companyContext';
import {
  CompanyError,
  companiesOpening,
  isAgentKey,
  mainCompany,
  readCashiersFor,
  mainRefusal,
  resolveCompany,
} from './companies';
import { assertOwnPage, assertSignInNotFromAnotherSite } from './ownPage';
import { companySetupPending } from './companySetup';
import { INSTALLATION, recordAgentRefusal } from './agentRefusals';
import { isArchived } from './companyFolders';
import { AGENT_TOOLS_PREFIX, bearerOf } from '../agent-tools/http';
import { AgentToolError, httpStatusFor } from '../agent-tools/errors';
import { inOneTurn } from '../agent-tools/invoke';

export const MAX_BODY_BYTES = 1024 * 1024;

export interface RouteContext {
  req: http.IncomingMessage;
  res: http.ServerResponse;
  method: string;
  path: string;
  params: Record<string, string>;
  query: URLSearchParams;
  body: unknown;
  fyo: Fyo;
  /** Issue 360: it came in by the approval listener. */
  device: boolean;
}

export type RouteHandler = (ctx: RouteContext) => unknown;

export interface RouteOptions {
  /** Skip the request queue (read-only, cheap routes like /health). */
  concurrent?: boolean;
  /** A larger body than MAX_BODY_BYTES (#36: attach_source's base64 file). */
  maxBodyBytes?: number;
  /**
   * #46 P2 (verifier-2 r44 note 1): a route that takes no company token
   * (health, the page and its assets, setup, sign-in help). It belongs to no
   * company, so it answers whatever companies there are; queued, it runs on
   * main's queue, and `ctx.fyo` is main's.
   */
  noCompany?: boolean;
  /**
   * #68: an agent-tools route. A refused company token there
   * (`company_token_required`) is recorded for the owner
   * (server/agentRefusals.ts); the answer doesn't change.
   */
  agentSurface?: boolean;
  /**
   * The sign-in: answers without a key and counts, so it asks
   * server/ownPage.ts first, before the body is read, by its own rule (the
   * first-run claim asks by its own, in its own words).
   */
  fromHere?: boolean;
}

/**
 * Issue 360: stands before every write (server/passkeyGuard.ts). `run` is the
 * route's own handler; what the guard returns is the answer.
 */
export type WriteGuard = (
  route: { method: string; pattern: string; noCompany: boolean },
  ctx: RouteContext,
  run: () => Promise<unknown>
) => Promise<unknown>;

/** Issue 376: an answer in the place of a write that a copy refuses. */
export type WriteCheck = (
  method: string,
  pattern: string,
  fyo: Fyo
) => Promise<{ status: number; payload: unknown } | null>;

/**
 * Issue 414: before the handler of every route of a company, reads too: what
 * the owner's password opens (server/ownerPasswordMay.ts). It throws to refuse.
 */
export type PasswordCheck = (
  route: { method: string; pattern: string },
  ctx: RouteContext
) => Promise<void>;

/**
 * Issue 360: who may come in by this router, once the company is known and
 * before anything of the body is read. It throws to refuse.
 */
export type Admission = (
  req: http.IncomingMessage,
  company: CompanyContext
) => Promise<void>;

interface Route {
  method: string;
  pattern: string;
  regex: RegExp;
  keys: string[];
  handler: RouteHandler;
  options: RouteOptions;
}

export class HttpError extends Error {
  status: number;
  code: string;
  /** #64: what a refusal names (e.g. the pending approvals), if anything. */
  details?: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/**
 * #64: requests being served per company (resolved by token, not yet
 * answered). Archive waits for its company's count to reach 0 before it
 * closes the file.
 */
const inFlight = new Map<string, number>();
export function companyInFlight(id: string): number {
  return inFlight.get(id) ?? 0;
}

export class Router {
  #routes: Route[] = [];
  /** #46: one queue per company (one company: one queue, as before). */
  #queues = new Map<string, Promise<unknown>>();
  #guard: WriteGuard | null = null;
  #admission: Admission | null = null;

  /**
   * `beside`: another way in to the same companies (the approval listener,
   * issue 360). Both take a company's requests from the one queue.
   */
  constructor(beside?: Router) {
    if (beside) this.#queues = beside.#queues;
  }

  /** Issue 376: what a read-only copy refuses, also of a stored change. */
  #refuseWrite: WriteCheck | null = null;
  checkWrites(check: WriteCheck) {
    this.#refuseWrite = check;
  }

  #passwordCheck: PasswordCheck | null = null;
  /** A router without it takes nobody's password: nothing admits it. */
  checkPasswords(check: PasswordCheck) {
    this.#passwordCheck = check;
  }

  #signInRule: (req: http.IncomingMessage) => void | Promise<void> =
    assertSignInNotFromAnotherSite;
  /**
   * Issue 414 U3.2a: the approval listener asks its own, strict rule of the
   * sign-in (server/phoneDoor.ts), never the computer's mild one. Once.
   */
  askSignInBy(rule: (req: http.IncomingMessage) => Promise<void>) {
    if (this.#signInRule !== assertSignInNotFromAnotherSite)
      throw new Error('This router asks the sign-in by a rule already');
    this.#signInRule = rule;
  }

  /** Once, like the guard. */
  admitBy(admission: Admission) {
    if (this.#admission)
      throw new Error('This router admits by a rule already');
    this.#admission = admission;
  }

  /** The same route here as in `from`, which must have it. */
  handOn(from: Router, method: string, pattern: string) {
    const route = from.#routes.find(
      (r) => r.method === method && r.pattern === pattern
    );
    if (!route) throw new Error(`There is no route ${method} ${pattern}`);
    this.#routes.push(route);
  }

  /** Once, before the first request: nothing takes it away again. */
  guardWrites(guard: WriteGuard) {
    if (this.#guard) throw new Error('The writes have a guard already');
    this.#guard = guard;
  }

  get(pattern: string, handler: RouteHandler, options: RouteOptions = {}) {
    return this.route('GET', pattern, handler, options);
  }

  post(pattern: string, handler: RouteHandler, options: RouteOptions = {}) {
    return this.route('POST', pattern, handler, options);
  }

  route(
    method: string,
    pattern: string,
    handler: RouteHandler,
    options: RouteOptions = {}
  ) {
    const { regex, keys } = compilePattern(pattern);
    this.#routes.push({
      method: method.toUpperCase(),
      pattern,
      regex,
      keys,
      handler,
      options,
    });
    return this;
  }

  get routes(): { method: string; pattern: string }[] {
    return this.#routes.map(({ method, pattern }) => ({ method, pattern }));
  }

  /** Those that are answered beside the company's queue. */
  get concurrent(): { method: string; pattern: string }[] {
    return this.#routes.filter((r) => r.options.concurrent);
  }

  async handle(req: http.IncomingMessage, res: http.ServerResponse) {
    const upload = new Upload(req);
    try {
      // The path as a path on this server, never a URL naming another host
      // (`//`, `//host/x`, `/\host`): a 4xx, not a 500 (utils/requestTarget).
      const target = parseRequestTarget(req.url);
      if (!target.ok) {
        throw new HttpError(target.status, target.code, target.message);
      }
      const url = { pathname: target.pathname, searchParams: target.query };
      const method = (req.method ?? 'GET').toUpperCase();
      const match = this.#match(method, url.pathname);

      if (match === 'method-not-allowed') {
        throw new HttpError(405, 'method_not_allowed', 'Method not allowed');
      }

      if (!match) {
        throw new HttpError(404, 'not_found', `No route for ${url.pathname}`);
      }

      const { route, params } = match;
      // The agent's tools: a page of another address is refused before
      // anything is recorded or run; the right agent key, under any name.
      // anyHost takes any open company's agent key: which company answers is
      // still decided by resolveCompany and the workspace check below.
      if (route.options.agentSurface)
        assertOwnPage(req, 'notFromAnotherSite', {
          anyHost: isAgentKey(bearerOf(req.headers)),
          hostOnlyForBrowsers: true,
        });
      else if (route.options.fromHere) await this.#signInRule(req);
      // #46 P1: the company this request is for, from its token.
      let company: CompanyContext;
      // #65: a cashier's sign-in is looked up in every open company's
      // cashiers, read first (once per company file).
      // lead r82: while the companies open, only main is registered, so a
      // further company's token would be taken as main's: retry instead.
      if (!route.options.noCompany && companiesOpening())
        throw new HttpError(
          503,
          'core_not_ready',
          'The companies are still opening; retry shortly'
        );
      if (!route.options.noCompany) await readCashiersFor(req);
      try {
        company = route.options.noCompany
          ? mainCompany()
          : resolveCompany(req, { agentSurface: !!route.options.agentSurface });
      } catch (e) {
        if (e instanceof CompanyError) {
          if (
            route.options.agentSurface &&
            e.refusal &&
            !keylessManifestRead(req, url.pathname)
          )
            recordTokenRefusal(req, url.pathname, e);
          // #83: the company is known; its own record, as #68's.
          if (route.options.agentSurface && e.workspaceRefusal)
            recordAgentRefusal(e.workspaceRefusal.companyId, {
              reason: e.workspaceRefusal.reason,
              tool: toolOf(url.pathname),
              keySent: true,
              workspaceSlug: e.workspaceRefusal.workspaceSlug,
              heldBy: e.workspaceRefusal.heldBy,
              tied: e.workspaceRefusal.tied,
            });
          throw new HttpError(e.status, e.code, e.message);
        }
        throw e;
      }
      /** In the company's turn, as the route wants it. */
      const inTurn = (work: () => Promise<unknown>): Promise<unknown> =>
        route.options.noCompany
          ? route.options.concurrent
            ? work()
            : this.#enqueue(company.id, work)
          : runInCompany(company, () =>
              route.options.concurrent
                ? work()
                : this.#enqueue(company.id, () => inOneTurn(work))
            );
      let body: unknown;
      const run = async () => {
        if (!route.options.noCompany) await this.#admission?.(req, company);
        const ctx: RouteContext = {
          req,
          res,
          method,
          path: url.pathname,
          params,
          query: url.searchParams,
          body,
          device: this.#admission !== null,
          get fyo() {
            if (companySetupPending()) {
              throw new HttpError(
                503,
                'setup_required',
                'No company yet: the Human creates it on the setup page (GET /api/setup/company)'
              );
            }
            // Issue 234: main's file was refused (a what-if copy; issue 359:
            // or it needs a later Pacioli): why, and the way out, never a wait.
            const refused =
              company.id === mainCompany().id ? mainRefusal() : null;
            if (refused)
              throw new HttpError(
                409,
                refused.shownAs,
                refused.message,
                refused.details
              );
            const fyo = company.fyo();
            if (!fyo) {
              throw new HttpError(
                503,
                'core_not_ready',
                'The company file is still opening; retry shortly'
              );
            }

            return fyo;
          },
        };

        // The agent tools refuse it themselves, and record that for the owner.
        if (!route.options.noCompany && !route.options.agentSurface)
          await this.#passwordCheck?.({ method, pattern: route.pattern }, ctx);
        const handle = async () => await route.handler(ctx);
        if (!this.#guard || method === 'GET' || method === 'HEAD')
          return await handle();
        const { pattern, options } = route;
        const open = options.noCompany ? null : company.fyo();
        const refused =
          open && (await this.#refuseWrite?.(method, pattern, open));
        if (refused) return sendJson(res, refused.status, refused.payload);
        return await this.#guard(
          { method, pattern, noCompany: !!options.noCompany },
          ctx,
          handle
        );
      };

      // #64: counted from here (same tick as the token's resolution) until
      // answered, so an archive that takes the company out of the registry
      // waits for every request already let in.
      const counted = !route.options.noCompany;
      if (counted) inFlight.set(company.id, companyInFlight(company.id) + 1);
      let result: unknown;
      try {
        if (method !== 'GET' && method !== 'HEAD') {
          // Whoever isn't let in is told before their body is waited for.
          if (this.#admission && counted)
            await inTurn(async () => await this.#admission?.(req, company));
          // And it is waited for before the turn: one that never ends would
          // hold up everybody else.
          body = await upload.read(
            route.options.maxBodyBytes ?? MAX_BODY_BYTES
          );
        }
        result = await inTurn(run);
      } finally {
        if (counted) inFlight.set(company.id, companyInFlight(company.id) - 1);
      }

      if (!res.writableEnded) {
        sendJson(res, 200, result ?? null);
      }
    } catch (error) {
      sendError(
        res,
        error,
        upload.isCut
          ? (...answer) => sendLast(...answer, upload.parts)
          : sendJson
      );
    } finally {
      upload.done();
    }
  }

  /**
   * #114: runs `task` in the company's request queue, as a request would be,
   * for work that starts outside a request (the e-invoice worker's database
   * steps).
   */
  enqueue<T>(company: string, task: () => Promise<T>): Promise<T> {
    return this.#enqueue(company, task);
  }

  #enqueue<T>(company: string, task: () => Promise<T>): Promise<T> {
    const queue = this.#queues.get(company) ?? Promise.resolve();
    const next = queue.then(task, task);
    this.#queues.set(
      company,
      next.catch(() => undefined)
    );
    return next;
  }

  /**
   * Issue 360: a stored request, by its own route, in the current company and
   * with headers that the server made (agent-tools/signedRequest.ts). Its
   * answer comes back instead of going out. No guard: that let it through.
   */
  async perform(
    {
      method,
      path,
      body,
    }: Pick<RouteContext, 'method' | 'path'> & { body: unknown },
    headers: http.IncomingHttpHeaders,
    fyo: Fyo
  ): Promise<{ status: number; payload: unknown }> {
    const match = this.#match(method, path);
    if (!match || match === 'method-not-allowed')
      throw new HttpError(404, 'not_found', `No route for ${path}`);
    let status = 200;
    let sent: string | null = null;
    const res = {
      get headersSent() {
        return sent !== null;
      },
      get writableEnded() {
        return sent !== null;
      },
      writeHead: (code: number) => void (status = code),
      end: (text?: string) => void (sent = text ?? ''),
    } as unknown as http.ServerResponse;
    try {
      const refused = await this.#refuseWrite?.(
        method,
        match.route.pattern,
        fyo
      );
      if (refused) return refused;
      const result = await match.route.handler({
        req: { headers, method, url: path } as http.IncomingMessage,
        res,
        method,
        path,
        params: match.params,
        query: new URLSearchParams(),
        body,
        fyo,
        device: false,
      });
      if (sent === null) sendJson(res, 200, result ?? null);
    } catch (error) {
      sendError(res, error);
    }
    return { status, payload: JSON.parse(sent || 'null') as unknown };
  }

  #match(
    method: string,
    pathname: string
  ):
    | { route: Route; params: Record<string, string> }
    | 'method-not-allowed'
    | null {
    let pathMatched = false;
    for (const route of this.#routes) {
      const m = route.regex.exec(pathname);
      if (!m) {
        continue;
      }

      pathMatched = true;
      if (route.method !== method) {
        continue;
      }

      const params: Record<string, string> = {};
      for (const [i, key] of route.keys.entries()) {
        const value = decodePathPart(m[i + 1]);
        if (value === null) {
          throw new HttpError(
            400,
            'bad_request',
            `The path's ${key} is not valid percent-encoding`
          );
        }
        params[key] = value;
      }
      return { route, params };
    }

    return pathMatched ? 'method-not-allowed' : null;
  }
}

/**
 * #68: an agent call refused for its company token goes in the
 * installation's record (no company was resolved). What it was is
 * Pacioli's own reason; the tool only if the manifest has it.
 */
/** The agent tool a path names (checked against the manifest when kept). */
function toolOf(pathname: string): string | null {
  return pathname.startsWith(`${AGENT_TOOLS_PREFIX}/`)
    ? pathname.slice(AGENT_TOOLS_PREFIX.length + 1).replace(/\/+$/, '')
    : null;
}

/**
 * lead r113 (the bookkeeper's report): the tool manifest read without a key
 * (`GET /api/agent-tools`, with or without a final slash, and no
 * Authorization) asks for no company's data. It's still refused with
 * several companies (401), but isn't recorded as the agent's refused call:
 * a check after each restart, or a `curl` by someone reading the skill,
 * would otherwise raise the owner's alert. A manifest read with a key
 * that's wrong, and any tool call, are recorded.
 */
function keylessManifestRead(
  req: http.IncomingMessage,
  pathname: string
): boolean {
  return (
    req.method === 'GET' &&
    !toolOf(pathname) &&
    !String(req.headers.authorization ?? '').trim()
  );
}

function recordTokenRefusal(
  req: http.IncomingMessage,
  pathname: string,
  e: CompanyError
): void {
  const r = e.refusal;
  if (!r) return;
  const tool = toolOf(pathname);
  recordAgentRefusal(INSTALLATION, {
    reason:
      r.kind === 'refused_company'
        ? isArchived(r.companyId)
          ? 'archived_company'
          : 'unopened_company'
        : r.kind,
    tool,
    keySent: /^Bearer\s+\S/i.test(String(req.headers.authorization ?? '')),
    companyId: r.kind === 'refused_company' ? r.companyId : null,
  });
}

/**
 * `application/json`, with parameters such as a charset or none: the type as
 * a browser reads it (`text/plain; x=application/json` is text/plain).
 */
export const isJsonType = (header: string): boolean =>
  header.split(';')[0].trim().toLowerCase() === 'application/json';

function compilePattern(pattern: string): { regex: RegExp; keys: string[] } {
  const keys: string[] = [];
  const source = pattern
    .split('/')
    .map((part) => {
      if (part.startsWith(':')) {
        keys.push(part.slice(1));
        return '([^/]+)';
      }

      return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('/');

  return { regex: new RegExp(`^${source}/?$`), keys };
}

/**
 * Issue 401: bodies come in beside the queues, so they need limits of their
 * own. Node ends a whole request after five minutes.
 */
export const UPLOADS = {
  /** One that sends nothing for so long is given up. */
  idleMs: 30_000,
  /** So much of each body is always taken: a small one never waits. */
  small: 64 * 1024,
  /** And so much beyond it, of all together, until they are answered. */
  most: 128 * 1024 * 1024,
  held: 0,
  /**
   * What still comes of a refused one is read and dropped, until its end, a
   * pause of `idleMs`, `ms` in all, or so many bytes.
   */
  rest: { bytes: 256 * 1024 * 1024, idleMs: 5_000, ms: 30_000 },
};

/** Nothing is read before the first part is asked for. */
const partsOf = (req: http.IncomingMessage) =>
  req[Symbol.asyncIterator]() as AsyncIterator<Buffer>;

/** Reads what still comes, and keeps nothing of it. */
async function drop(parts: AsyncIterator<Buffer>): Promise<void> {
  const { bytes, idleMs, ms } = UPLOADS.rest;
  const end = Date.now() + ms;
  try {
    for (let size = 0; size < bytes && Date.now() < end; ) {
      const part = await inTime(parts.next(), idleMs);
      if (part.done) return;
      size += part.value.length;
    }
  } catch {
    // It was broken off, or no more came.
  }
}

/** The body of one request. */
class Upload {
  #req: http.IncomingMessage;
  #held = 0;
  #isBegun = false;
  constructor(req: http.IncomingMessage) {
    this.#req = req;
    this.parts = partsOf(req);
  }

  /** Where the reading is; what comes after it. */
  parts: AsyncIterator<Buffer>;

  /** Whether it was begun, and the rest isn't waited for. */
  get isCut(): boolean {
    return this.#isBegun && !this.#req.readableEnded;
  }

  done(): void {
    UPLOADS.held -= this.#held;
    this.#held = 0;
  }

  async read(maxBytes: number): Promise<unknown> {
    this.#isBegun = true;
    const chunks: Buffer[] = [];
    let size = 0;
    for (;;) {
      const part = await inTime(this.parts.next(), UPLOADS.idleMs);
      if (part.done) break;
      const chunk = part.value;
      size += chunk.length;
      if (size > maxBytes)
        throw new HttpError(413, 'body_too_large', 'Request body too large');
      this.#hold(size - UPLOADS.small - this.#held);
      chunks.push(chunk);
    }
    // The type itself, as a browser reads it: any other is one a page of
    // another address may send without asking first. A type that is there
    // and isn't this one is refused also with no body; none at all, with no
    // body, is a program's empty POST (a browser sends its Origin with it).
    const isGet = ['GET', 'HEAD'].includes(this.#req.method ?? 'GET');
    const contentType = this.#req.headers['content-type'];
    if (size === 0 && (isGet || contentType === undefined)) return undefined;
    if (!isJsonType(contentType ?? '')) {
      throw new HttpError(
        415,
        'unsupported_media_type',
        'Request body must be application/json'
      );
    }
    if (size === 0) return undefined;
    try {
      return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
    } catch {
      throw new HttpError(
        400,
        'invalid_json',
        'Request body is not valid JSON'
      );
    }
  }

  #hold(more: number): void {
    if (more <= 0) return;
    if (UPLOADS.held + more > UPLOADS.most)
      throw new HttpError(
        503,
        'too_many_uploads',
        'Too many files are being sent to Pacioli at the same time. Nothing of this one was saved; try again in a moment.'
      );
    UPLOADS.held += more;
    this.#held += more;
  }
}

/** The next part of a body, or a refusal when none comes. */
async function inTime<T>(next: Promise<T>, ms: number): Promise<T> {
  let give = () => undefined as void;
  const late = new Promise<never>((_, reject) => {
    const stopped = () =>
      reject(
        new HttpError(
          408,
          'body_timeout',
          'The request stopped before its end, so nothing of it was done.'
        )
      );
    // Timers run before what has come in is read: after Pacioli itself stood
    // still, the part may be there. An immediate runs after that reading.
    const timer = setTimeout(() => setImmediate(stopped), ms);
    give = () => clearTimeout(timer);
  });
  try {
    return await Promise.race([next, late]);
  } finally {
    give();
  }
}

const headersFor = (body: string) => ({
  'content-type': 'application/json; charset=utf-8',
  'content-length': Buffer.byteLength(body),
  'cache-control': 'no-store',
});

export function sendJson(
  res: http.ServerResponse,
  status: number,
  payload: unknown
) {
  const body = JSON.stringify(payload);
  res.writeHead(status, headersFor(body));
  res.end(body);
}

/**
 * The last answer on a connection whose request is still coming in. A client
 * may read only once it has sent everything, and closing on unread bytes
 * resets the connection: on a Mac the answer is then lost. So the answer goes
 * out whole, and the connection is closed after the rest (`UPLOADS.rest`).
 */
export function sendLast(
  res: http.ServerResponse,
  status: number,
  payload: unknown,
  rest: AsyncIterator<Buffer> | http.IncomingMessage
) {
  const body = JSON.stringify(payload);
  res.writeHead(status, { ...headersFor(body), connection: 'close' });
  res.write(body);
  const parts = 'next' in rest ? rest : partsOf(rest);
  void drop(parts).finally(() => res.end());
}

function sendError(
  res: http.ServerResponse,
  error: unknown,
  send: typeof sendJson = sendJson
) {
  if (res.headersSent) {
    res.end();
    return;
  }

  if (error instanceof HttpError) {
    send(res, error.status, {
      error: {
        code: error.code,
        message: error.message,
        ...(error.details ? { details: error.details } : {}),
      },
    });
    return;
  }

  // Issue 376: a refusal by a rule that is also the agent tools', in a route
  // that doesn't answer it itself. Its words are meant to be read.
  if (error instanceof AgentToolError && httpStatusFor(error.code) < 500) {
    send(res, httpStatusFor(error.code), {
      error: {
        code: error.code,
        message: error.message,
        ...(error.details ? { details: error.details } : {}),
      },
    });
    return;
  }

  // Pacioli (Spike 04 r2): raw SQL text is logged, never returned.
  if (isRawDatabaseError(error)) {
    console.error('[pacioli] database error', error);
    const busy = isFileBusy(error);
    send(res, busy ? 503 : 500, {
      error: {
        code: busy ? FILE_BUSY : 'internal_error',
        message: busy ? FILE_BUSY_MESSAGE : DATABASE_ERROR_MESSAGE,
      },
    });
    return;
  }

  if (error instanceof BaseError) {
    const status =
      error.statusCode >= 400 && error.statusCode < 600
        ? error.statusCode
        : 500;
    send(res, status, {
      error: {
        code: (error instanceof NotSavedError && error.code) || error.name,
        message: error.message,
      },
    });
    return;
  }

  // The exception's text and stack stay in the server log: an unexpected
  // error's words can name files, values or internals.
  console.error('[pacioli] unhandled error', error);
  send(res, 500, {
    error: {
      code: 'internal_error',
      message: 'Internal error; the server log has the details',
    },
  });
}
