/**
 * Pacioli (#114, plan-114 §2 and §6 round 5; tools r155): how an adapter
 * reaches its provider, and the recorded replies CI uses instead of the
 * provider.
 *
 * An adapter for a real provider (Viettel, VNPT, …) speaks HTTP only through
 * a `Transport`:
 *
 * - `fetchTransport(baseUrl)`: the real network.
 * - `RecordingTransport`: wraps another transport and writes down every
 *   exchange as a cassette, with the account taken out. Run once by a
 *   person against the provider's sandbox (the Human's account); never in CI.
 * - `ReplayTransport`: plays a cassette back. A request that isn't the next
 *   recorded one, byte for byte, is an error, so an adapter that sends one
 *   call too many (a second issue after a lost reply) fails its test.
 *
 * A cassette never holds the account: the `Authorization` header is written
 * as `<redacted>`, and the username and password anywhere else (in a body,
 * a URL) as `<username>` and `<password>`. On replay the same is done to
 * what the adapter sends before it is compared.
 */

export interface HttpRequest {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  /** The path and query, from the provider's base URL: `/invoices/abc`. */
  path: string;
  headers: Record<string, string>;
  /** The body as sent (JSON text, usually); null with none. */
  body: string | null;
}

export interface HttpReply {
  status: number;
  headers: Record<string, string>;
  body: string;
}

export interface Transport {
  /**
   * Sends one request. Throws when the connection fails (refused, reset);
   * may never settle when the provider never answers (the caller's timeout
   * decides).
   */
  send(req: HttpRequest): Promise<HttpReply>;
}

/** A connection that failed before any reply: whether it arrived isn't known. */
export class TransportError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

/** The real network, with a timeout that aborts the request. */
export function fetchTransport(
  baseUrl: string,
  opts: { timeoutMs?: number } = {}
): Transport {
  const base = baseUrl.replace(/\/+$/, '');
  return {
    async send(req) {
      const abort = new AbortController();
      const timer = opts.timeoutMs
        ? setTimeout(() => abort.abort(), opts.timeoutMs)
        : null;
      timer?.unref?.();
      try {
        const res = await fetch(`${base}${req.path}`, {
          method: req.method,
          headers: req.headers,
          body: req.body ?? undefined,
          signal: abort.signal,
        });
        const headers: Record<string, string> = {};
        res.headers.forEach((v, k) => (headers[k] = v));
        return { status: res.status, headers, body: await res.text() };
      } catch (e) {
        const cause = (e as { cause?: { code?: string } }).cause;
        throw new TransportError(
          abort.signal.aborted ? 'TIMEOUT' : cause?.code ?? 'NETWORK',
          abort.signal.aborted
            ? 'no answer before the timeout'
            : 'the connection failed'
        );
      } finally {
        if (timer) clearTimeout(timer);
      }
    },
  };
}

/**
 * One recorded exchange. `reply: null` with no `error`: the request went and
 * no answer came (the lost reply); on replay it never settles. `error`: the
 * connection failed (`ECONNREFUSED`, …); on replay it throws.
 */
export interface Exchange {
  request: HttpRequest;
  reply: HttpReply | null;
  error?: string;
}

export interface Cassette {
  /** The adapter's id (`viettel`, `fake-http`, …). */
  provider: string;
  /** The conformance scenario it was recorded for. */
  scenario: string;
  /** What the person recording knew of the provider's side afterwards. */
  service: { issued: number };
  exchanges: Exchange[];
}

export interface Account {
  username: string;
  password: string;
}

const PLACEHOLDERS: [keyof Account, string][] = [
  ['password', '<password>'],
  ['username', '<username>'],
];

function scrub(text: string, account: Account): string {
  let out = text;
  for (const [k, label] of PLACEHOLDERS) {
    const v = account[k];
    if (!v) continue;
    out = out.split(v).join(label);
    // The Basic form, should an adapter put it in a body or a URL.
    const b64 = Buffer.from(v).toString('base64').replace(/=+$/, '');
    if (b64.length >= 6) out = out.split(b64).join(label);
  }
  const basic = Buffer.from(`${account.username}:${account.password}`)
    .toString('base64')
    .replace(/=+$/, '');
  return basic ? out.split(basic).join('<basic>') : out;
}

