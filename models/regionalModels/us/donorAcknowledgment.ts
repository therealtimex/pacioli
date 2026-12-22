/**
 * Pacioli (#91, preview): donor contributions, values in return and
 * acknowledgments (IRS Publication 1771, rev. 11-2023). Read-only here.
 *
 * - **Contribution accounts:** an Income account whose own `contribution`
 *   is Cash or In-kind, or empty and its nearest ancestor with a value says
 *   so. `None` on a child wins over its group's flag.
 * - **A contribution:** one posted document's net credit to contribution
 *   accounts of one kind, for one party, read from the live ledger rows
 *   (`reverted = 0`), dated by the document's ledger date, in company
 *   currency. A document netting to 0 or less (a credit note, a refund) is
 *   an adjustment: in the donor's totals, in no letter and no check.
 * - **A discounted invoice (issue 219):** its gift is what it charged for the
 *   gift lines, after their discounts and points (discountedNets), not the
 *   full amount revenue keeps: the donor never owed, or gave, the rest.
 * - **Value in return:** `ContributionBenefit` records keyed by the
 *   document line. Never posted: revenue keeps the full amount.
 * - **Acknowledged:** a `DonorAcknowledgment` of the donor and year lists
 *   the document with the same amount; disclosed: with the same value too.
 *
 * Nothing here posts or changes a document.
 */
import { inBooks } from 'models/baseModels/Invoice/bookRate';
import type { Fyo } from 'fyo';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';

export type ContributionKind = 'Cash' | 'In-kind';
export const CONTRIBUTION_SETTINGS = ['', 'Cash', 'In-kind', 'None'] as const;

/** IRS Publication 1771: a written acknowledgment for a single contribution of $250 or more. */
export const ACKNOWLEDGMENT_THRESHOLD = '250.00';
/** IRS Publication 1771: a disclosure for a quid pro quo contribution of more than $75. */
export const DISCLOSURE_THRESHOLD = '75.00';

const SCALE = 100n; // cents: amounts are read and summed in hundredths

/** A decimal string (or number) to cents, rounded half away from zero. */
export function toCents(v: unknown): bigint {
  if (v === null || v === undefined || v === '') return 0n;
  const s = String(v).trim();
  const m = /^(-)?(\d*)(?:\.(\d*))?$/.exec(s);
  if (!m) {
    const n = Number(s);
    if (!Number.isFinite(n)) return 0n;
    return BigInt(Math.round(n * 100));
  }
  const neg = m[1] === '-';
  const whole = BigInt(m[2] || '0');
  const frac = (m[3] ?? '').padEnd(3, '0');
  let cents = whole * SCALE + BigInt(frac.slice(0, 2));
  if (Number(frac[2]) >= 5) cents += 1n;
  return neg ? -cents : cents;
}

export function centsToString(c: bigint): string {
  const neg = c < 0n;
  const a = neg ? -c : c;
  return `${neg ? '-' : ''}${a / SCALE}.${String(a % SCALE).padStart(2, '0')}`;
}

/** Each Income account's own setting and resolved kind (null: not a contribution account). */
export async function contributionAccounts(fyo: Fyo): Promise<
  Map<
    string,
    {
      own: string;
      kind: ContributionKind | null;
      isGroup: boolean;
      rootType: string;
    }
  >
> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'parentAccount', 'contribution', 'isGroup', 'rootType'],
  })) as Record<string, unknown>[];
  const byName = new Map(rows.map((r) => [String(r.name), r]));
  const out = new Map<
    string,
    {
      own: string;
      kind: ContributionKind | null;
      isGroup: boolean;
      rootType: string;
    }
  >();
  for (const r of rows) {
    if (r.rootType !== 'Income') continue;
    let kind: ContributionKind | null = null;
    let cur: Record<string, unknown> | undefined = r;
    const seen = new Set<string>();
    while (cur && !seen.has(String(cur.name))) {
      seen.add(String(cur.name));
      const own = String(cur.contribution ?? '');
      if (own) {
        kind = own === 'Cash' || own === 'In-kind' ? own : null;
        break;
      }
      cur = cur.parentAccount
        ? byName.get(String(cur.parentAccount))
        : undefined;
    }
    out.set(String(r.name), {
      own: String(r.contribution ?? ''),
      kind,
      isGroup: Boolean(r.isGroup),
      rootType: String(r.rootType),
    });
  }
  return out;
}

