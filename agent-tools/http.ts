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
 * case a matching `Authorization: Bearer <token>` is also accepted.
 */
import { IncomingMessage, ServerResponse } from 'http';
import { Fyo } from 'fyo';
import { AgentToolError, httpStatusFor, toAgentToolError } from './errors';
import { invokeAgentTool } from './invoke';
import { listAgentToolsManifest } from './registry';

export const AGENT_TOOLS_PREFIX = '/api/agent-tools';
const MAX_BODY_BYTES = 1024 * 1024;

export interface AgentToolsHandlerOptions {
  /** Returns the initialised fyo, or null while the company DB is not open. */
  getFyo: () => Fyo | null | Promise<Fyo | null>;
  token?: string;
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

function sendError(res: ServerResponse, err: AgentToolError, tool?: string) {
  send(res, httpStatusFor(err.code), {
    success: false,
    ...(tool ? { tool } : {}),
    error: err.message,
    code: err.code,
    details: err.details ?? null,
  });
}

function isLoopbackHost(req: IncomingMessage) {
  const host = (req.headers.host ?? '').toLowerCase();
  const hostname = host.startsWith('[')
    ? host.slice(0, host.indexOf(']') + 1)
    : host.split(':')[0];
  return ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
}

function authorize(req: IncomingMessage, token?: string): AgentToolError | null {
  if (isLoopbackHost(req)) {
    return null;
  }

  if (!token) {
    return new AgentToolError(
      'FORBIDDEN',
      'Agent tools are restricted to localhost unless PACIOLI_AGENT_TOOL_TOKEN is set'
    );
  }

  if (req.headers.authorization === `Bearer ${token}`) {
    return null;
  }

  return new AgentToolError('UNAUTHORIZED', 'Missing or invalid bearer token');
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

export function createAgentToolsHandler(options: AgentToolsHandlerOptions) {
  const token = options.token ?? process.env.PACIOLI_AGENT_TOOL_TOKEN?.trim() ?? undefined;

  return async function handleAgentTools(
    req: IncomingMessage,
    res: ServerResponse
  ): Promise<boolean> {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const path = url.pathname.replace(/\/+$/, '');
    if (path !== AGENT_TOOLS_PREFIX && !path.startsWith(`${AGENT_TOOLS_PREFIX}/`)) {
      return false;
    }

    let toolName: string | undefined;
    try {
      const denied = authorize(req, token || undefined);
      if (denied) {
        throw denied;
      }

      if (path === AGENT_TOOLS_PREFIX) {
        if (req.method !== 'GET') {
          throw new AgentToolError('METHOD_NOT_ALLOWED', 'Use GET to list tools');
        }
        send(res, 200, { success: true, ...listAgentToolsManifest() });
        return true;
      }

      if (req.method !== 'POST') {
        throw new AgentToolError('METHOD_NOT_ALLOWED', 'Use POST with a JSON body to call a tool');
      }

      const body = await readJson(req);
      let input: unknown = body;
      toolName = decodeURIComponent(path.slice(AGENT_TOOLS_PREFIX.length + 1));
      if (toolName === 'invoke') {
        const envelope = body as { tool?: unknown; input?: unknown };
        if (!envelope || typeof envelope !== 'object' || typeof envelope.tool !== 'string') {
          throw new AgentToolError('VALIDATION_ERROR', 'tool: is required (string)', {
            field: 'tool',
            issues: [{ field: 'tool', message: 'is required (string)' }],
          });
        }
        toolName = envelope.tool;
        input = envelope.input ?? {};
      }

      const fyo = await options.getFyo();
      if (!fyo) {
        throw new AgentToolError('SERVICE_UNAVAILABLE', 'No company database is open yet');
      }

      const out = await invokeAgentTool(fyo, toolName, input);
      send(res, 200, { success: true, ...out });
    } catch (err) {
      sendError(res, toAgentToolError(err), toolName);
    }

    return true;
  };
}
