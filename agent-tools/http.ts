/**
 * HTTP surface for the agent tools, framework-free (node:http), so it mounts
 * in any server:
 *
 *   const handle = createAgentToolsHandler({ getFyo });
 *   http.createServer(async (req, res) => {
 *     if (await handle(req, res)) return;
 *     ...other routes...
 *   });
 *
 * Routes (shape follows Signals' /api/agent-tools):
 *   GET  /api/agent-tools          manifest: tools, JSON Schemas, conventions
 *   POST /api/agent-tools/<tool>   body = tool input
 *   POST /api/agent-tools/invoke   body = { tool, input }
 *
 * Access: loopback Host only, unless PACIOLI_AGENT_TOOL_TOKEN is set, in which
 * case a matching `Authorization: Bearer <token>` is also accepted. On
 * loopback the token is needed too once the company has sign-ins, or the
 * owner has set that agents always need their key (issue 363). A request
 * that came through a web server isn't taken for this machine's, whatever
 * its Host says (utils/throughWebServer.ts).
 */
import { IncomingMessage, ServerResponse } from 'http';
import { decodePathPart, parseRequestTarget } from 'utils/requestTarget';
import { fromThisComputer, throughWebServer } from 'utils/throughWebServer';
import { Fyo } from 'fyo';
import { AgentToolError, httpStatusFor, toAgentToolError } from './errors';
import { agentKeyAlways } from './agentKeyAlways';
import { booksChanged } from './booksCheck';
import { companyCopy, copyView } from './companyCopy';
import { agentToken, approverToken, keyIdFor, tokensEqual } from './approvals';
import {
  companyHasLiveCashiers,
  isCashierShaped,
  loadCashiers,
} from './cashierCredential';
import {
  companyHasLivePersons,
  loadPersonCredentials,
  personShapeOf,
} from './personCredential';
import { invokeAgentTool, serialized } from './invoke';
import { isOwnerBrowserShaped } from './signInUsers';
import { SETUP_PENDING_STATUS, SETUP_STATUS_TOOL } from './tools/setupStatus';
import { listAgentToolsManifest } from './registry';
import type { BooksChanged, CompanyCopyView } from './viewTypes';

export const AGENT_TOOLS_PREFIX = '/api/agent-tools';
const MAX_BODY_BYTES = 1024 * 1024;

export interface AgentToolsHandlerOptions {
  /** Returns the initialised fyo, or null while the company DB is not open. */
  getFyo: () => Fyo | null | Promise<Fyo | null>;
  token?: string;
  /**
   * #25: while the server waits for the setup page, the setup state (null
   * otherwise): get_setup_status answers from it, other tools say why they
   * are unavailable.
   */
  setupStatus?: () => { claimDone: boolean } | null;
}

function send(res: ServerResponse, status: number, body: unknown) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    'cache-control': 'no-store',
  });
  res.end(payload);
}

function isLoopbackHost(headers: IncomingMessage['headers']) {
  const host = (headers.host ?? '').toLowerCase();
  const hostname = host.startsWith('[')
    ? host.slice(0, host.indexOf(']') + 1)
    : host.split(':')[0];
  return ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
}

export function bearerOf(headers: IncomingMessage['headers']): string | null {
  const value = headers.authorization;
  if (typeof value !== 'string') return null;
  const m = /^Bearer\s+(.+)$/i.exec(value.trim());
  return m ? m[1].trim() : null;
}

/** Why the agent's own token is needed on loopback too, or false. */
type KeyNeeded = false | 'cashiers' | 'persons' | 'always';