/** The resolved kind of one account (null for none, or not Income). */
export async function contributionKindOf(
  fyo: Fyo,
  account: string
): Promise<ContributionKind | null> {
  return (await contributionAccounts(fyo)).get(account)?.kind ?? null;
}

export interface ContributionLine {
  row: string;
  account: string;
  amount: bigint;
  value: bigint;
  description: string | null;
}

export interface Contribution {
  schemaName: string;
  name: string;
  party: string;
  date: string;
  kind: ContributionKind;
  amount: bigint;
  valueInReturn: bigint;
  lines: ContributionLine[];
  /**
   * v2 (lead): credit notes made against this gift's invoice in the same
   * year, netted into `amount` (and so into the letter).
   */
  returns: { schemaName: string; name: string; date: string; amount: bigint }[];
  /**
   * v2 addendum (lead): a sales invoice counts only for what was paid in
   * the year (`amount`). `invoiced` is its contribution net of credit notes,
   * `pledged` what of it was still unpaid at the year's end, `invoiceDate`
   * its own date. Absent on journal-entry gifts (the entry is the money).
   */
  invoiced?: bigint;
  pledged?: bigint;
  /**
   * Issue 219 (lead; the figure itself is issue 220): how much of `amount`
   * was written off when the invoice was settled, not paid in. It counts as
   * received: right for a card company's fee, too high if it was forgiven.
   */
  writtenOff?: bigint;
  /** Settlement amounts still needing the owner's evidence-backed choice. */
  unresolved?: bigint;
  settlementReviews?: SettlementReview[];
  invoiceDate?: string;
  /**
   * v3 (lead, verifier v2 must 1): of an invoice gift, the contribution
   * received by the year's end and before its start; the value in return
   * is taken in the same share (see contributionsOfYear).
   */
  receivedToEnd?: bigint;
  receivedBefore?: bigint;
  /** The whole value in return of an invoice gift, across its years. */
  valueInReturnTotal?: bigint;
}

export type SettlementPurpose = 'processor_fee' | 'forgiven' | 'unknown';
export interface SettlementReview {
  sourceType: 'Payment' | 'JournalEntry';
  sourceName: string;
  date: string;
  sourceRow: string;
  invoice: string;
  amount: bigint;
  purpose: SettlementPurpose;
  evidence: string | null;
  setBy: string | null;
  setAt: string | null;
}

export const settlementPurposeName = (sourceType: string, sourceRow: string) =>
  `donor-settlement:${sourceType}:${sourceRow}`;

export interface CoveredItem {
  schemaName: string;
  name: string;
  date: string;
  amount: string;
  valueInReturn: string;
  deductible: string;
  /** What was given in return, as printed. */
  description?: string | null;
}

export interface AcknowledgmentRow {
  name: string;
  party: string;
  year: number;
  date: string;
  covered: CoveredItem[];
}

export const deductibleOf = (amount: bigint, value: bigint) =>
  amount > value ? amount - value : 0n;

