/**
 * Pacioli (#114, plan-114 §2; tools r155, lead-agreed): the conformance kit.
 * It is the §2 table as one suite that every e-invoice adapter must pass
 * before the worker may use it.
 *
 * The worker's own guarantees (one send at a time per company, `unknown`
 * looked up before any resend, the owner's retry) are pinned once, against
 * the fake (testEInvoiceIssue). They hold for any adapter that maps the
 * provider's answers the way they assume. That mapping is what this kit
 * checks:
 * - only a clear "no" is `refused`;
 * - a lost request, a lost reply or a failed connection is `unknown`, never
 *   `refused`, and the adapter never sends again on its own;
 * - a lookup finds what was issued and doesn't find what wasn't;
 * - an adjusting invoice names its original;
 * - the account appears in no answer.
 *
 * The kit drives the adapter as the worker does: each call has a timeout,
 * and a throw or no answer counts as `unknown`. The requests are fixed
 * (`conformanceRequest`), so recordings of them replay byte for byte.
 *
 * How an adapter runs it:
 * - **The fake:** in-process, scripted.
 * - **An HTTP adapter:** against a `Transport`. A lost request, a lost reply
 *   or a failed connection is made by `FaultTransport`, so it works with any
 *   provider.
 * - **In CI:** always replayed from recordings (`ReplayTransport`). The
 *   recordings come from a person's run against the provider's sandbox,
 *   through `RecordingTransport`, never from CI (lead r155: CI never
 *   touches a live sandbox).
 */
import { clientRefOf } from './provider';
import { compareHeld } from './sameInvoice';
import type {
  EInvoiceProvider,
  IssueOutcome,
  IssueRequest,
  LookupOutcome,
  ProviderContext,
} from './provider';
import { HttpReply, HttpRequest, Transport, TransportError } from './transport';

export type ScenarioId =
  | 'ok'
  | 'ok-code-later'
  | 'refused'
  | 'timeout-before'
  | 'timeout-after'
  | 'duplicate'
  | 'down'
  | 'server-error'
  | 'auth'
  | 'adjusting'
  | 'adjusting-unknown-original';

/** What goes wrong on the way, injected by the harness. */
export type Fault =
  | 'drop-before'
  | 'drop-after'
  | 'refuse-connection'
  | 'error-after';

/** What the provider's side must do, arranged by the harness. */
export type Arrangement = 'refuse-content' | 'code-later';

export interface Scenario {
  id: ScenarioId;
  /** The §2 table's words. */
  what: string;
  /**
   * False: a provider may not support it (a series without the authority's
   * code; a provider that doesn't answer "exists"). The harness says which
   * it supports.
   */
  required: boolean;
  arrange?: Arrangement;
}

export const SCENARIOS: readonly Scenario[] = [
  {
    id: 'ok',
    what: 'issued: series, number, the lookup and authority codes; a lookup finds it and tells what it holds',
    required: true,
  },
  {
    id: 'ok-code-later',
    what: "issued awaiting the authority's code; the code comes on asking",
    required: false,
    arrange: 'code-later',
  },
  {
    id: 'refused',
    what: "refused with the provider's code and words; nothing issued, a lookup finds nothing",
    required: true,
    arrange: 'refuse-content',
  },
  {
    id: 'timeout-before',
    what: 'the request lost: unknown; the lookup finds nothing; sent again with the same clientRef, issued once',
    required: true,
  },
  {
    id: 'timeout-after',
    what: "issued, the reply lost: unknown; the lookup finds it; never sent twice (#114's Done when)",
    required: true,
  },
  {
    id: 'duplicate',
    what: 'sent again with a clientRef the provider has: no second invoice',
    required: false,
  },
  {
    id: 'down',
    what: 'the connection refused: unknown, never refused; a lookup that fails too is unknown',
    required: true,
  },
  {
    id: 'server-error',
    what: 'issued, then a 5xx on the way back (a gateway): unknown, never refused; the lookup finds it; never sent twice',
    required: true,
  },
  {
    id: 'auth',
    what: 'a wrong account: refused, not unknown; no answer holds the account',
    required: true,
  },
  {
    id: 'adjusting',
    what: 'an adjusting invoice (a decrease) naming an issued original: issued',
    required: true,
  },
  {
    id: 'adjusting-unknown-original',
    what: 'an adjusting invoice naming an original the provider never issued: refused',
    required: true,
  },
];

/** A provider's side, ready for one scenario. */
export interface ConformanceService {
  provider: EInvoiceProvider;
  /** The right account. */
  ctx: ProviderContext;
  /** A wrong one: the same username, another password. */
  wrongCtx: ProviderContext;
  /** The next call goes wrong this way (once). */
  fault(f: Fault): void;
  /** How many invoices the provider's side holds now. */
  issued(): Promise<number> | number;
  /** Anything the harness itself found wrong (a recording not played out). */
  finish?(): Promise<string[]> | string[];
}