/** The request as a cassette holds it: the account taken out. */
export function redactRequest(req: HttpRequest, account: Account): HttpRequest {
  const headers: Record<string, string> = {};
  for (const k of Object.keys(req.headers).sort()) {
    const key = k.toLowerCase();
    headers[key] =
      key === 'authorization' || key === 'cookie'
        ? '<redacted>'
        : scrub(req.headers[k], account);
  }
  return {
    method: req.method,
    path: scrub(req.path, account),
    headers,
    body: req.body === null ? null : scrub(req.body, account),
  };
}

function redactReply(reply: HttpReply, account: Account): HttpReply {
  const headers: Record<string, string> = {};
  for (const k of Object.keys(reply.headers).sort()) {
    const key = k.toLowerCase();
    if (key === 'set-cookie' || key === 'date') continue;
    headers[key] = scrub(reply.headers[k], account);
  }
  return {
    status: reply.status,
    headers,
    body: scrub(reply.body, account),
  };
}

/** Writes down every exchange through `inner`, the account taken out. */
export class RecordingTransport implements Transport {
  readonly exchanges: Exchange[] = [];

  constructor(
    private readonly inner: Transport,
    private readonly account: Account
  ) {}

  async send(req: HttpRequest): Promise<HttpReply> {
    const ex: Exchange = {
      request: redactRequest(req, this.account),
      reply: null,
    };
    this.exchanges.push(ex);
    try {
      const reply = await this.inner.send(req);
      ex.reply = redactReply(reply, this.account);
      return reply;
    } catch (e) {
      const code =
        e instanceof TransportError
          ? e.code
          : (e as { code?: string }).code ?? 'NETWORK';
      if (code !== 'TIMEOUT') ex.error = code;
      throw e;
    }
  }

  cassette(
    provider: string,
    scenario: string,
    service: { issued: number }
  ): Cassette {
    return {
      provider,
      scenario,
      service,
      exchanges: this.exchanges.map((x) => ({
        request: x.request,
        reply: x.reply,
        ...(x.error ? { error: x.error } : {}),
      })),
    };
  }
}

/** A request the cassette doesn't hold next. */
export class ReplayMismatch extends Error {}

/** A promise that never settles (no timer: it doesn't keep the process alive). */
function never(): Promise<never> {
  return new Promise<never>(() => undefined);
}

/** Plays a cassette back, in order, comparing each request exactly. */
export class ReplayTransport implements Transport {
  private next = 0;
  /** Requests received that the cassette didn't hold (each also threw). */
  readonly unexpected: HttpRequest[] = [];

  constructor(
    private readonly cassette: Cassette,
    private readonly account: Account
  ) {}

  async send(req: HttpRequest): Promise<HttpReply> {
    await Promise.resolve(); // a network call's async boundary
    const got = redactRequest(req, this.account);
    const ex = this.cassette.exchanges[this.next];
    if (!ex || JSON.stringify(got) !== JSON.stringify(ex.request)) {
      this.unexpected.push(got);
      throw new ReplayMismatch(
        ex
          ? `request ${
              this.next + 1
            } differs from the recording:\n  sent     ${JSON.stringify(
              got
            )}\n  recorded ${JSON.stringify(ex.request)}`
          : `request ${this.next + 1} was not recorded (the recording has ${
              this.cassette.exchanges.length
            }): ${got.method} ${got.path}`
      );
    }
    this.next += 1;
    if (ex.error) throw new TransportError(ex.error, 'the connection failed');
    if (!ex.reply) return never();
    return { ...ex.reply, headers: { ...ex.reply.headers } };
  }

  /** How many recorded exchanges are still unplayed. */
  get remaining(): number {
    return this.cassette.exchanges.length - this.next;
  }
}