function isoDay(v: unknown): string {
  // Ledger dates are UTC midnight of the calendar day: read with UTC.
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const s = String(v ?? '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  return Number.isNaN(+d) ? s.slice(0, 10) : d.toISOString().slice(0, 10);
}

export interface YearContributions {
  contributions: Contribution[];
  /** Documents netting to 0 or less on contribution accounts, per party. */
  adjustments: Contribution[];
  /** Contribution-account rows with no party: count of documents and total. */
  unattributed: {
    count: number;
    total: bigint;
    /** 91b (Product/UX S3 6): each document, to open and correct. */
    entries: {
      schemaName: string;
      name: string;
      date: string;
      amount: bigint;
    }[];
  };
  /**
   * v2 addendum: sales invoices with nothing received in the year and
   * something still unpaid at its end (`pledged`): no letter line.
   */
  pledges: Contribution[];
}

/**
 * Every contribution, adjustment and unattributed row dated in `year`
 * (1 Jan–31 Dec; ledger dates are UTC midnight of the calendar day).
 */
export async function contributionsOfYear(
  fyo: Fyo,
  year: number,
  party?: string
): Promise<YearContributions> {
  const accounts = await contributionAccounts(fyo);
  const names = [...accounts]
    .filter(([, a]) => a.kind && !a.isGroup)
    .map(([n]) => n);
  const empty = {
    contributions: [],
    adjustments: [],
    unattributed: { count: 0, total: 0n, entries: [] },
    pledges: [],
  };
  if (!names.length) return empty;
  const raw = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: [
      'date',
      'party',
      'account',
      'debit',
      'credit',
      'referenceType',
      'referenceName',
    ],
    filters: { reverted: false, account: ['in', names] },
  })) as Record<string, unknown>[];
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  const docs = new Map<string, Contribution>();
  const anon = new Map<
    string,
    { schemaName: string; name: string; date: string; amount: bigint }
  >();
  // v2 addendum: cash gifts by sales invoice, all their rows up to the
  // year's end (credit notes included), received by payment below.
  const invoiced = new Map<string, Contribution>();
  for (const r of raw) {
    const date = isoDay(r.date);
    const net = toCents(r.credit) - toCents(r.debit);
    const p = String(r.party ?? '');
    const docKey = `${String(r.referenceType)}\u0000${String(r.referenceName)}`;
    if (
      p &&
      String(r.referenceType) === ModelNameEnum.SalesInvoice &&
      accounts.get(String(r.account))!.kind === 'Cash'
    ) {
      if (date > to || (party && p !== party)) continue;
      const key = `${String(r.referenceName)}\u0000${p}`;
      const c = invoiced.get(key);
      if (c) c.amount += net;
      else
        invoiced.set(key, {
          schemaName: ModelNameEnum.SalesInvoice,
          name: String(r.referenceName),
          party: p,
          date,
          kind: 'Cash',
          amount: net,
          valueInReturn: 0n,
          lines: [],
          returns: [],
        });
      continue;
    }
    if (date < from || date > to) continue;
    if (!p) {
      const a = anon.get(docKey);
      if (a) {
        a.amount += net;
        if (date < a.date) a.date = date;
      } else
        anon.set(docKey, {
          schemaName: String(r.referenceType),
          name: String(r.referenceName),
          date,
          amount: net,
        });
      continue;
    }
    if (party && p !== party) continue;
    const kind = accounts.get(String(r.account))!.kind!;
    const key = `${docKey}\u0000${p}\u0000${kind}`;
    const c = docs.get(key);
    if (c) {
      c.amount += net;
      if (date < c.date) c.date = date;
    } else {
      docs.set(key, {
        schemaName: String(r.referenceType),
        name: String(r.referenceName),
        party: p,
        date,
        kind,
        amount: net,
        valueInReturn: 0n,
        lines: [],
        returns: [],
      });
    }
  }
  // Issue 219: a discounted invoice's gift is what it charged for it.
  const byInvoice = [...docs.values(), ...invoiced.values()].filter(
    (c) => c.schemaName === ModelNameEnum.SalesInvoice
  );
  const discounted = await discountedInvoices(
    fyo,
    byInvoice.map((c) => c.name)
  );
  for (const c of byInvoice) {
    if (!discounted.has(c.name)) continue;
    const lines = await contributionLines(
      fyo,
      c.schemaName,
      c.name,
      c.party,
      accounts,
      c.kind
    );
    c.amount = lines.reduce((sum, l) => sum + l.amount, 0n);
  }
  const pledges: Contribution[] = [];
  for (const c of await receivedByPayment(fyo, invoiced, from, to)) {
    if (
      c.amount !== 0n ||
      (c.unresolved ?? 0n) > 0n ||
      (c.settlementReviews ?? []).length > 0 ||
      (c.invoiced ?? 0n) <= 0n
    ) {
      docs.set(`${c.schemaName}\u0000${c.name}\u0000${c.party}\u0000Cash`, c);
    } else if ((c.pledged ?? 0n) > 0n) {
      pledges.push(c);
    }
  }
  for (const c of [...docs.values(), ...pledges]) {
    c.lines = await contributionLines(
      fyo,
      c.schemaName,
      c.name,
      c.party,
      accounts,
      c.kind
    );
    c.valueInReturn = c.lines.reduce((s, l) => s + l.value, 0n);
    if (c.invoiced !== undefined) {
      // v3 (lead): a gift paid in parts takes its value in return in the
      // same share as the amount received, to the cent; once it is all
      // received the whole value is taken, so the last payment takes the
      // remainder and the years add up to the value exactly.
      const total = c.valueInReturn;
      const whole = c.invoiced;
      const valueAt = (received: bigint) =>
        whole <= 0n || received <= 0n
          ? 0n
          : received >= whole
          ? total
          : (total * received + whole / 2n) / whole;
      c.valueInReturnTotal = total;
      c.valueInReturn =
        valueAt(c.receivedToEnd ?? 0n) - valueAt(c.receivedBefore ?? 0n);
    }
  }
  // v2 (lead): a credit note made against a gift's invoice (returnAgainst),
  // for the same donor and kind in the same year, is netted into that gift:
  // the letter states what the donor actually gave. A refund the books
  // can't tie to one gift (a journal entry) stays an adjustment.
  for (const [key, c] of [...docs]) {
    if (c.amount > 0n || c.schemaName !== ModelNameEnum.SalesInvoice) continue;
    const [head] = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
      fields: ['returnAgainst'],
      filters: { name: c.name },
    })) as Record<string, unknown>[];
    const against = head?.returnAgainst ? String(head.returnAgainst) : '';
    if (!against) continue;
    const target = docs.get(
      `${ModelNameEnum.SalesInvoice}\u0000${against}\u0000${c.party}\u0000${c.kind}`
    );
    if (!target || target === c) continue;
    target.amount += c.amount;
    target.returns.push({
      schemaName: c.schemaName,
      name: c.name,
      date: c.date,
      amount: c.amount,
    });
    docs.delete(key);
  }
  const all = [...docs.values()].sort((a, b) =>
    a.party !== b.party
      ? a.party < b.party
        ? -1
        : 1
      : a.date !== b.date
      ? a.date < b.date
        ? -1
        : 1
      : a.name < b.name
      ? -1
      : 1
  );
  let anonTotal = 0n;
  for (const v of anon.values()) anonTotal += v.amount;
  const entries = [...anon.values()].sort((a, b) =>
    a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.name < b.name ? -1 : 1
  );
  return {
    contributions: all.filter(
      (c) => c.amount > 0n || (c.unresolved ?? 0n) > 0n || (c.settlementReviews ?? []).length > 0
    ),
    adjustments: all.filter(
      (c) => c.amount <= 0n && (c.unresolved ?? 0n) === 0n && !(c.settlementReviews ?? []).length
    ),
    unattributed: { count: anon.size, total: anonTotal, entries },
    pledges: pledges.sort((a, b) =>
      a.party !== b.party
        ? a.party < b.party
          ? -1
          : 1
        : a.name < b.name
        ? -1
        : 1
    ),
  };
}