function authorize(
  headers: IncomingMessage['headers'],
  token?: string,
  needed: KeyNeeded = false,
  remoteAddress?: string
): AgentToolError | null {
  // The approver credential grants nothing here. Refusing it outright also
  // surfaces a misconfiguration where an agent was handed the approver token.
  const bearer = bearerOf(headers);
  // #65 (plan-65 A): a cashier's sign-in never reaches the agent tools, on
  // loopback or not, live or not. Agents use their own credential.
  if (isCashierShaped(bearer)) {
    return new AgentToolError(
      'CASHIER_NOT_ALLOWED',
      "A cashier sign-in never reaches the agent tools: it is for a person at the till. Agents use their own credential.",
      { reason: 'cashier_key' }
    );
  }
  // Issue 414: nor the browser that the owner signed in to with a password.
  if (isOwnerBrowserShaped(bearer)) {
    return new AgentToolError(
      'FORBIDDEN',
      "The owner's signed-in browser is not accepted on the agent-tools surface: it is a person's. Pacioli recorded the refusal for the owner. Agents use their own credentials.",
      { reason: 'owner_key' }
    );
  }
  // #95 (plan-95 §2): nor a named approver's or a viewer's, on loopback or
  // not, live or not.
  const person = personShapeOf(bearer);
  if (person) {
    return new AgentToolError(
      person === 'viewer' ? 'VIEWER_NOT_ALLOWED' : 'FORBIDDEN',
      person === 'viewer'
        ? 'A viewer sign-in only reads the books; it never reaches the agent tools. Agents use their own credential.'
        : "A named approver's sign-in is not accepted on the agent-tools surface. Agents use their own credentials; approvals are decided only at /api/approvals/:id/decide.",
      { reason: person === 'viewer' ? 'viewer_key' : 'approver_key' }
    );
  }
  // #46: the request's company's approver token; approverToken() reads it
  // (main's is the env one) and, outside a request with several companies
  // open, refuses (agent-dev r89 note 1).
  const approver = approverToken();
  if (bearer && approver && tokensEqual(bearer, approver)) {
    return new AgentToolError(
      'FORBIDDEN',
      'The approver token is not accepted on the agent-tools surface. Agents use their own credentials; approvals are decided only at /api/approvals/:id/decide.',
      // #68 (lead r85): why, for the owner's record (server/agentRefusals.ts).
      { reason: 'approver_key' }
    );
  }

  // Issue 376: one that was replaced isn't a missing one.
  const sent = bearer
    ? " The token this call sent isn't it, or isn't any more: the owner may have made a new one."
    : '';
  if (
    isLoopbackHost(headers) &&
    !throughWebServer(headers) &&
    fromThisComputer(remoteAddress)
  ) {
    // #65 (lead r77): a till's browser runs on this machine, so once the
    // company has a live cashier, loopback is no longer only the agent:
    // the agent tools then need the agent's own token here too. #68 (lead
    // r90): the words send the owner to Connect your agent.
    if (!needed) return null;
    if (bearer && token && tokensEqual(bearer, token)) return null;
    // Issue 363: the owner's setting. By the setting, not the Host header: a
    // proxy that passes `localhost` on looks like this machine.
    if (needed === 'always')
      return new AgentToolError(
        'UNAUTHORIZED',
        `This company's agents always need the agent's own token, on this machine too (Authorization: Bearer <agent token>).${sent} Ask the owner to open Connect your agent in Pacioli; Home shows why.`,
        { reason: 'agent_key_always' }
      );
    if (needed === 'persons')
      return new AgentToolError(
        'UNAUTHORIZED',
        `This company has sign-ins for named approvers or viewers, so the agent tools need the agent's own token on this machine too (Authorization: Bearer <agent token>).${sent} Ask the owner to open Connect your agent in Pacioli; Home shows why.`,
        // #95: why, for the owner's record (server/agentRefusals.ts).
        { reason: 'person_sign_ins' }
      );
    return new AgentToolError(
      'UNAUTHORIZED',
      `This company has cashier sign-ins, so the agent tools need the agent's own token on this machine too (Authorization: Bearer <agent token>).${sent} Ask the owner to open Connect your agent in Pacioli; Home shows why.`,
      // #68 (lead r85): why, for the owner's record (server/agentRefusals.ts).
      { reason: 'cashier_sign_ins' }
    );
  }

  if (!token) {
    return new AgentToolError(
      'FORBIDDEN',
      'Agent tools are restricted to localhost unless PACIOLI_AGENT_TOOL_TOKEN is set'
    );
  }

  if (bearer && tokensEqual(bearer, token)) {
    return null;
  }

  // Under this computer's name or its own (Caddy passes its own on): Pacioli
  // listens on this computer only, so something in front of it sent this.
  return new AgentToolError(
    'UNAUTHORIZED',
    `This call came through a web server or a web address in front of Pacioli, so the agent tools need the agent's own token (Authorization: Bearer <agent token>).${sent} Ask the owner to open Connect your agent in Pacioli.`,
    { reason: 'through_web_server' }
  );
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) {
      throw new AgentToolError('PAYLOAD_TOO_LARGE', `Body exceeds ${MAX_BODY_BYTES} bytes`);
    }
    chunks.push(chunk as Buffer);
  }

  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) {
    return {};
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new AgentToolError('BAD_REQUEST', 'Body is not valid JSON');
  }
}

export interface AgentToolsRequest {
  method: string;
  /** Path below /api/agent-tools: '' for the manifest, else the tool name or 'invoke'. */
  subpath: string;
  body: unknown;
  headers: IncomingMessage['headers'];
  /**
   * The socket's far end ('' if Node has none, a closed socket); left out
   * only by a call in the same process.
   */
  remoteAddress?: string;
}

