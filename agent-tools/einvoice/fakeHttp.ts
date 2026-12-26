/**
 * Pacioli (#114, plan-114 §2; tools r155): the fake provider behind the
 * reference HTTP protocol (`jsonHttpProvider.ts`), the HTTP twin plan §2
 * asks for.
 *
 * - `fakeHttpTransport(fake)`: in-process, no socket. The conformance
 *   recordings come from it, so they're the same on every machine.
 * - `listenFakeHttp(fake)`: a real HTTP server on 127.0.0.1, ports 7485–7489
 *   (tools r156: 7480–7484 stay clear; Product/UX's gallery runs on 7481)
 *   (the first one free). It's for `fetchTransport` and the farm.
 *
 * The fake's own scripts still apply (`refused:…`, `ok-code-later`). A lost
 * request or a lost reply is the transport's business (`FaultTransport`), as
 * it is with a real provider.
 */
import { createServer, Server } from 'http';
import type { Socket } from 'net';
import { FakeEInvoiceProvider, FakeProviderDown } from './fakeProvider';
import type {
  IssueOutcome,
  IssueRequest,
  LookupOutcome,
  ProviderContext,
} from './provider';
import { HttpReply, HttpRequest, Transport, TransportError } from './transport';

const json = (status: number, body: unknown): HttpReply => ({
  status,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

function contextOf(req: HttpRequest): ProviderContext {
  const auth = req.headers.authorization ?? req.headers.Authorization ?? '';
  const m = /^Basic (.+)$/.exec(auth);
  const pair = m ? Buffer.from(m[1], 'base64').toString('utf8') : ':';
  const i = pair.indexOf(':');
  return {
    credentials: {
      username: i < 0 ? pair : pair.slice(0, i),
      password: i < 0 ? '' : pair.slice(i + 1),
    },
    environment: 'sandbox',
  };
}

function replyOf(o: IssueOutcome | LookupOutcome): HttpReply {
  switch (o.status) {
    case 'issued':
    case 'awaiting-code':
      return json(200, {
        status: o.status,
        series: o.series,
        number: o.number,
        issuedAt: o.issuedAt,
        lookupCode: o.lookupCode,
        authorityCode: o.status === 'issued' ? o.authorityCode : null,
        providerRef: o.providerRef,
        ...(o.holds ? { holds: o.holds } : {}),
      });
    case 'duplicate':
      return json(409, {
        code: 'DUPLICATE',
        message: 'An invoice with this clientRef exists.',
      });
    case 'refused':
      return json(o.code === 'AUTH' ? 401 : 422, {
        code: o.code,
        message: o.message,
      });
    case 'not-found':
      return json(404, { code: 'NOT_FOUND', message: 'No such invoice.' });
    default:
      return json(404, { code: 'NOT_FOUND', message: o.why });
  }
}

/** Answers one request of the protocol from the fake. */
export async function handleFakeHttp(
  fake: FakeEInvoiceProvider,
  req: HttpRequest
): Promise<HttpReply> {
  const ctx = contextOf(req);
  const path = req.path.split('?')[0];
  try {
    if (req.method === 'POST' && path === '/invoices') {
      const body = JSON.parse(req.body ?? 'null') as IssueRequest | null;
      if (!body || typeof body.clientRef !== 'string')
        return json(400, { code: 'BAD_REQUEST', message: 'No invoice.' });
      return replyOf(await fake.issue(body, ctx));
    }
    let m = /^\/invoices\/([^/]+)$/.exec(path);
    if (req.method === 'GET' && m)
      return replyOf(await fake.lookup(decodeURIComponent(m[1]), ctx));
    m = /^\/invoices\/by-provider-ref\/([^/]+)\/authority-code$/.exec(path);
    if (req.method === 'POST' && m)
      return replyOf(await fake.authorityCode(decodeURIComponent(m[1]), ctx));
    return json(404, { code: 'NOT_FOUND', message: 'No such call.' });
  } catch (e) {
    if (e instanceof FakeProviderDown)
      throw new TransportError('ECONNREFUSED', 'the connection failed');
    return json(500, { code: 'INTERNAL', message: 'The fake failed.' });
  }
}

/** The fake as a transport, in-process. */
export function fakeHttpTransport(fake: FakeEInvoiceProvider): Transport {
  return {
    async send(req) {
      await Promise.resolve(); // a network call's async boundary
      return handleFakeHttp(fake, {
        ...req,
        headers: Object.fromEntries(
          Object.entries(req.headers).map(([k, v]) => [k.toLowerCase(), v])
        ),
      });
    },
  };
}

/**
 * The fake over real HTTP on 127.0.0.1, on the first free port of 7485–7489.
 * Pass a function to change the fake behind one server (a client's
 * keep-alive connection to a closed server fails its next request).
 */
export async function listenFakeHttp(
  fake: FakeEInvoiceProvider | (() => FakeEInvoiceProvider)
): Promise<{ url: string; close(): Promise<void> }> {
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(req.headers))
        if (typeof v === 'string') headers[k] = v;
      handleFakeHttp(typeof fake === 'function' ? fake() : fake, {
        method: (req.method ?? 'GET') as HttpRequest['method'],
        path: req.url ?? '/',
        headers,
        body: chunks.length ? Buffer.concat(chunks).toString('utf8') : null,
      }).then(
        (reply) => {
          res.writeHead(reply.status, reply.headers);
          res.end(reply.body);
        },
        () => req.socket.destroy()
      );
    });
  });
  const sockets = new Set<Socket>();
  server.on('connection', (socket: Socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  for (let port = 7485; port <= 7489; port++) {
    const ok = await new Promise<boolean>((resolve) => {
      server.once('error', () => resolve(false));
      server.listen(port, '127.0.0.1', () => resolve(true));
    });
    if (ok)
      return {
        url: `http://127.0.0.1:${port}`,
        close: () =>
          new Promise<void>((resolve) => {
            for (const socket of sockets) socket.destroy();
            server.close(() => resolve());
          }),
      };
  }
  throw new Error('no free port in 7485–7489 for the fake provider');
}