/**
 * v2 addendum (lead): money actually received. A gift by sales invoice
 * counts in a year only for what was paid in it: payments allocated to the
 * invoice (Receive; a Pay against one of its credit notes is a refund) and
 * journal lines settling it, dated in the year. A credit note made against
 * the invoice (returnAgainst) is netted into it. When the invoice has other
 * lines (or tax), what was paid counts toward the contribution pro rata,
 * never above the contribution: received to date =
 * min(paid to date × contribution ÷ invoice total, contribution), and the
 * year's amount is received to its end less received before it.
 */
async function receivedByPayment(
  fyo: Fyo,
  invoiced: Map<string, Contribution>,
  from: string,
  to: string
): Promise<Contribution[]> {
  const heads = new Map<
    string,
    { date: string; against: string; grand: bigint; live: boolean }
  >();
  const head = async (name: string) => {
    if (!heads.has(name)) {
      const [h] = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
        fields: [
          'date',
          'returnAgainst',
          'baseGrandTotal',
          'submitted',
          'cancelled',
        ],
        filters: { name },
      })) as Record<string, unknown>[];
      heads.set(name, {
        date: isoDay(h?.date),
        against: h?.returnAgainst ? String(h.returnAgainst) : '',
        grand: toCents(h?.baseGrandTotal),
        live: !!h?.submitted && !h?.cancelled,
      });
    }
    return heads.get(name)!;
  };
  // Credit notes into their invoice.
  const gifts = new Map<
    string,
    Contribution & {
      grand: bigint;
      docs: string[];
      /** 91b: the credit notes dated in the year (from on), to take off
       *  the gift as it stood before the year. */
      laterAmount: bigint;
      laterGrand: bigint;
    }
  >();
  const notes: Contribution[] = [];
  for (const c of invoiced.values()) {
    const h = await head(c.name);
    if (h.against) {
      notes.push(c);
      continue;
    }
    gifts.set(`${c.name}\u0000${c.party}`, {
      ...c,
      date: h.date,
      invoiceDate: h.date,
      grand: h.grand,
      docs: [c.name],
      laterAmount: 0n,
      laterGrand: 0n,
    });
  }
  const out: Contribution[] = [];
  for (const n of notes) {
    const h = await head(n.name);
    const g = gifts.get(`${h.against}\u0000${n.party}`);
    if (!g) {
      // A credit note whose invoice is no gift of this donor: as posted.
      if (h.date >= from) out.push({ ...n, date: h.date });
      continue;
    }
    g.amount += n.amount;
    g.grand += h.grand;
    if (h.date >= from) {
      g.laterAmount += n.amount;
      g.laterGrand += h.grand;
    }
    g.docs.push(n.name);
    g.returns.push({
      schemaName: n.schemaName,
      name: n.name,
      date: h.date,
      amount: n.amount,
    });
  }
  for (const g of gifts.values()) {
    const settled = await settlementsOf(fyo, g.docs);
    const paidBy = (
      end: string,
      before = false,
      omit: (x: Settlement) => bigint = () => 0n
    ) =>
      settled
        .filter((x) => (before ? x.date < end : x.date <= end))
        .reduce((s, x) => s + x.amount - omit(x), 0n);
    const contribution = g.amount;
    const shareOf = (paid: bigint, whole: bigint, grand: bigint) => {
      if (whole <= 0n || grand <= 0n || paid <= 0n) return 0n;
      const v = (paid * whole + grand / 2n) / grand;
      return v > whole ? whole : v;
    };
    const eligibleOff = (x: Settlement) =>
      x.writtenOff > 0n && x.purpose !== 'processor_fee'
        ? x.writtenOff
        : 0n;
    const toEnd = shareOf(paidBy(to, false, eligibleOff), contribution, g.grand);
    const settledToEnd = shareOf(paidBy(to), contribution, g.grand);
    // 91b (lead): received before the year is read on the gift as it stood
    // then, without the year's own credit notes. A credit note in a later
    // year than the payment then reads as its negative amount in its year
    // (an adjustment), not 0.
    const before = shareOf(
      paidBy(from, true, eligibleOff),
      contribution - g.laterAmount,
      g.grand - g.laterGrand
    );
    const amount = toEnd - before;
    const withoutUnknown = (x: Settlement) =>
      x.writtenOff > 0n && x.purpose === 'forgiven'
        ? x.writtenOff
        : 0n;
    const unresolved =
      shareOf(paidBy(to, false, withoutUnknown), contribution, g.grand) -
      shareOf(
        paidBy(from, true, withoutUnknown),
        contribution - g.laterAmount,
        g.grand - g.laterGrand
      ) - amount;
    const reviews = settled
      .filter(
        (x) =>
          x.writtenOff > 0n && x.date >= from && x.date <= to &&
          (x.invoice === g.name || g.docs.includes(x.invoice))
      )
      .map((x) => ({
        sourceType: x.sourceType,
        sourceName: x.sourceName,
        date: x.date,
        sourceRow: x.sourceRow,
        invoice: x.invoice,
        amount: shareOf(x.writtenOff, contribution, g.grand),
        purpose: x.purpose,
        evidence: x.evidence,
        setBy: x.setBy,
        setAt: x.setAt,
      }));
    const firstPaid = settled.find(
      (x) => x.date >= from && x.date <= to && x.amount > 0n
    );
    const firstReturn = g.returns.find((r) => r.date >= from && r.date <= to);
    const activeInYear =
      amount !== 0n ||
      reviews.length > 0 ||
      g.invoiceDate! >= from ||
      g.returns.some((r) => r.date >= from);
    if (!activeInYear && settledToEnd >= contribution) continue;
    const { grand: _g, docs: _d, laterAmount: _a, laterGrand: _lg, ...c } = g;
    out.push({
      ...c,
      date:
        amount < 0n && firstReturn
          ? firstReturn.date
          : firstPaid?.date ?? g.invoiceDate!,
      amount,
      invoiced: contribution,
      pledged: contribution > settledToEnd ? contribution - settledToEnd : 0n,
      receivedToEnd: toEnd,
      receivedBefore: before,
      writtenOff: reviews.reduce((s, r) => s + r.amount, 0n),
      unresolved: unresolved > 0n ? unresolved : 0n,
      settlementReviews: reviews,
    });
  }
  return out;
}

