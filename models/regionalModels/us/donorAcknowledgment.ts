/**
 * Pacioli (#91, preview): donor contributions, values in return and
 * acknowledgments (IRS Publication 1771, rev. 3-2016). Read-only here.
 *
 * - **Contribution accounts:** an Income account whose own `contribution`
 *   is Cash or In-kind, or empty and its nearest ancestor with a value says
 *   so. `None` on a child wins over its group's flag.
 * - **A contribution:** one posted document's net credit to contribution
 *   accounts of one kind, for one party, read from the live ledger rows
 *   (`reverted = 0`), dated by the document's ledger date, in company
 *   currency. A document netting to 0 or less (a credit note, a refund) is
 *   an adjustment: in the donor's totals, in no letter and no check.
 * - **Value in return:** `ContributionBenefit` records keyed by the
 *   document line. Never posted: revenue keeps the full amount.
 * - **Acknowledged:** a `DonorAcknowledgment` of the donor and year lists
 *   the document with the same amount; disclosed: with the same value too.
 *
 * Nothing here posts or changes a document.
 */
import type { Fyo } from 'fyo';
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
}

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
  unattributed: { count: number; total: bigint };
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
    unattributed: { count: 0, total: 0n },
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
  const anon = new Map<string, bigint>();
  for (const r of raw) {
    const date = isoDay(r.date);
    if (date < from || date > to) continue;
    const net = toCents(r.credit) - toCents(r.debit);
    const p = String(r.party ?? '');
    const docKey = `${String(r.referenceType)}\u0000${String(r.referenceName)}`;
    if (!p) {
      anon.set(docKey, (anon.get(docKey) ?? 0n) + net);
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
  for (const c of docs.values()) {
    c.lines = await contributionLines(
      fyo,
      c.schemaName,
      c.name,
      c.party,
      accounts,
      c.kind
    );
    c.valueInReturn = c.lines.reduce((s, l) => s + l.value, 0n);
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
  for (const v of anon.values()) anonTotal += v;
  return {
    contributions: all.filter((c) => c.amount > 0n),
    adjustments: all.filter((c) => c.amount <= 0n),
    unattributed: { count: anon.size, total: anonTotal },
  };
}

/**
 * A document's lines on contribution accounts of `kind` for `party`: an
 * invoice's item rows (the invoice's party), a journal entry's rows naming
 * the party. Amounts in company currency; values from ContributionBenefit.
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
    for (const r of rows) {
      if (!fits(String(r.account))) continue;
      const amount = toCents(r.amount);
      lines.push({
        row: String(r.name),
        account: String(r.account),
        amount:
          rate === 1 ? amount : toCents((Number(r.amount) * rate).toFixed(4)),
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