export interface AgentToolsResponse {
  status: number;
  payload: unknown;
}

/**
 * Transport-independent request handling: used by the stand-alone handler
 * below and by the headless server's route module (server/routes).
 */
/**
 * #65 (lead r77): whether the request's company has a live cashier (its
 * cashiers read once per file). If they can't be read, as if it had one:
 * the agent then needs its token, closed rather than open.
 */
async function keyNeededAt(fyo: Fyo | null): Promise<KeyNeeded> {
  if (!fyo) return false;
  try {
    await loadCashiers(fyo);
    if (companyHasLiveCashiers(fyo)) return 'cashiers';
    // #95: a live named approver or viewer is a person on this machine
    // too (the server binds loopback), as a cashier is (#65, lead r77).
    await loadPersonCredentials(fyo);
    if (companyHasLivePersons(fyo)) return 'persons';
    // Issue 363: the owner's setting; one that can't be read counts as on.
    return (await agentKeyAlways(fyo)).always ? 'always' : false;
  } catch {
    return 'cashiers';
  }
}

export async function handleAgentToolsRequest(
  request: AgentToolsRequest,
  options: AgentToolsHandlerOptions
): Promise<AgentToolsResponse> {
  let toolName: string | undefined;
  /** Issue 376: once the caller was let in, and before anything is done. */
  let copy: { companyCopy?: CompanyCopyView; booksChanged?: BooksChanged } = {};
  try {
    // #46: the request's company's agent token, as agentToken() reads it
    // (main's is the env one), like the approver token above. Read inside
    // the try (agent-dev r90): outside a request with several companies
    // open it refuses, and that is answered (503), not a rejection.
    const token = options.token ?? agentToken() ?? undefined;
    // Issue 363 (agent-dev): the company is asked for once, so the check
    // and the call below see the same answer. Asked twice, a company that
    // opened in between was reached by a call checked as if there were none.
    let fyo: Fyo | null = null;
    let notOpen: { error: unknown } | null = null;
    try {
      fyo = await options.getFyo();
    } catch (error) {
      notOpen = { error };
    }
    const denied = authorize(
      request.headers,
      token || undefined,
      notOpen ? 'cashiers' : await keyNeededAt(fyo),
      request.remoteAddress
    );
    if (denied) {
      throw (fyo && (await keyReplaced(fyo, request.headers, denied))) ?? denied;
    }

    if (request.subpath === '') {
      if (request.method !== 'GET') {
        throw new AgentToolError('METHOD_NOT_ALLOWED', 'Use GET to list tools');
      }
      return { status: 200, payload: { success: true, ...listAgentToolsManifest() } };
    }

    if (request.method !== 'POST') {
      throw new AgentToolError('METHOD_NOT_ALLOWED', 'Use POST with a JSON body to call a tool');
    }

    let input: unknown = request.body ?? {};
    toolName = request.subpath;
    if (toolName === 'invoke') {
      const envelope = request.body as { tool?: unknown; input?: unknown } | undefined;
      if (!envelope || typeof envelope !== 'object' || typeof envelope.tool !== 'string') {
        throw new AgentToolError('VALIDATION_ERROR', 'tool: is required (string)', {
          field: 'tool',
          issues: [{ field: 'tool', message: 'is required (string)' }],
        });
      }
      toolName = envelope.tool;
      input = envelope.input ?? {};
    }

    if (notOpen) throw notOpen.error;
    if (!fyo) {
      const setup = options.setupStatus?.() ?? null;
      if (setup) {
        if (toolName === SETUP_STATUS_TOOL) {
          const result = SETUP_PENDING_STATUS(setup.claimDone, !!token);
          return { status: 200, payload: { success: true, tool: toolName, result } };
        }
        throw new AgentToolError(
          'SERVICE_UNAVAILABLE',
          'No company yet: the Human creates it on the setup page. Agents cannot; call get_setup_status to see when it exists.',
          { setupRequired: true }
        );
      }
      throw new AgentToolError('SERVICE_UNAVAILABLE', 'No company database is open yet');
    }

    assertAgentKey(input);
    copy = await copyIn(fyo);
    const changed = await changedIn(fyo);
    if (changed) copy.booksChanged = changed;
    const out = await invokeAgentTool(fyo, toolName, input);
    return { status: 200, payload: { success: true, ...copy, ...out } };
  } catch (err) {
    const e = toAgentToolError(err);
    return {
      status: httpStatusFor(e.code),
      payload: {
        success: false,
        ...copy,
        ...(toolName ? { tool: toolName } : {}),
        error: e.message,
        code: e.code,
        details: e.details ?? null,
      },
    };
  }
}