/**
 * Live payments and settling journal lines on these invoices, by date: a
 * Receive is money in, a Pay (a refund) money out. `writtenOff`: how much of
 * the amount was no money: a payment's write-off (its share, where the payment
 * settles several invoices), or a journal entry's debits to expenses. Exported
 * for its pin.
 */
export interface Settlement {
  date: string;
  amount: bigint;
  writtenOff: bigint;
  sourceType: 'Payment' | 'JournalEntry';
  sourceName: string;
  sourceRow: string;
  invoice: string;
  purpose: SettlementPurpose;
  evidence: string | null;
  setBy: string | null;
  setAt: string | null;
}

export async function settlementsOf(
  fyo: Fyo,
  names: string[]
): Promise<Settlement[]> {
  const out: Settlement[] = [];
  const part = (amount: bigint, of: bigint, whole: bigint) =>
    whole > 0n && of > 0n ? (amount * of) / whole : 0n;
  const pays = (await fyo.db.getAllRaw(ModelNameEnum.PaymentFor, {
    fields: ['name', 'parent', 'referenceName', 'amount'],
    filters: {
      referenceType: ModelNameEnum.SalesInvoice,
      referenceName: ['in', names],
    },
  })) as Record<string, unknown>[];
  for (const p of pays) {
    const [h] = (await fyo.db.getAllRaw(ModelNameEnum.Payment, {
      fields: [
        'date',
        'paymentType',
        'submitted',
        'cancelled',
        'amount',
        'writeoff',
      ],
      filters: { name: String(p.parent) },
    })) as Record<string, unknown>[];
    if (!h?.submitted || h.cancelled) continue;
    const a = toCents(p.amount);
    const off = part(a, toCents(h.writeoff), toCents(h.amount));
    out.push({
      date: isoDay(h.date),
      amount: h.paymentType === 'Pay' ? -a : a,
      writtenOff: h.paymentType === 'Pay' ? -off : off,
      sourceType: 'Payment',
      sourceName: String(p.parent),
      sourceRow: String(p.name),
      invoice: String(p.referenceName),
      purpose: 'unknown',
      evidence: null,
      setBy: null,
      setAt: null,
    });
  }
  const lines = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: ['name', 'parent', 'referenceName', 'debit', 'credit'],
    filters: {
      referenceType: ModelNameEnum.SalesInvoice,
      referenceName: ['in', names],
    },
  })) as Record<string, unknown>[];
  for (const l of lines) {
    const [h] = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
      fields: ['date', 'submitted', 'cancelled'],
      filters: { name: String(l.parent) },
    })) as Record<string, unknown>[];
    if (!h?.submitted || h.cancelled) continue;
    const amount = toCents(l.credit) - toCents(l.debit);
    const all = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
      fields: ['account', 'debit'],
      filters: { parent: String(l.parent) },
    })) as Record<string, unknown>[];
    let debits = 0n;
    let expenses = 0n;
    for (const row of all) {
      debits += toCents(row.debit);
      if (
        toCents(row.debit) > 0n &&
        (await fyo.getValue(
          ModelNameEnum.Account,
          String(row.account),
          'rootType'
        )) === 'Expense'
      )
        expenses += toCents(row.debit);
    }
    out.push({
      date: isoDay(h.date),
      amount,
      writtenOff: amount > 0n ? part(amount, expenses, debits) : 0n,
      sourceType: 'JournalEntry',
      sourceName: String(l.parent),
      sourceRow: String(l.name),
      invoice: String(l.referenceName),
      purpose: 'unknown',
      evidence: null,
      setBy: null,
      setAt: null,
    });
  }
  const rows = out.filter((x) => x.writtenOff > 0n);
  if (rows.length) {
    const saved = (await fyo.db.getAllRaw(ModelNameEnum.DonorSettlementPurpose, {
      fields: [
        'name', 'sourceType', 'sourceName', 'sourceRow', 'invoice', 'amount',
        'purpose', 'evidence', 'setBy', 'setAt',
      ],
      filters: {
        name: ['in', rows.map((x) => settlementPurposeName(x.sourceType, x.sourceRow))],
      },
    })) as Record<string, unknown>[];
    const byName = new Map(saved.map((x) => [String(x.name), x]));
    for (const row of rows) {
      const saved = byName.get(settlementPurposeName(row.sourceType, row.sourceRow));
      if (
        !saved ||
        saved.sourceName !== row.sourceName ||
        saved.invoice !== row.invoice ||
        toCents(saved.amount) !== row.writtenOff
      ) continue;
      const purpose = String(saved.purpose);
      if (purpose !== 'processor_fee' && purpose !== 'forgiven' && purpose !== 'unknown') continue;
      row.purpose = purpose;
      row.evidence = String(saved.evidence ?? '');
      row.setBy = String(saved.setBy ?? '');
      row.setAt = String(saved.setAt ?? '');
    }
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** Of these sales invoices, those with a discount or points redeemed. */
async function discountedInvoices(
  fyo: Fyo,
  names: string[]
): Promise<Set<string>> {
  const out = new Set<string>();
  if (!names.length) return out;
  const isSet = (v: unknown) => !!v && Number(v) !== 0;
  const heads = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: [
      'name',
      'discountPercent',
      'discountAmount',
      'redeemLoyaltyPoints',
    ],
    filters: { name: ['in', names] },
  })) as Record<string, unknown>[];
  for (const h of heads)
    if (
      isSet(h.discountPercent) ||
      isSet(h.discountAmount) ||
      isSet(h.redeemLoyaltyPoints)
    )
      out.add(String(h.name));
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoiceItem, {
    fields: ['parent', 'itemDiscountPercent', 'itemDiscountAmount'],
    filters: { parent: ['in', names] },
  })) as Record<string, unknown>[];
  for (const r of rows)
    if (isSet(r.itemDiscountPercent) || isSet(r.itemDiscountAmount))
      out.add(String(r.parent));
  return out;
}