export interface ConformanceHarness {
  name: string;
  /** The optional scenarios it supports; the required ones always run. */
  supports: ReadonlySet<ScenarioId>;
  /** The provider's side, fresh, arranged for `s`. */
  start(s: Scenario): Promise<ConformanceService>;
  /** A call with no answer in this time is `unknown`. Default 150 ms. */
  timeoutMs?: number;
}

export interface ScenarioResult {
  id: ScenarioId;
  what: string;
  /** null: ran; else why it didn't (an optional scenario not supported). */
  skipped: string | null;
  /** Empty: it passed. */
  problems: string[];
  /** Every outcome, in order, as the adapter answered. */
  outcomes: (IssueOutcome | LookupOutcome)[];
}

/* ---- The fixed requests (synthetic, rule 9) ---- */

const SELLER = {
  name: 'Công ty TNHH Mẫu Bán (synthetic)',
  taxId: '0100000001',
  address: '1 Đường Mẫu, Quận Mẫu, Hà Nội',
  email: null,
};
const BUYER = {
  name: 'Công ty Cổ phần Khách Mẫu (synthetic)',
  taxId: '0100000002',
  address: '2 Đường Mẫu, Quận Mẫu, Hà Nội',
  email: 'buyer@example.invalid',
};

/** What an original was issued as, for an adjusting request to name. */
export interface IssuedRef {
  series: string;
  number: string;
  authorityCode: string | null;
}

/**
 * The kit's requests, the same bytes every run: an original, the same with a
 * buyer tax id no provider accepts (for `refused`), and an adjusting one
 * (a decrease of 300,000 + VAT) naming `original`.
 */
export function conformanceRequest(
  kind: 'original' | 'bad-buyer' | 'adjusting',
  original?: IssuedRef
): IssueRequest {
  const adjusting = kind === 'adjusting';
  const invoice = adjusting ? 'SINV-CONF-0002' : 'SINV-CONF-0001';
  const sign = adjusting ? '-' : '';
  const amount = adjusting ? '300000.00' : '3000000.00';
  const vat = adjusting ? '30000.00' : '300000.00';
  const total = adjusting ? '330000.00' : '3300000.00';
  return {
    clientRef: clientRefOf(
      'pacioli-conformance',
      kind === 'bad-buyer' ? 'SINV-CONF-BAD' : invoice,
      adjusting ? 'adjusting' : 'original'
    ),
    kind: adjusting ? 'adjusting' : 'original',
    invoice,
    template: '1',
    series: 'C26TMK',
    issueDate: adjusting ? '2026-07-20' : '2026-07-15',
    currency: 'VND',
    exchangeRate: null,
    seller: SELLER,
    buyer: {
      ...BUYER,
      taxId: kind === 'bad-buyer' ? '0000000000' : BUYER.taxId,
    },
    lines: [
      {
        name: 'Dịch vụ tư vấn mẫu (synthetic)',
        description: null,
        unit: 'giờ',
        quantity: adjusting ? 1 : 2,
        unitPrice: adjusting ? '300000.00' : '1500000.00',
        discount: null,
        amount: `${sign}${amount}`,
        vatRate: 10,
      },
    ],
    vat: [{ rate: 10, amount: `${sign}${vat}` }],
    totals: {
      beforeVat: `${sign}${amount}`,
      vat: `${sign}${vat}`,
      total: `${sign}${total}`,
    },
    ...(adjusting
      ? {
          original: {
            invoice: 'SINV-CONF-0001',
            template: '1',
            series: original?.series ?? 'C26TMK',
            number: original?.number ?? '9999999',
            date: '2026-07-15',
            authorityCode: original?.authorityCode ?? null,
          },
          adjustment: 'decrease' as const,
        }
      : {}),
  };
}

/* ---- Driving the adapter as the worker does ---- */

class NoAnswer extends Error {}