/**
 * Issue 376: an agent that still has the key from before this file was marked
 * as a copy: it hears that it is at a copy, not only that its key is wrong.
 */
async function keyReplaced(
  fyo: Fyo,
  headers: IncomingMessage['headers'],
  denied: AgentToolError
): Promise<AgentToolError | null> {
  const bearer = bearerOf(headers);
  if (denied.code !== 'UNAUTHORIZED' || !bearer) return null;
  const { mark } = await companyCopy(fyo);
  if (!mark?.cameWith.includes(keyIdFor(bearer))) return null;
  return new AgentToolError(
    'UNAUTHORIZED',
    `This company file was marked as a copy on ${mark.at.slice(0, 10)}, and its agent key was replaced. If your work is for the books, tell the Human that you reach a copy. Otherwise ask the owner to open Connect your agent in Pacioli.`,
    { ...(denied.details as object | undefined), copy: true }
  );
}

/** Issue 376: in every answer about a company file that isn't the books. */
async function copyIn(fyo: Fyo): Promise<{ companyCopy?: CompanyCopyView }> {
  const view = copyView(await serialized(() => companyCopy(fyo)));
  return view ? { companyCopy: view } : {};
}

/** Issue 361: in every answer while a change made outside Pacioli is open. */
async function changedIn(fyo: Fyo): Promise<BooksChanged | null> {
  try {
    return await serialized(() => booksChanged(fyo));
  } catch (error) {
    // No reason to refuse every call; but it isn't "nothing" either.
    // eslint-disable-next-line no-console
    console.error('[pacioli] what the last check found was not read:', error);
    return {
      documents: 0,
      months: [],
      say: "Whether something was changed outside Pacioli can't be read. Tell the owner to open the page Changes outside Pacioli.",
    };
  }
}

/**
 * #11 (verifier-2 via ui-dev): the approval UI stores its drafts under
 * idempotency keys `ui:<key>` in the same key space (server/routes/
 * uiDrafts.ts). An agent key starting with `ui:` could replay one of those
 * drafts, or be told the key was reused; so the agent surface refuses it.
 */
export function assertAgentKey(input: unknown) {
  const key = (input as { idempotencyKey?: unknown } | null)?.idempotencyKey;
  // The write spec trims the key before storing it (spec.ts StringSpec), so
  // test it as it will be stored: " ui:…" is "ui:…" (verifier-2 r24).
  if (typeof key === 'string' && key.trim().startsWith('ui:')) {
    const message =
      'must not start with "ui:": that prefix is the approval UI\'s own key space';
    throw new AgentToolError('VALIDATION_ERROR', `idempotencyKey: ${message}`, {
      field: 'idempotencyKey',
      issues: [{ field: 'idempotencyKey', message }],
    });
  }
}

/**
 * Stand-alone node:http handler; returns false for paths it does not own.
 * Not for a product port: server/ownPage.ts isn't asked here, nor the exact
 * JSON type (only the tests use it; the product's port is server/http.ts).
 */
export function createAgentToolsHandler(options: AgentToolsHandlerOptions) {
  return async function handleAgentTools(
    req: IncomingMessage,
    res: ServerResponse
  ): Promise<boolean> {
    // Read as a path on this server (utils/requestTarget): `//host/…` is not ours.
    const target = parseRequestTarget(req.url);
    if (!target.ok) return false;
    const path = target.pathname.replace(/\/+$/, '');
    if (path !== AGENT_TOOLS_PREFIX && !path.startsWith(`${AGENT_TOOLS_PREFIX}/`)) {
      return false;
    }

    const subpath = decodePathPart(path.slice(AGENT_TOOLS_PREFIX.length + 1));
    if (subpath === null) {
      send(res, 400, {
        success: false,
        error: 'The tool name is not valid percent-encoding',
        code: 'VALIDATION_ERROR',
        details: null,
      });
      return true;
    }

    let body: unknown;
    try {
      body = req.method === 'POST' ? await readJson(req) : undefined;
    } catch (err) {
      const e = toAgentToolError(err);
      send(res, httpStatusFor(e.code), { success: false, error: e.message, code: e.code, details: null });
      return true;
    }

    const out = await handleAgentToolsRequest(
      {
        method: req.method ?? 'GET',
        subpath,
        body,
        headers: req.headers,
        remoteAddress: req.socket?.remoteAddress ?? '',
      },
      options
    );
    send(res, out.status, out.payload);
    return true;
  };
}