/**
 * Issue 219: what each line of a discounted invoice charged before tax, in
 * the company's currency, by row name: the line's base as it posted
 * (Invoice.postedBases: after its own discount and its share of the
 * invoice's, and of points redeemed), signed (a credit note's are negative).
 *
 * The cents follow the running total, so the lines add up to what the
 * invoice charged, and a gift paid in full is what was paid. An invoice
 * posted before the discounts were shared over its lines has its total less
 * its tax shared by the lines' bases.
 */
async function discountedNets(
  fyo: Fyo,
  name: string
): Promise<Map<string, bigint>> {
  const invoice = (await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, name, {
    skipDocumentCache: true,
  })) as Invoice;
  await invoice.loadPostedDiscounting();
  const zero = fyo.pesa(0);
  // Read the old way (its tax rows the same either way: a discount after tax
  // on untaxed lines, or posted before #122), postedBases are the lines'
  // full amounts. A line's share is then by its amount less its own
  // discount (verifier v23 S2-1), as getItemDiscountAmount takes it: an
  // amount per unit, or a percent of the amount (before tax) or of the
  // taxed total (after tax). The old way took no tax off, so a discount
  // after tax comes off the line whole.
  const bases =
    (await invoice.taxBaseWay()) === 'old'
      ? (invoice.items ?? []).map((item) => {
          const amount = item.amount ?? zero;
          if (!invoice.enableDiscounting) return amount;
          if (item.setItemDiscountAmount)
            return amount.sub(
              (item.itemDiscountAmount ?? zero).mul(item.quantity ?? 1)
            );
          const of = invoice.discountAfterTax
            ? item.itemTaxedTotal ?? amount
            : amount;
          return amount.sub(
            of.mul(Math.abs(item.itemDiscountPercent ?? 0) / 100)
          );
        })
      : await invoice.postedBases();
  const of = bases.reduce((a, b) => a.add(b), zero);
  // From the stored total in the company's currency, as it posted.
  const rate = invoice.exchangeRate || 1;
  const charged = (invoice.taxes ?? []).reduce(
    (a, t) => a.sub(inBooks(t.amount ?? zero, rate)),
    invoice.baseGrandTotal ?? zero
  );
  const out = new Map<string, bigint>();
  let running = zero;
  let given = 0n;
  (invoice.items ?? []).forEach((item, i) => {
    running = running.add(bases[i]);
    const share = of.isZero() ? zero : charged.mul(running).div(of);
    const upTo = toCents(share.store);
    out.set(item.name!, upTo - given);
    given = upTo;
  });
  return out;
}

