/**
 * Pacioli (#114, plan-114 §2): a fake e-invoice provider for tests and the
 * farm. No network. Each test scripts what the next calls do:
 *
 * | script          | issue()                                              |
 * |-----------------|------------------------------------------------------|
 * | ok              | issues: series, number, lookup and authority code    |
 * | ok-code-later   | issues; the authority's code comes on authorityCode()|
 * | refused:<CODE>  | refuses; nothing issued                              |
 * | refused:<CODE>:<words> | refuses with the provider's own words         |
 * | timeout-before  | never answers; nothing issued                        |
 * | timeout-after   | issues, then never answers (the lost reply)          |
 * | down            | connection refused at once; nothing issued           |
 *
 * A clientRef it already has answers `duplicate` whatever the script, and
 * `lookup` finds it. With `dedupe = false` (verifier-2 r95: as Viettel says
 * it behaves) it issues again instead: a second invoice under the same
 * clientRef, so a blind resend shows as two in `issued` (scripts for lookup: ok, down, none). It checks the
 * credentials it was made with (refused AUTH otherwise), so a test sees
 * them arrive, and counts what it received (`sends`) and what it issued
 * (`issued`).
 *
 * Adjusting e-invoices (round 6a, contract-114-6a §5): the same scripts. An
 * adjusting request must name its `original` and be a decrease (its total
 * negative); the original must be one this fake issued (its series and
 * number), else it is refused (`ADJUSTING_NO_ORIGINAL`,
 * `ADJUSTING_NOT_DECREASE`, `ORIGINAL_NOT_FOUND`), nothing issued. What it
 * issued keeps the request, `original` included (`adjustingOf`).
 */
import type {
  EInvoiceProvider,
  HeldInvoice,
  IssueOutcome,
  IssueRequest,
  LookupOutcome,
  ProviderContext,
  ProviderCredentials,
} from './provider';

export type FakeScript =
  | 'ok'
  | 'ok-code-later'
  | `refused:${string}`
  | 'timeout-before'
  | 'timeout-after'
  | 'down';
/** `none`: it has the invoice, and its lookup doesn't know it yet. */
export type FakeLookupScript = 'ok' | 'down' | 'none';

interface FakeInvoice {
  clientRef: string;
  request: IssueRequest;
  series: string;
  number: string;
  issuedAt: string;
  lookupCode: string;
  authorityCode: string | null;
  providerRef: string;
}

export class FakeProviderDown extends Error {
  code = 'ECONNREFUSED';
  constructor() {
    super('connect ECONNREFUSED (fake provider down)');
  }
}

/** A promise that never settles (no timer: it doesn't keep the process alive). */
function hang(): Promise<never> {
  return new Promise<never>(() => undefined);
}

const heldOf = ({ request: r }: FakeInvoice): HeldInvoice => ({
  buyerName: r.buyer.name,
  buyerTaxId: r.buyer.taxId,
  issueDate: r.issueDate,
  currency: r.currency,
  total: r.totals.total,
  vat: r.totals.vat,
  lines: r.lines.map(({ name, quantity, amount }) => ({
    name,
    quantity,
    amount,
  })),
  adjusts: r.original
    ? { series: r.original.series, number: r.original.number }
    : null,
});

export class FakeEInvoiceProvider implements EInvoiceProvider {
  id = 'fake';
  /** Every issue() call received, in order (clientRefs). */
  readonly sends: string[] = [];
  /** Every credential presented, to check what arrived. */
  readonly presented: ProviderCredentials[] = [];
  readonly invoices = new Map<string, FakeInvoice>();
  /** Every invoice it issued, a second one under one clientRef included. */
  private readonly all: FakeInvoice[] = [];
  /** false: a clientRef it has is issued again (no duplicate answer). */
  dedupe = true;
  /** What a lookup tells of an invoice (another provider tells less). */
  tells: (held: HeldInvoice) => HeldInvoice | undefined = (held) => held;
  /** Its clock (tools r155: the conformance recordings fix it). */
  now: () => Date = () => new Date();
  private issueScripts: FakeScript[] = [];
  private lookupScripts: FakeLookupScript[] = [];
  private next = 0;

  constructor(readonly expected: ProviderCredentials) {}

  /** The next issue() calls do these, in order; then `ok`. */
  script(...s: FakeScript[]): this {
    this.issueScripts.push(...s);
    return this;
  }

  /** The next lookup() calls do these, in order; then `ok`. */
  scriptLookup(...s: FakeLookupScript[]): this {
    this.lookupScripts.push(...s);
    return this;
  }

  get issued(): FakeInvoice[] {
    return [...this.all];
  }

  private authorized(ctx: ProviderContext): boolean {
    this.presented.push({ ...ctx.credentials });
    return (
      ctx.credentials.username === this.expected.username &&
      ctx.credentials.password === this.expected.password
    );
  }