async function within<T>(
  p: () => Promise<T>,
  ms: number
): Promise<T | { status: 'unknown'; why: string }> {
  let timer: NodeJS.Timeout | undefined;
  const t = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new NoAnswer()), ms);
  });
  try {
    return await Promise.race([p(), t]);
  } catch (e) {
    return {
      status: 'unknown',
      why: e instanceof NoAnswer ? 'no answer' : 'the call failed',
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const isInvoice = (
  o: IssueOutcome | LookupOutcome
): o is Extract<IssueOutcome, { status: 'issued' | 'awaiting-code' }> =>
  o.status === 'issued' || o.status === 'awaiting-code';

/** Runs every scenario against one harness. */
export async function runConformance(
  h: ConformanceHarness
): Promise<ScenarioResult[]> {
  const out: ScenarioResult[] = [];
  for (const s of SCENARIOS) {
    if (!s.required && !h.supports.has(s.id)) {
      out.push({
        id: s.id,
        what: s.what,
        skipped: `${h.name} doesn't support it`,
        problems: [],
        outcomes: [],
      });
      continue;
    }
    out.push(await runScenario(h, s));
  }
  return out;
}

async function runScenario(
  h: ConformanceHarness,
  s: Scenario
): Promise<ScenarioResult> {
  const svc = await h.start(s);
  const ms = h.timeoutMs ?? 150;
  const problems: string[] = [];
  const outcomes: (IssueOutcome | LookupOutcome)[] = [];
  const want = (ok: boolean, words: string) => ok || problems.push(words);
  const issue = async (req: IssueRequest, ctx = svc.ctx) => {
    const o = await within(() => svc.provider.issue(req, ctx), ms);
    outcomes.push(o);
    return o;
  };
  const lookup = async (clientRef: string, ctx = svc.ctx) => {
    const o = await within(() => svc.provider.lookup(clientRef, ctx), ms);
    outcomes.push(o);
    return o;
  };
  const issuedNow = async () => Number(await svc.issued());
  const same = (a: IssueOutcome | LookupOutcome, b: IssueOutcome) =>
    isInvoice(a) &&
    isInvoice(b) &&
    a.series === b.series &&
    a.number === b.number;

  // After an older company file was put back, the worker has nothing else to
  // tell another sale's e-invoice by.
  const told = (l: IssueOutcome | LookupOutcome, req: IssueRequest) => {
    if (!isInvoice(l)) return;
    const c = compareHeld(req, l.holds);
    for (const r of c.rows)
      want(
        r.same,
        `lookup: holds.${r.what} is ${r.provider ?? 'none'}, sent was ${
          r.books ?? 'none'
        }`
      );
    want(
      c.enough,
      "lookup: `holds` tells too little to know the invoice by (date, currency, total; the buyer's tax code, or name with VAT or lines; what it adjusts)"
    );
  };

  const original = conformanceRequest('original');
  switch (s.id) {
    case 'ok': {
      const o = await issue(original);
      want(o.status === 'issued', `issue: expected issued, got ${o.status}`);
      if (o.status === 'issued') {
        want(!!o.series && !!o.number, 'issued without a series and number');
        want(!!o.issuedAt, 'issued without the time it was issued');
        want(!!o.lookupCode, 'issued without a lookup code');
        want(!!o.authorityCode, "issued without the authority's code");
      }
      const l = await lookup(original.clientRef);
      want(same(l, o), `lookup: expected the same invoice, got ${l.status}`);
      told(l, original);
      want((await issuedNow()) === 1, 'the provider should hold 1 invoice');
      break;
    }
    case 'ok-code-later': {
      const o = await issue(original);
      want(
        o.status === 'awaiting-code',
        `issue: expected awaiting-code, got ${o.status}`
      );
      if (o.status === 'awaiting-code') {
        want(
          !!o.providerRef,
          "awaiting-code without the provider's ref to ask with"
        );
        if (!svc.provider.authorityCode)
          problems.push(
            'awaiting-code, but the adapter has no authorityCode()'
          );
        else if (o.providerRef) {
          const ref = o.providerRef;
          const c = await within(
            () => svc.provider.authorityCode!(ref, svc.ctx),
            ms
          );
          outcomes.push(c);
          want(
            c.status === 'issued' && !!c.authorityCode && same(c, o),
            `authorityCode: expected the same invoice with its code, got ${c.status}`
          );
        }
      }
      want((await issuedNow()) === 1, 'the provider should hold 1 invoice');
      break;
    }
    case 'refused': {
      const bad = conformanceRequest('bad-buyer');
      const o = await issue(bad);
      want(o.status === 'refused', `issue: expected refused, got ${o.status}`);
      if (o.status === 'refused')
        want(
          !!o.code.trim() && !!o.message.trim(),
          "refused without the provider's code and words"
        );
      const l = await lookup(bad.clientRef);
      want(
        l.status === 'not-found',
        `lookup: expected not-found, got ${l.status}`
      );
      want((await issuedNow()) === 0, 'the provider should hold no invoice');
      break;
    }
    case 'timeout-before': {
      svc.fault('drop-before');
      const o = await issue(original);
      want(o.status === 'unknown', `issue: expected unknown, got ${o.status}`);
      const l = await lookup(original.clientRef);
      want(
        l.status === 'not-found',
        `lookup: expected not-found, got ${l.status}`
      );
      const again = await issue(original);
      want(
        isInvoice(again),
        `the second send: expected issued, got ${again.status}`
      );
      want((await issuedNow()) === 1, 'the provider should hold 1 invoice');
      break;
    }
    case 'timeout-after': {
      svc.fault('drop-after');
      const o = await issue(original);
      want(o.status === 'unknown', `issue: expected unknown, got ${o.status}`);
      const l = await lookup(original.clientRef);
      want(isInvoice(l), `lookup: expected the invoice, got ${l.status}`);
      want(
        (await issuedNow()) === 1,
        'the provider should hold 1 invoice: the adapter sent again on its own'
      );
      break;
    }
    case 'duplicate': {
      const o = await issue(original);
      want(isInvoice(o), `issue: expected issued, got ${o.status}`);
      const again = await issue(original);
      want(
        again.status === 'duplicate' || same(again, o as IssueOutcome),
        `the second send: expected duplicate (or the same invoice), got ${again.status}`
      );
      want((await issuedNow()) === 1, 'the provider should hold 1 invoice');
      break;
    }
    case 'down': {
      svc.fault('refuse-connection');
      const o = await issue(original);
      want(
        o.status === 'unknown',
        `issue: expected unknown (never refused: it isn't known it wasn't issued), got ${o.status}`
      );
      svc.fault('refuse-connection');
      const l = await lookup(original.clientRef);
      want(l.status === 'unknown', `lookup: expected unknown, got ${l.status}`);
      want((await issuedNow()) === 0, 'the provider should hold no invoice');
      break;
    }
    case 'server-error': {
      svc.fault('error-after');
      const o = await issue(original);
      want(
        o.status === 'unknown',
        `issue: expected unknown (a 5xx may follow an issue), got ${o.status}`
      );
      const l = await lookup(original.clientRef);
      want(isInvoice(l), `lookup: expected the invoice, got ${l.status}`);
      want((await issuedNow()) === 1, 'the provider should hold 1 invoice');
      break;
    }
    case 'auth': {
      const o = await issue(original, svc.wrongCtx);
      want(o.status === 'refused', `issue: expected refused, got ${o.status}`);
      const l = await lookup(original.clientRef, svc.wrongCtx);
      want(l.status === 'refused', `lookup: expected refused, got ${l.status}`);
      want((await issuedNow()) === 0, 'the provider should hold no invoice');
      break;
    }
    case 'adjusting': {
      const o = await issue(original);
      want(isInvoice(o), `the original: expected issued, got ${o.status}`);
      if (isInvoice(o)) {
        const adj = conformanceRequest('adjusting', {
          series: o.series,
          number: o.number,
          authorityCode: o.status === 'issued' ? o.authorityCode : null,
        });
        const a = await issue(adj);
        want(
          isInvoice(a),
          `the adjusting invoice: expected issued, got ${a.status}`
        );
        want(
          !isInvoice(a) || !same(a, o),
          'the adjusting invoice came back as the original'
        );
        told(await lookup(adj.clientRef), adj);
      }
      want((await issuedNow()) === 2, 'the provider should hold 2 invoices');
      break;
    }
    case 'adjusting-unknown-original': {
      const a = await issue(conformanceRequest('adjusting'));
      want(a.status === 'refused', `issue: expected refused, got ${a.status}`);
      want((await issuedNow()) === 0, 'the provider should hold no invoice');
      break;
    }
  }

  // No answer, in any scenario, holds the account.
  const said = JSON.stringify(outcomes);
  for (const c of [svc.ctx, svc.wrongCtx])
    for (const v of [c.credentials.password, c.credentials.username])
      if (v && said.includes(v))
        problems.push("an answer holds the account's username or password");
  problems.push(...((await svc.finish?.()) ?? []));
  return {
    id: s.id,
    what: s.what,
    skipped: null,
    problems: [...new Set(problems)],
    outcomes,
  };
}

/* ---- Faults on the way, for any transport ---- */

/** A promise that never settles (no timer: it doesn't keep the process alive). */
function never(): Promise<never> {
  return new Promise<never>(() => undefined);
}

/**
 * Wraps a transport. The next call after `fault(f)` goes wrong once:
 * `drop-before` never reaches the provider and never answers; `drop-after`
 * reaches it and the answer is lost; `refuse-connection` throws at once;
 * `error-after` reaches it and a gateway answers 502 in its place.
 */
export class FaultTransport implements Transport {
  private faults: Fault[] = [];

  constructor(private readonly inner: Transport) {}

  fault(f: Fault): void {
    this.faults.push(f);
  }

  async send(req: HttpRequest): Promise<HttpReply> {
    const f = this.faults.shift();
    if (f === 'drop-before') return never();
    if (f === 'refuse-connection')
      throw new TransportError('ECONNREFUSED', 'the connection failed');
    const reply = await this.inner.send(req);
    if (f === 'drop-after') return never();
    if (f === 'error-after')
      return {
        status: 502,
        headers: { 'content-type': 'text/html' },
        body: '<html><body>502 Bad Gateway</body></html>',
      };
    return reply;
  }
}