/**
 * A document's lines on contribution accounts of `kind` for `party`: an
 * invoice's item rows (the invoice's party), a journal entry's rows naming
 * the party. Amounts in company currency, a discounted invoice's after its
 * discounts (issue 219); values from ContributionBenefit.
 */
export async function contributionLines(
  fyo: Fyo,
  schemaName: string,
  name: string,
  party: string,
  accounts?: Awaited<ReturnType<typeof contributionAccounts>>,
  kind?: ContributionKind | null
): Promise<ContributionLine[]> {
  accounts ??= await contributionAccounts(fyo);
  const lines: ContributionLine[] = [];
  const fits = (account: string) => {
    const k = accounts!.get(account)?.kind ?? null;
    return k !== null && (kind === undefined || kind === null || k === kind);
  };
  if (schemaName === ModelNameEnum.SalesInvoice) {
    const head = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
      fields: ['party', 'exchangeRate'],
      filters: { name },
    })) as Record<string, unknown>[];
    if (!head.length || String(head[0].party) !== party) return [];
    const rate = Number(head[0].exchangeRate ?? 1) || 1;
    const rows = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoiceItem, {
      fields: ['name', 'account', 'amount', 'idx'],
      filters: { parent: name },
      orderBy: 'idx',
      order: 'asc',
    })) as Record<string, unknown>[];
    const nets = (await discountedInvoices(fyo, [name])).has(name)
      ? await discountedNets(fyo, name)
      : null;
    for (const r of rows) {
      if (!fits(String(r.account))) continue;
      const net = nets?.get(String(r.name));
      const amount = toCents(r.amount);
      lines.push({
        row: String(r.name),
        account: String(r.account),
        amount:
          net !== undefined
            ? net
            : rate === 1
            ? amount
            : toCents((Number(r.amount) * rate).toFixed(4)),
        value: 0n,
        description: null,
      });
    }
  } else if (schemaName === ModelNameEnum.JournalEntry) {
    const rows = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
      fields: ['name', 'account', 'party', 'debit', 'credit', 'idx'],
      filters: { parent: name },
      orderBy: 'idx',
      order: 'asc',
    })) as Record<string, unknown>[];
    for (const r of rows) {
      if (String(r.party ?? '') !== party || !fits(String(r.account))) continue;
      lines.push({
        row: String(r.name),
        account: String(r.account),
        amount: toCents(r.credit) - toCents(r.debit),
        value: 0n,
        description: null,
      });
    }
  }
  if (lines.length) {
    const benefits = (await fyo.db.getAllRaw(
      ModelNameEnum.ContributionBenefit,
      {
        fields: ['rowName', 'value', 'description'],
        filters: { referenceType: schemaName, referenceName: name },
      }
    )) as Record<string, unknown>[];
    for (const b of benefits) {
      const l = lines.find((x) => x.row === b.rowName);
      if (!l) continue;
      l.value = toCents(b.value);
      l.description = (b.description as string) || null;
    }
  }
  return lines;
}

