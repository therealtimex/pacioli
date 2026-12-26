/**
 * Pacioli (#114, tools r155): the reference HTTP adapter, `fake-http`.
 *
 * It speaks a small JSON protocol of Pacioli's own (no real provider's),
 * served by the fake (`fakeHttp.ts`), and is the shape round 5's real
 * adapter takes: every call through a `Transport`, every answer mapped to an
 * `IssueOutcome` by the rules the conformance kit checks.
 *
 * The protocol:
 *
 * | call | request | answers |
 * |---|---|---|
 * | issue | `POST /invoices`, the `IssueRequest` as JSON | 200 the invoice; 409 the clientRef is known; 401/403 the account; 422 refused |
 * | lookup | `GET /invoices/<clientRef>` | 200 the invoice; 404 not found; 401/403 the account |
 * | authority code | `POST /invoices/by-provider-ref/<ref>/authority-code` | 200 the invoice; 404 none |
 *
 * The invoice: `{ status: 'issued' | 'awaiting-code', series, number,
 * issuedAt, lookupCode, authorityCode, providerRef }`; a lookup's also
 * `holds` (`HeldInvoice`). A refusal: `{ code, message }`. The account goes as HTTP Basic.
 *
 * The mapping rules (plan-114 §1), which every adapter keeps:
 * - Only an answer that says "no, nothing was issued" is `refused`: here 401,
 *   403 and 422.
 * - A 5xx, any status it doesn't know, or a 200 it can't read is `unknown`:
 *   it may have been issued.
 * - A failed connection or no answer throws or never settles. The worker
 *   counts either as `unknown`.
 * - The adapter never sends again on its own. The worker decides that,
 *   after a lookup.
 */
import type {
  EInvoiceProvider,
  HeldInvoice,
  IssueOutcome,
  IssueRequest,
  LookupOutcome,
  ProviderContext,
} from './provider';
import type { HttpReply, HttpRequest, Transport } from './transport';

function basic(ctx: ProviderContext): string {
  const { username, password } = ctx.credentials;
  return `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;
}

function parse(body: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(body) as unknown;
    return v && typeof v === 'object' && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

const text = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() ? v : null;

/** What the provider tells of its invoice; what can't be read is left out. */
function holdsOf(v: unknown): HeldInvoice {
  const h = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const out: HeldInvoice = {};
  for (const k of ['buyerName', 'buyerTaxId'] as const)
    if (h[k] === null || typeof h[k] === 'string')
      out[k] = h[k] as string | null;
  for (const k of ['issueDate', 'currency', 'total', 'vat'] as const) {
    const said = text(h[k]);
    if (said) out[k] = said;
  }
  if (Array.isArray(h.lines))
    out.lines = (h.lines as Record<string, unknown>[]).map((l) => ({
      name: String(l?.name ?? ''),
      quantity: Number(l?.quantity),
      amount: String(l?.amount ?? ''),
    }));
  const a = h.adjusts as Record<string, unknown> | null | undefined;
  if (a === null) out.adjusts = null;
  else if (a && text(a.series) && text(a.number))
    out.adjusts = { series: String(a.series), number: String(a.number) };
  return out;
}

/** A 200's invoice, or `unknown` when it can't be read. */
function invoiceOf(reply: HttpReply): IssueOutcome {
  const b = parse(reply.body);
  const series = text(b?.series);
  const number = text(b?.number);
  const issuedAt = text(b?.issuedAt);
  if (!b || !series || !number || !issuedAt)
    return {
      status: 'unknown',
      why: 'the provider answered 200 without an invoice Pacioli can read',
    };
  const common = {
    series,
    number,
    issuedAt,
    lookupCode: text(b.lookupCode),
    providerRef: text(b.providerRef),
    ...(b.holds ? { holds: holdsOf(b.holds) } : {}),
  };
  if (b.status === 'issued' && text(b.authorityCode))
    return {
      status: 'issued',
      ...common,
      authorityCode: text(b.authorityCode),
    };
  if (b.status === 'awaiting-code' || b.status === 'issued')
    return { status: 'awaiting-code', ...common };
  return {
    status: 'unknown',
    why: `the provider answered 200 with a status Pacioli doesn't know`,
  };
}

function refusedOf(reply: HttpReply): IssueOutcome {
  const b = parse(reply.body);
  return {
    status: 'refused',
    code: text(b?.code) ?? `HTTP_${reply.status}`,
    message: text(b?.message) ?? `The provider refused it (${reply.status}).`,
  };
}

const unknownOf = (reply: HttpReply): IssueOutcome => ({
  status: 'unknown',
  why: `the provider answered ${reply.status}`,
});

export class JsonHttpProvider implements EInvoiceProvider {
  readonly id: string;
  readonly name: string;

  constructor(
    private readonly transport: Transport,
    opts: { id?: string; name?: string } = {}
  ) {
    this.id = opts.id ?? 'fake-http';
    this.name = opts.name ?? 'Fake provider over HTTP (tests)';
  }

  private request(
    ctx: ProviderContext,
    method: HttpRequest['method'],
    path: string,
    body: unknown
  ): Promise<HttpReply> {
    return this.transport.send({
      method,
      path,
      headers: {
        accept: 'application/json',
        authorization: basic(ctx),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? null : JSON.stringify(body),
    });
  }

  async issue(req: IssueRequest, ctx: ProviderContext): Promise<IssueOutcome> {
    const reply = await this.request(ctx, 'POST', '/invoices', req);
    if (reply.status === 200) return invoiceOf(reply);
    if (reply.status === 409) return { status: 'duplicate' };
    if ([401, 403, 422].includes(reply.status)) return refusedOf(reply);
    return unknownOf(reply);
  }

  async lookup(
    clientRef: string,
    ctx: ProviderContext
  ): Promise<LookupOutcome> {
    const reply = await this.request(
      ctx,
      'GET',
      `/invoices/${encodeURIComponent(clientRef)}`,
      undefined
    );
    if (reply.status === 200) return invoiceOf(reply);
    if (reply.status === 404) return { status: 'not-found' };
    if ([401, 403].includes(reply.status)) return refusedOf(reply);
    return unknownOf(reply);
  }

  async authorityCode(
    providerRef: string,
    ctx: ProviderContext
  ): Promise<IssueOutcome> {
    const reply = await this.request(
      ctx,
      'POST',
      `/invoices/by-provider-ref/${encodeURIComponent(
        providerRef
      )}/authority-code`,
      {}
    );
    if (reply.status === 200) return invoiceOf(reply);
    if ([401, 403].includes(reply.status)) return refusedOf(reply);
    return unknownOf(reply);
  }
}