  private create(req: IssueRequest, withCode: boolean): FakeInvoice {
    this.next += 1;
    const n = String(this.next).padStart(7, '0');
    const inv: FakeInvoice = {
      clientRef: req.clientRef,
      request: req,
      series: req.series ?? '1C26TFK',
      number: n,
      issuedAt: this.now().toISOString(),
      lookupCode: `FAKE${n}`,
      authorityCode: withCode ? `M1-26-FAKE-${n}` : null,
      providerRef: `fake-${n}`,
    };
    this.invoices.set(req.clientRef, inv);
    this.all.push(inv);
    return inv;
  }

  private outcomeOf(inv: FakeInvoice): IssueOutcome {
    return inv.authorityCode
      ? {
          status: 'issued',
          series: inv.series,
          number: inv.number,
          issuedAt: inv.issuedAt,
          lookupCode: inv.lookupCode,
          authorityCode: inv.authorityCode,
          providerRef: inv.providerRef,
        }
      : {
          status: 'awaiting-code',
          series: inv.series,
          number: inv.number,
          issuedAt: inv.issuedAt,
          lookupCode: inv.lookupCode,
          providerRef: inv.providerRef,
        };
  }

  async issue(req: IssueRequest, ctx: ProviderContext): Promise<IssueOutcome> {
    this.sends.push(req.clientRef);
    const script = this.issueScripts.shift() ?? 'ok';
    if (script === 'down') throw new FakeProviderDown();
    if (!this.authorized(ctx))
      return {
        status: 'refused',
        code: 'AUTH',
        message: 'The provider refused the account.',
      };
    if (this.dedupe && this.invoices.has(req.clientRef))
      return { status: 'duplicate' };
    if (script === 'timeout-before') return hang();
    const wrong = this.adjustingWrong(req);
    if (wrong) return wrong;
    if (script.startsWith('refused:')) {
      // refused:<CODE> or refused:<CODE>:<the provider's own message>
      const [code, ...words] = script.slice('refused:'.length).split(':');
      return {
        status: 'refused',
        code,
        message: words.length
          ? words.join(':')
          : `The fake provider refused it (${code}).`,
      };
    }
    const inv = this.create(req, script !== 'ok-code-later');
    if (script === 'timeout-after') return hang();
    return this.outcomeOf(inv);
  }

  async lookup(
    clientRef: string,
    ctx: ProviderContext
  ): Promise<LookupOutcome> {
    await Promise.resolve(); // a network call's async boundary
    const script = this.lookupScripts.shift() ?? 'ok';
    if (script === 'down') throw new FakeProviderDown();
    if (!this.authorized(ctx))
      return {
        status: 'refused',
        code: 'AUTH',
        message: 'The provider refused the account.',
      };
    const inv = this.invoices.get(clientRef);
    if (!inv || script === 'none') return { status: 'not-found' };
    const holds = this.tells(heldOf(inv));
    return { ...this.outcomeOf(inv), ...(holds ? { holds } : {}) };
  }

  /** The adjusting e-invoices it issued, with the original each names. */
  adjustingOf(): FakeInvoice[] {
    return this.all.filter((i) => i.request.kind === 'adjusting');
  }

  /** An adjusting request it can't take: why, as a refusal; else null. */
  private adjustingWrong(req: IssueRequest): IssueOutcome | null {
    if (req.kind !== 'adjusting') return null;
    const refuse = (code: string, message: string): IssueOutcome => ({
      status: 'refused',
      code,
      message,
    });
    const o = req.original;
    if (!o) return refuse('ADJUSTING_NO_ORIGINAL', 'No original e-invoice.');
    if (req.adjustment !== 'decrease' || !req.totals.total.startsWith('-'))
      return refuse('ADJUSTING_NOT_DECREASE', 'Not a decrease.');
    const found = this.all.some(
      (i) =>
        i.request.kind === 'original' &&
        i.series === o.series &&
        i.number === o.number
    );
    if (!found)
      return refuse(
        'ORIGINAL_NOT_FOUND',
        `No e-invoice ${o.series} ${o.number} to adjust.`
      );
    return null;
  }

  async authorityCode(
    providerRef: string,
    ctx: ProviderContext
  ): Promise<IssueOutcome> {
    await Promise.resolve(); // a network call's async boundary
    if (!this.authorized(ctx))
      return {
        status: 'refused',
        code: 'AUTH',
        message: 'The provider refused the account.',
      };
    const inv = this.all.find((i) => i.providerRef === providerRef);
    if (!inv) return { status: 'unknown', why: 'no such invoice' };
    if (!inv.authorityCode) inv.authorityCode = `M1-26-FAKE-${inv.number}`;
    return this.outcomeOf(inv);
  }
}