export const benefitName = (schemaName: string, name: string, row: string) =>
  `${schemaName}:${name}:${row}`;

/** The donor's acknowledgments of `year`, oldest first. */
export async function acknowledgmentsOf(
  fyo: Fyo,
  year: number,
  party?: string
): Promise<AcknowledgmentRow[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.DonorAcknowledgment, {
    fields: ['name', 'party', 'year', 'date', 'covered', 'created'],
    filters: party ? { year: String(year), party } : { year: String(year) },
    orderBy: 'created',
    order: 'asc',
  })) as Record<string, unknown>[];
  return rows.map((r) => ({
    name: String(r.name),
    party: String(r.party),
    year: Number(r.year),
    date: isoDay(r.date),
    covered: JSON.parse(String(r.covered || '[]')) as CoveredItem[],
  }));
}

/** The latest acknowledgment covering `c` as it is now (same amount; and value when `withValue`). */
export function coveringAcknowledgment(
  c: Contribution,
  acks: AcknowledgmentRow[],
  withValue: boolean
): AcknowledgmentRow | null {
  for (let i = acks.length - 1; i >= 0; i--) {
    const a = acks[i];
    if (a.party !== c.party) continue;
    const hit = a.covered.find(
      (x) =>
        x.schemaName === c.schemaName &&
        x.name === c.name &&
        toCents(x.amount) === c.amount &&
        (!withValue || toCents(x.valueInReturn) === c.valueInReturn)
    );
    if (hit) return a;
  }
  return null;
}
