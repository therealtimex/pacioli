/**
 * Pacioli (#102 Form 1120 and #101 Form 1120-S; core2 r138, plan
 * team/core-dev-2/plan-102-form1120.md §7, agreed with tools-dev in
 * team/tools-dev/reply-102-split.md): the pieces both corporate returns
 * read the books with.
 *
 * - A, `placeAccount`: an account's meaning key, from the company's setting
 *   on it or the nearest group above it (the form's own field), else its
 *   default (regional/forms/usCorpLines.ts); undefined: unmapped, listed,
 *   never guessed. Each form numbers the keys.
 * - B, `scheduleLBalances`: every balance-sheet account's balance at the
 *   start and the end of a span, by Schedule L key; income and expense
 *   balances not yet closed are retained earnings.
 * - C, `equityMovements`: the rows on given equity accounts in a span, each
 *   with its party, its source and what was given for it (the other side
 *   of the same entry): cash, property, stock or other.
 */
import type { Fyo } from 'fyo';
import { closingEntryNamesForStatements } from 'models/statements/closingEntries';
import { ModelNameEnum } from 'models/types';
import {
  bookStartOpeningRowsOn,
  openingEntriesOf,
} from 'reports/statements/ledger';
import {
  CorpKey,
  defaultCorpKey,
  defaultLKey,
  LKey,
  PlacedBy,
} from 'regional/forms/usCorpLines';
import { fromCents, toCents } from 'regional/forms/us990';
import { getTrialBalance } from '../tools/trialBalance';

export interface CorpChartRow {
  name: string;
  accountNumber: string | null;
  rootType: string;
  accountType: string | null;
  isGroup: boolean;
  parentAccount: string | null;
  /** The company's own settings, by field name ('' when unset). */
  own: Record<string, string>;
}

export type CorpChart = Map<string, CorpChartRow>;

/** The chart with the given setting fields of every account. */
export async function corpChart(
  fyo: Fyo,
  fields: readonly string[]
): Promise<CorpChart> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: [
      'name',
      'accountNumber',
      'rootType',
      'accountType',
      'isGroup',
      'parentAccount',
      ...fields,
    ],
  })) as Record<string, unknown>[];
  return new Map(
    rows.map((r) => [
      String(r.name),
      {
        name: String(r.name),
        accountNumber: String(r.accountNumber ?? '').trim() || null,
        rootType: String(r.rootType ?? ''),
        accountType: (r.accountType as string) || null,
        isGroup: Boolean(r.isGroup),
        parentAccount: (r.parentAccount as string) || null,
        own: Object.fromEntries(fields.map((f) => [f, String(r[f] ?? '')])),
      },
    ])
  );
}

/** The groups above an account, nearest first. */
export function parentsOf(chart: CorpChart, name: string): string[] {
  const out: string[] = [];
  let at = chart.get(name)?.parentAccount;
  for (let depth = 0; at && depth < 50; depth++) {
    out.push(at);
    at = chart.get(at)?.parentAccount;
  }
  return out;
}

export interface Placement<K extends string> {
  key: K;
  by: PlacedBy;
  /** The company's own value, when by 'company'. */
  value?: string;
  /** The group whose setting it is, when not the account's own. */
  from?: string;
}

/**
 * The company's setting on the account or the nearest group above it,
 * read through the form's `keyOf` (undefined: a value the form doesn't
 * know, skipped); else `fallback`'s default.
 */
function placeBy<K extends string>(
  chart: CorpChart,
  name: string,
  field: string,
  keyOf: (value: string) => K | undefined,
  fallback: () => { key: K; by: Exclude<PlacedBy, 'company'> } | undefined
): Placement<K> | undefined {
  const a = chart.get(name);
  if (!a) return undefined;
  for (const at of [name, ...parentsOf(chart, name)]) {
    const value = chart.get(at)?.own[field];
    if (!value) continue;
    const key = keyOf(value);
    if (key === undefined) continue;
    return {
      key,
      by: 'company',
      value,
      ...(at !== name ? { from: at } : {}),
    };
  }
  return fallback();
}

/** A: an income or expense account's key on a corporate return. */
export function placeAccount<K extends string = CorpKey | 'outside'>(
  chart: CorpChart,
  name: string,
  field: string,
  keyOf: (value: string) => K | undefined
): Placement<K | CorpKey> | undefined {
  const a = chart.get(name);
  if (!a) return undefined;
  return placeBy<K | CorpKey>(chart, name, field, keyOf, () =>
    defaultCorpKey({
      name: a.name,
      rootType: a.rootType,
      accountType: a.accountType,
    })
  );
}

/** B's placement: a balance-sheet account's Schedule L key. */
export function placeLAccount(
  chart: CorpChart,
  name: string,
  field: string,
  keyOf: (value: string) => LKey | undefined
): Placement<LKey> | undefined {
  const a = chart.get(name);
  if (!a) return undefined;
  return placeBy<LKey>(chart, name, field, keyOf, () =>
    defaultLKey({
      name: a.name,
      rootType: a.rootType,
      accountType: a.accountType,
      parents: parentsOf(chart, name),
    })
  );
}

export interface TrialRow {
  account: string;
  accountNumber: string | null;
  rootType: string;
  debit: string;
  credit: string;
  openingDebit: string;
  openingCredit: string;
  closingDebit: string;
  closingCredit: string;
}

/** The trial balance's rows for a span (the forms' reading of it). */
export async function trialRows(
  fyo: Fyo,
  args: {
    fromDate: string;
    toDate: string;
    bookStartOpening: boolean;
    excludeClosingEntries: boolean;
  }
): Promise<TrialRow[]> {
  const tb = (await getTrialBalance.run({ fyo } as never, args)) as {
    accounts: TrialRow[];
  };
  return tb.accounts;
}

export interface LBalance {
  account: string;
  accountNumber: string | null;
  rootType: string;
  /** null: unmapped (it sits on the side's L_UNPLACED key, listed). */
  placement: Placement<LKey> | null;
  /** Debit less credit, in cents, at the start (the day before fromDate) and at toDate. */
  beginning: bigint;
  end: bigint;
}

export interface LBalances {
  accounts: LBalance[];
  /**
   * Income and expense balances at each end not yet closed to retained
   * earnings (debit less credit): retained earnings per books.
   */
  profitNotClosed: { beginning: bigint; end: bigint };
}

/**
 * B: each balance-sheet account's balance at the span's start and end. An
 * Opening Entry that starts the books on fromDate counts at the start, as
 * the statutory forms read it (core2 r124/r136).
 */
export async function scheduleLBalances(
  fyo: Fyo,
  chart: CorpChart,
  span: { fromDate: string; toDate: string },
  field: string,
  keyOf: (value: string) => LKey | undefined
): Promise<LBalances> {
  const rows = await trialRows(fyo, {
    ...span,
    bookStartOpening: true,
    excludeClosingEntries: false,
  });
  const accounts: LBalance[] = [];
  const profitNotClosed = { beginning: 0n, end: 0n };
  for (const r of rows) {
    const beginning = toCents(r.openingDebit) - toCents(r.openingCredit);
    const end = toCents(r.closingDebit) - toCents(r.closingCredit);
    if (beginning === 0n && end === 0n) continue;
    if (r.rootType === 'Income' || r.rootType === 'Expense') {
      profitNotClosed.beginning += beginning;
      profitNotClosed.end += end;
      continue;
    }
    accounts.push({
      account: r.account,
      accountNumber: r.accountNumber,
      rootType: r.rootType,
      placement: placeLAccount(chart, r.account, field, keyOf) ?? null,
      beginning,
      end,
    });
  }
  return { accounts, profitNotClosed };
}

export interface EquityMovement {
  date: string;
  account: string;
  /** Always positive, in dollars; `side` says which. */
  amount: string;
  side: 'debit' | 'credit';
  /**
   * What the other side of the entry is: cash (cash, bank, or a liability
   * such as dividends payable: declared), property (other assets), stock
   * (capital stock or paid-in capital: a stock dividend), other (other
   * equity such as appropriated retained earnings, income or expense),
   * internal (only the given accounts: a transfer among them, such as
   * Dividends Paid closed to Retained Earnings). An entry whose other side
   * is of several kinds gives one movement per kind, split by what each
   * gave (r138c). A debit through a liability (a dividend declared to
   * Dividends Payable) is the kind of what settled the liability in the
   * span: cash or property; what is still open at the span's end stays
   * cash (r139). earlier (core2 r153, Product/UX's answer (A)): the part
   * of a declaration settled by what was paid the party beyond what was
   * declared in an earlier span and counted then (\`countedEarlier\`): not
   * counted again.
   */
  kind: 'cash' | 'property' | 'stock' | 'other' | 'internal' | 'earlier';
  party: string | null;
  referenceType: string;
  referenceName: string;
  /**
   * core2 r139 (shared with Form 1120-S, tools-dev's 16d): on every
   * movement that went through a liability, how much of it the span
   * settled in cash (cash, bank, a receivable) or property (other
   * assets), and how much is still open at the span's end (in a cash
   * movement; 0 when settled). Dollars. core2 r141: what the entry gave
   * itself counts in cash or property, so the three add up to `amount`.
   */
  settledBy?: { cash: string; property: string; open: string };
  /**
   * core2 r139b (Product/UX r138c S4): the accounts on the entry's other
   * side (outside the given accounts), by name; [] for an internal move.
   */
  against: string[];
  /**
   * core2 r146c (for tools r161b; Product/UX's r161 S2-1): this movement is
   * a payment naming the party beyond what was declared to them, not a
   * declaration; `referenceName` and `date` are that payment's.
   */
  paidBeyond?: true;
  /**
   * core2 r153: on an \`earlier\` movement, the earlier payments that
   * settled it, newest first: each payment's day, entry, amount taken and
   * how it was paid (cash: line 5a; property: 5c).
   */
  countedEarlier?: {
    date: string;
    referenceName: string;
    amount: string;
    kind: 'cash' | 'property';
  }[];
}

type Settle = 'lcash' | 'lproperty' | 'open' | 'learlier';
type Weighed = Exclude<Kind, 'internal'> | Settle;
/** core2 r145: the group of what a movement's entry gave itself. */
const OWN_ROWS = '\u0001own';
interface Chunk {
  date: string;
  party: string;
  kind: 'lcash' | 'lproperty' | 'learlier';
  /** core2 r153: an earlier span's payment beyond: how it was paid. */
  was?: 'lcash' | 'lproperty';
  left: bigint;
  referenceType: string;
  referenceName: string;
}
/**
 * A declaration on a liability: an entry's credits to it for one party
 * (an entry that also debits a movement account), or what it owed a party
 * at the span's start (`opening`).
 */
interface Declaration {
  account: string;
  party: string;
  date: string;
  opening: boolean;
  amount: bigint;
  got: Map<Settle, bigint>;
  paid: { chunk: Chunk; amount: bigint }[];
}
const declKey = (ref: string, account: string, party: string) =>
  `${ref}|${account}|${party}`;

const CARRIED_FIELDS = [
  'account',
  'date',
  'debit',
  'credit',
  'party',
  'referenceType',
  'referenceName',
];

/**
 * core2 r157, shared in r161: money a party paid back in the span on a
 * payable named for distributions: per entry, its net credit naming them,
 * when the entry debits cash, a bank or a receivable and touches no
 * equity account. In date order.
 */
async function returnsOn(
  fyo: Fyo,
  chart: CorpChart,
  account: string,
  party: string,
  span: { fromDate: string; toDate: string }
): Promise<{ date: string; referenceName: string; amount: bigint }[]> {
  const LEDGER = ModelNameEnum.AccountingLedgerEntry;
  const centsOf = (v: unknown) => toCents(fyo.pesa(String(v ?? 0)).round(2));
  const net = new Map<string, { date: string; amount: bigint }>();
  for (const r of (await fyo.db.getAllRaw(LEDGER, {
    fields: ['date', 'debit', 'credit', 'referenceName'],
    filters: { reverted: false, account, party, date: ['>=', span.fromDate] },
    orderBy: ['date', 'created'],
    order: 'asc',
  })) as Record<string, unknown>[]) {
    const d = day(r.date);
    if (d > span.toDate) continue;
    const ref = String(r.referenceName);
    const had = net.get(ref) ?? { date: d, amount: 0n };
    had.amount += centsOf(r.credit) - centsOf(r.debit);
    net.set(ref, had);
  }
  const found: { date: string; referenceName: string; amount: bigint }[] = [];
  for (const [ref, { date, amount }] of net) {
    if (amount <= 0n) continue;
    const rows = (await fyo.db.getAllRaw(LEDGER, {
      fields: ['account', 'debit', 'credit'],
      filters: { reverted: false, referenceName: ref },
    })) as Record<string, unknown>[];
    const equity = rows.some(
      (o) => chart.get(String(o.account))?.rootType === 'Equity'
    );
    const cashIn = rows.some(
      (o) =>
        centsOf(o.debit) > centsOf(o.credit) &&
        ['Cash', 'Bank', 'Receivable'].includes(
          chart.get(String(o.account))?.accountType ?? ''
        )
    );
    if (!equity && cashIn) found.push({ date, referenceName: ref, amount });
  }
  return found;
}

/**
 * core2 r153: per payable named for distributions, each party's debit on
 * it before `before` (from `owed`: credit minus debit by account|party),
 * as the payments that made it, newest first: paid beyond what was
 * declared and counted in their own year (r150).
 */
async function carriedFrom(
  fyo: Fyo,
  chart: CorpChart,
  owed: ReadonlyMap<string, bigint>,
  before: string,
  cents: (v: unknown) => bigint
): Promise<Map<string, Chunk[]>> {
  const LEDGER = ModelNameEnum.AccountingLedgerEntry;
  const carried = new Map<string, Chunk[]>();
  for (const [k, amount] of owed) {
    if (amount >= 0n) continue;
    const [account, party] = k.split('|');
    if (!party || !DISTRIBUTIONS_PAYABLE_WORDS.test(account)) continue;
    const rows = (await fyo.db.getAllRaw(LEDGER, {
      fields: CARRIED_FIELDS,
      filters: {
        reverted: false,
        account,
        party,
        date: ['<', before],
      },
      orderBy: ['date', 'created'],
      order: 'desc',
    })) as Record<string, unknown>[];
    let need = -amount;
    const cs: Chunk[] = [];
    for (const r of rows) {
      if (need <= 0n) break;
      const x = cents(r.debit) - cents(r.credit);
      if (x <= 0n) continue;
      const other = (await fyo.db.getAllRaw(LEDGER, {
        fields: ['account', 'debit', 'credit', 'referenceType'],
        filters: { reverted: false, referenceName: String(r.referenceName) },
      })) as Record<string, unknown>[];
      const cashy = other.some(
        (o) =>
          String(o.referenceType) === String(r.referenceType) &&
          cents(o.credit) > cents(o.debit) &&
          ['Cash', 'Bank', 'Receivable'].includes(
            chart.get(String(o.account))?.accountType ?? ''
          )
      );
      const part = x < need ? x : need;
      need -= part;
      cs.push({
        date: day(r.date),
        party,
        kind: 'learlier',
        was: cashy ? 'lcash' : 'lproperty',
        left: part,
        referenceType: String(r.referenceType),
        referenceName: String(r.referenceName),
      });
    }
    carried.set(account, [...(carried.get(account) ?? []), ...cs]);
  }
  return carried;
}

/**
 * core2 r155 (Product/UX's (a) on verifier-2's r153 S4): what was paid
 * parties beyond what was declared before `before` and is still a debit
 * on a payable named for distributions then: counted in its own year's
 * Schedule M-2 (r150), not yet in the books' retained earnings. Newest
 * payment first; amounts in cents.
 */
export async function carriedBeyond(
  fyo: Fyo,
  chart: CorpChart,
  before: string
): Promise<
  {
    account: string;
    party: string;
    date: string;
    referenceName: string;
    amount: bigint;
    kind: 'cash' | 'property';
  }[]
> {
  const payables = [...chart.values()]
    .filter(
      (a) =>
        a.rootType === 'Liability' && DISTRIBUTIONS_PAYABLE_WORDS.test(a.name)
    )
    .map((a) => a.name);
  if (!payables.length) return [];
  const cents = (v: unknown) =>
    toCents(
      fyo
        .pesa(String(v ?? 0))
        .abs()
        .round(2)
    );
  const owed = new Map<string, bigint>();
  for (const r of (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'party', 'debit', 'credit'],
    filters: {
      reverted: false,
      account: ['in', payables],
      date: ['<', before],
    },
  })) as Record<string, unknown>[]) {
    const k = `${String(r.account)}|${(r.party as string) || ''}`;
    owed.set(k, (owed.get(k) ?? 0n) + cents(r.credit) - cents(r.debit));
  }
  const out = [];
  for (const [account, cs] of await carriedFrom(
    fyo,
    chart,
    owed,
    before,
    cents
  ))
    for (const c of cs)
      out.push({
        account,
        party: c.party,
        date: c.date,
        referenceName: c.referenceName,
        amount: c.left,
        kind: c.was === 'lproperty' ? ('property' as const) : ('cash' as const),
      });
  return out;
}

/**
 * core2 r139, r139d (tools-dev's proposal on Product/UX r154): the span's
 * settlements of each liability (single-kind chunks: cash for cash, bank,
 * a receivable; property for other assets; one settled by anything else
 * is no chunk, so it stays open; r141: a net debit in an entry touching
 * `movementAccounts` pays too, and what it took from the entry's other
 * rows is in `used`), allocated once, up front,
 * to its declarations: what was owed at the span's start (before it, or on
 * an Opening Entry starting the books on its first day; per party) is the
 * oldest. First each chunk naming a party goes to that party's open
 * declarations, oldest first; then each declaration, oldest first, takes
 * what's left in date order, a declaration with a party only chunks with
 * none or its own. A payment made before the declaration counts.
 *
 * core2 r140 (Product/UX r139d S4 2): an Opening Entry dated the span's
 * first day is owed at the start wherever the books begin, unless it also
 * touches a movement account: then it is that day's declaration (on M-2,
 * as Schedule L reads it).
 */
async function settlementPlan(
  fyo: Fyo,
  chart: CorpChart,
  liabilities: readonly string[],
  span: { fromDate: string; toDate: string },
  movementAccounts: ReadonlySet<string>,
  cents: (v: unknown) => bigint,
  /** The Opening Entry starting the books on the span's first day. */
  openingRefs: ReadonlySet<string>
): Promise<Settlements> {
  const plan = new Map<string, Declaration>();
  const used = new Map<string, bigint>();
  const leftover: Settlements['leftover'] = [];
  const left: { account: string; chunk: Chunk }[] = [];
  if (!liabilities.length) return { plan, used, leftover };
  const LEDGER = ModelNameEnum.AccountingLedgerEntry;
  const fields = [
    'account',
    'date',
    'debit',
    'credit',
    'party',
    'referenceType',
    'referenceName',
  ];
  const owed = new Map<string, bigint>();
  const owe = (r: Record<string, unknown>) => {
    const k = `${String(r.account)}|${(r.party as string) || ''}`;
    owed.set(k, (owed.get(k) ?? 0n) + cents(r.credit) - cents(r.debit));
  };
  for (const r of (await fyo.db.getAllRaw(LEDGER, {
    fields: ['account', 'party', 'debit', 'credit'],
    filters: {
      reverted: false,
      account: ['in', [...liabilities]],
      date: ['<', span.fromDate],
    },
  })) as Record<string, unknown>[])
    owe(r);
  const rows = (await fyo.db.getAllRaw(LEDGER, {
    fields,
    filters: {
      reverted: false,
      account: ['in', [...liabilities]],
      date: ['>=', span.fromDate, '<', nextDay(span.toDate)],
    },
    orderBy: ['date', 'created'],
    order: 'asc',
  })) as Record<string, unknown>[];
  const refs = [...new Set(rows.map((r) => String(r.referenceName)))];
  const sides = refs.length
    ? ((await fyo.db.getAllRaw(LEDGER, {
        fields: [
          'account',
          'debit',
          'credit',
          'referenceType',
          'referenceName',
        ],
        filters: { reverted: false, referenceName: ['in', refs] },
      })) as Record<string, unknown>[])
    : [];
  const entryOf = (r: Record<string, unknown>) =>
    sides.filter(
      (o) =>
        String(o.referenceType) === String(r.referenceType) &&
        String(o.referenceName) === String(r.referenceName)
    );
  const startEntries = new Set(
    (await openingEntryRowsOn(fyo, span.fromDate)).map((r) => r.referenceName)
  );
  const atStart = (r: Record<string, unknown>) =>
    openingRefs.has(String(r.referenceName)) ||
    (String(r.referenceType) === 'JournalEntry' &&
      startEntries.has(String(r.referenceName)) &&
      !entryOf(r).some((o) => movementAccounts.has(String(o.account))));
  for (const r of rows) if (atStart(r)) owe(r);
  // core2 r140 (agent-dev r206, tools-dev's report): an entry's rows on one
  // liability for one party net first: credited and debited in the same
  // entry, it was declared and paid at once (nothing through it).
  const netted = new Map<string, Record<string, unknown>>();
  for (const r of rows) {
    if (atStart(r)) continue;
    const k = `${String(r.referenceType)}|${String(r.referenceName)}|${String(
      r.account
    )}|${(r.party as string) || ''}`;
    const had = netted.get(k);
    const net = cents(r.credit) - cents(r.debit);
    if (!had) netted.set(k, { ...r, net });
    else had.net = (had.net as bigint) + net;
  }
  const live = [...netted.values()];
  const chunks = new Map<string, Chunk[]>();
  const decls = new Map<string, Declaration[]>();
  // What was owed at the start: the oldest declarations.
  for (const [k, amount] of owed) {
    if (amount <= 0n) continue;
    const [account, party] = k.split('|');
    const d: Declaration = {
      account,
      party,
      date: '',
      opening: true,
      amount,
      got: new Map(),
      paid: [],
    };
    plan.set(declKey('opening', account, party), d);
    decls.set(account, [...(decls.get(account) ?? []), d]);
  }
  // core2 r153 (verifier-2's r150 S3-1, Product/UX's answer (A)): a
  // party's debit on a payable named for distributions at the span's
  // start was paid them beyond what was declared, and counted then (r150).
  // Its payments, newest first, settle the span's declarations to that
  // party first, and are never counted again.
  const carried = await carriedFrom(fyo, chart, owed, span.fromDate, cents);
  for (const r of live) {
    const account = String(r.account);
    const net = r.net as bigint;
    const entry = entryOf(r);
    const declares = entry.some((o) => movementAccounts.has(String(o.account)));
    if (net > 0n) {
      if (!declares) continue;
      const party = (r.party as string) || '';
      const key = declKey(
        `${String(r.referenceType)}|${String(r.referenceName)}`,
        account,
        party
      );
      const had = plan.get(key);
      if (had) {
        had.amount += net;
        continue;
      }
      const d: Declaration = {
        account,
        party,
        date: day(r.date),
        opening: false,
        amount: net,
        got: new Map(),
        paid: [],
      };
      plan.set(key, d);
      decls.set(account, [...(decls.get(account) ?? []), d]);
      continue;
    }
    // core2 r141 (verifier-2 r140 S3-1/S3-2): a net debit in an entry
    // that also declares pays too (declare Q2 and pay Q1 + Q2 at once;
    // another party's payment there); only a liability debited against
    // equity (a declaration taken back) is no chunk, by its kind.
    if (net >= 0n) continue;
    const by = new Map<'lcash' | 'lproperty' | 'other', bigint>();
    const rowsBy = new Map<
      'lcash' | 'lproperty' | 'other',
      { account: string; w: bigint }[]
    >();
    for (const o of entry) {
      if (String(o.account) === account) continue;
      const w = cents(o.credit) - cents(o.debit);
      if (w <= 0n) continue;
      const a = chart.get(String(o.account));
      const k =
        a &&
        (a.accountType === 'Cash' ||
          a.accountType === 'Bank' ||
          a.accountType === 'Receivable')
          ? 'lcash'
          : a?.rootType === 'Asset'
          ? 'lproperty'
          : 'other';
      by.set(k, (by.get(k) ?? 0n) + w);
      rowsBy.set(k, [
        ...(rowsBy.get(k) ?? []),
        { account: String(o.account), w },
      ]);
    }
    if (!by.size) continue;
    const q = chunks.get(account) ?? [];
    for (const [kind, part] of splitByWeight(-net, by, [
      'lcash',
      'lproperty',
      'other',
    ])) {
      const rs = rowsBy.get(kind) ?? [];
      if (declares)
        for (const [i, x] of splitByWeight(
          part,
          new Map(rs.map((x, i) => [String(i), x.w])),
          rs.map((_, i) => String(i))
        )) {
          const k = usedKey(
            String(r.referenceType),
            String(r.referenceName),
            rs[Number(i)].account
          );
          used.set(k, (used.get(k) ?? 0n) + x);
        }
      if (kind !== 'other')
        q.push({
          date: day(r.date),
          party: (r.party as string) || '',
          kind,
          left: part,
          referenceType: String(r.referenceType),
          referenceName: String(r.referenceName),
        });
    }
    chunks.set(account, q);
  }
  const take = (d: Declaration, c: Chunk) => {
    const open = d.amount - [...d.got.values()].reduce((t, x) => t + x, 0n);
    const x = c.left < open ? c.left : open;
    if (x <= 0n) return;
    c.left -= x;
    d.got.set(c.kind, (d.got.get(c.kind) ?? 0n) + x);
    d.paid.push({ chunk: c, amount: x });
  };
  // core2 r150: a liability with payments and no declaration too.
  for (const account of new Set([...decls.keys(), ...chunks.keys()])) {
    const ds = decls.get(account) ?? [];
    const q = chunks.get(account) ?? [];
    // core2 r161 (verifier-2's r160 S3-1, Product/UX's answer-r161): by
    // date. Money a party paid back before a declaration's day (same day:
    // the declaration first) has already returned the carried payments,
    // oldest first, so the declaration takes only what's still carried.
    const cs = carried.get(account) ?? [];
    for (const party of new Set(cs.map((c) => c.party))) {
      const mine = cs.filter((c) => c.party === party); // newest first
      const back = await returnsOn(fyo, chart, account, party, span);
      let b = 0;
      const own = ds
        .filter((d) => !d.opening && d.party === party)
        .sort((x, y) => x.date.localeCompare(y.date));
      for (const d of own) {
        for (; b < back.length && back[b].date < d.date; b++) {
          let want = back[b].amount;
          for (let i = mine.length - 1; i >= 0 && want > 0n; i--) {
            const x = mine[i].left < want ? mine[i].left : want;
            mine[i].left -= x;
            want -= x;
          }
        }
        for (const c of mine) {
          if (c.left <= 0n) continue;
          take(d, c);
        }
      }
    }
    // Named settlements to their own party's declarations first: those
    // declared by the payment's day, then (paid ahead) later ones. core2
    // r146c (Product/UX's r161 S2-1): so what a payment paid beyond what
    // was declared to them by its day is that payment's, oldest first.
    for (const ahead of [false, true])
      for (const c of q)
        if (c.party)
          for (const d of ds) {
            if (c.left <= 0n) break;
            if (d.party === c.party && (ahead || d.date <= c.date)) take(d, c);
          }
    for (const d of ds)
      for (const c of q)
        if (c.left > 0n && (!d.party || !c.party || c.party === d.party))
          take(d, c);
    for (const d of ds) {
      const open = d.amount - [...d.got.values()].reduce((t, x) => t + x, 0n);
      if (open > 0n) d.got.set('open', open);
    }
    // core2 r146 (tools-dev on r160; Product/UX's S4-2 ruling): a payment
    // naming a shareholder, left after their own and the unnamed
    // declarations, went to them: their distribution, made when paid.
    for (const c of q)
      if (c.party && c.left > 0n) left.push({ account, chunk: c });
  }
  // core2 r146b (verifier-2 r146 S1-1), r147 (Product/UX's ruling on
  // verifier-2's r146b S3-1): only on a liability named for dividends or
  // distributions payable (on any other, a shared shareholder account, a
  // supplier's or a tax payable, a debit left is a loan or an advance:
  // listed, never counted), and only as far as that party's side of it is
  // still in debit at the span's end (an overpayment returned counts for
  // no one). core2 r149 (Product/UX's r161b-pair S3-1, ruling (B)): that
  // debit goes to the newest payments first, so a return cancels the
  // earliest payment beyond and the one cited is the one still out.
  const emitted = new Map<string, bigint>();
  for (const { account, chunk: c } of [...left].reverse()) {
    if (!DISTRIBUTIONS_PAYABLE_WORDS.test(account)) continue;
    const side = (await fyo.db.getAllRaw(LEDGER, {
      fields: ['debit', 'credit'],
      filters: {
        reverted: false,
        account,
        party: c.party,
        date: ['<', nextDay(span.toDate)],
      },
    })) as Record<string, unknown>[];
    const debitSide = side.reduce(
      (t, r) => t + cents(r.debit) - cents(r.credit),
      0n
    );
    const k = `${account}|${c.party}`;
    const room = debitSide - (emitted.get(k) ?? 0n);
    const amount = c.left < room ? c.left : room;
    if (amount <= 0n) continue;
    emitted.set(k, (emitted.get(k) ?? 0n) + amount);
    leftover.push({ account, chunk: c, amount });
  }
  leftover.reverse();
  return { plan, used, leftover };
}

/**
 * The plan, and (core2 r141) what each entry's settlements took from its
 * other rows, by `${referenceType}|${referenceName}|${account}`: in an
 * entry that also declares, that part didn't pay the declaration.
 */
interface Settlements {
  plan: Map<string, Declaration>;
  used: Map<string, bigint>;
  /**
   * core2 r146: what a named payment paid beyond its party's own and the
   * unnamed declarations, by liability: settles no one else's.
   */
  leftover: { account: string; chunk: Chunk; amount: bigint }[];
}
const usedKey = (type: string, name: string, account: string) =>
  `${type}|${name}|${account}`;

const day = (v: unknown) => new Date(String(v)).toISOString().slice(0, 10);

/**
 * core2 r140 (Product/UX r139d S4 2): the rows of every Opening Entry dated
 * `on`, wherever the books begin (bookStartOpeningRowsOn: only the one
 * starting them). What a liability on it owes is owed at that day's start.
 */
export async function openingEntryRowsOn(
  fyo: Fyo,
  on: string
): Promise<
  {
    account: string;
    party: string | null;
    debit: unknown;
    credit: unknown;
    referenceName: string;
  }[]
> {
  const names = await openingEntriesOf(fyo);
  if (!names.size) return [];
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'party', 'debit', 'credit', 'referenceName'],
    filters: {
      reverted: false,
      referenceType: 'JournalEntry',
      referenceName: ['in', [...names]],
      date: ['>=', on, '<', nextDay(on)],
    },
  })) as Record<string, unknown>[];
  return rows.map((r) => ({
    account: String(r.account),
    party: (r.party as string) || null,
    debit: r.debit,
    credit: r.credit,
    referenceName: String(r.referenceName),
  }));
}
const nextDay = (d: string) => {
  const x = new Date(`${d}T00:00:00.000Z`);
  x.setUTCDate(x.getUTCDate() + 1);
  return x.toISOString().slice(0, 10);
};

/**
 * C: the rows on `accounts` dated fromDate..toDate (live rows), leaving
 * out closing entries and the Opening Entry that starts the books on
 * fromDate (both are the span's beginning or its close, not movements).
 */
export async function equityMovements(
  fyo: Fyo,
  chart: CorpChart,
  accounts: readonly string[],
  span: { fromDate: string; toDate: string },
  /**
   * An equity account's Schedule L key (the company's own line, else its
   * default): which other-side equity is capital stock. Without it, the
   * defaults.
   */
  lKeyOf?: (account: string) => LKey | undefined
): Promise<EquityMovement[]> {
  if (!accounts.length) return [];
  const LEDGER = ModelNameEnum.AccountingLedgerEntry;
  const fields = [
    'account',
    'date',
    'debit',
    'credit',
    'party',
    'referenceType',
    'referenceName',
  ];
  const rows = (await fyo.db.getAllRaw(LEDGER, {
    fields,
    filters: {
      reverted: false,
      account: ['in', [...accounts]],
      date: ['>=', span.fromDate, '<', nextDay(span.toDate)],
    },
    orderBy: ['date', 'created'],
    order: 'asc',
  })) as Record<string, unknown>[];
  // core2 r150: a payable named for distributions can carry a payment
  // beyond what was declared with no movement in the span.
  const namedPayables = [...chart.values()].filter(
    (a) =>
      a.rootType === 'Liability' && DISTRIBUTIONS_PAYABLE_WORDS.test(a.name)
  );
  if (!rows.length && !namedPayables.length) return [];
  const closing = await closingEntryNamesForStatements(fyo);
  const opening = new Set(
    (await bookStartOpeningRowsOn(fyo, span.fromDate)).map(
      (r) => r.referenceName
    )
  );
  const refs = [...new Set(rows.map((r) => String(r.referenceName)))];
  const others = refs.length
    ? ((await fyo.db.getAllRaw(LEDGER, {
        fields: [
          'account',
          'debit',
          'credit',
          'party',
          'referenceType',
          'referenceName',
        ],
        filters: { reverted: false, referenceName: ['in', refs] },
      })) as Record<string, unknown>[])
    : [];
  const set = new Set(accounts);
  const cents = (v: unknown) =>
    toCents(
      fyo
        .pesa(String(v ?? 0))
        .abs()
        .round(2)
    );
  const lKey =
    lKeyOf ??
    ((name: string) => {
      const a = chart.get(name);
      return a
        ? defaultLKey({
            name: a.name,
            rootType: a.rootType,
            accountType: a.accountType,
            parents: parentsOf(chart, name),
          })?.key
        : undefined;
    });
  /**
   * What an account on the other side is: cash (cash, bank, or a
   * liability: a dividend declared and payable), property (other assets),
   * stock (capital stock or paid-in capital: a stock dividend), other
   * (other equity such as appropriated retained earnings, or income and
   * expense). verifier-2 r138 S3-1: an appropriation is not a stock
   * distribution.
   */
  const kindOfAccount = (name: string): Exclude<Kind, 'internal'> => {
    const a = chart.get(name);
    if (!a) return 'other';
    if (
      a.accountType === 'Cash' ||
      a.accountType === 'Bank' ||
      a.rootType === 'Liability'
    )
      return 'cash';
    if (a.rootType === 'Asset') return 'property';
    if (a.rootType === 'Equity') {
      const k = lKey(name);
      return k && STOCK_KEYS.includes(k) ? 'stock' : 'other';
    }
    return 'other';
  };
  /**
   * verifier-2 r138 S3-2: a dividend paid partly in cash and partly in
   * property is split by its credits.
   */
  const isLiability = (name: string) =>
    chart.get(name)?.rootType === 'Liability';
  const { plan, used, leftover } = await settlementPlan(
    fyo,
    chart,
    [
      ...new Set([
        ...others
          .map((o) => String(o.account))
          .filter((a) => !set.has(a) && isLiability(a)),
        // core2 r150 (tools-dev's r162 find; Product/UX's r161b S4-1
        // ruling): a payable named for distributions counts its payments
        // beyond what was declared even when nothing was declared
        // through it.
        ...namedPayables.map((a) => a.name),
      ]),
    ],
    span,
    set,
    cents,
    opening
  );
  /** core2 r153: per entry and party, the earlier payments that settled it. */
  const earlierOf = new Map<
    string,
    NonNullable<EquityMovement['countedEarlier']>
  >();
  /**
   * The entry's other side, by kind, weighed by what it gave against a
   * movement on `side`. A declaration through a liability takes what
   * settled it (core2 r139). r139d (tools-dev, Product/UX r154 S2-1): a
   * movement naming a party takes only the entry's liability rows naming
   * that party; with none, the unnamed ones; with none either, all.
   */
  const weights = (
    type: string,
    name: string,
    side: 'debit' | 'credit',
    party: string,
    /** The movement's own amount, in cents. */
    amount: bigint
  ) => {
    const by = new Map<Exclude<Kind, 'internal'> | Settle, bigint>();
    // core2 r145 (Product/UX on tools r159, S2-1 rule 2): the same, by
    // whom each part went to: the settling payment's party, else the
    // declaration's (its payable line's; '' when it names none); OWN_ROWS
    // for what the entry gave itself.
    const groups = new Map<string, Map<Weighed, bigint>>();
    const put = (p: string, k: Weighed, x: bigint) => {
      by.set(k, (by.get(k) ?? 0n) + x);
      const g = groups.get(p) ?? new Map<Weighed, bigint>();
      g.set(k, (g.get(k) ?? 0n) + x);
      groups.set(p, g);
    };
    const entry = others.filter(
      (o) =>
        String(o.referenceType) === type &&
        String(o.referenceName) === name &&
        !set.has(String(o.account))
    );
    const raw = (o: Record<string, unknown>) =>
      side === 'debit'
        ? cents(o.credit) - cents(o.debit)
        : cents(o.debit) - cents(o.credit);
    // core2 r140 (agent-dev r206): a liability's rows for one party net
    // within the entry first (declared and paid at once: through nothing).
    const lnet = new Map<string, bigint>();
    const lkey = (o: Record<string, unknown>) =>
      `${String(o.account)}|${(o.party as string) || ''}`;
    for (const o of entry)
      if (isLiability(String(o.account)))
        lnet.set(lkey(o), (lnet.get(lkey(o)) ?? 0n) + raw(o));
    const firstOf = new Map<string, Record<string, unknown>>();
    const rowsOf = entry.filter((o) => {
      if (!isLiability(String(o.account))) return true;
      if (firstOf.has(lkey(o))) return false;
      firstOf.set(lkey(o), o);
      return true;
    });
    const gave = (o: Record<string, unknown>) =>
      isLiability(String(o.account)) ? lnet.get(lkey(o)) ?? 0n : raw(o);
    const declared = (o: Record<string, unknown>) =>
      side === 'debit' && isLiability(String(o.account)) && gave(o) > 0n;
    const liab = rowsOf.filter(declared);
    const partyOf = (o: Record<string, unknown>) => (o.party as string) || '';
    const named = party ? liab.filter((o) => partyOf(o) === party) : [];
    const unnamed = party ? liab.filter((o) => !partyOf(o)) : [];
    const chosen = named.length ? named : unnamed.length ? unnamed : liab;
    // core2 r145 (Product/UX on tools r159, S2-2): the payable lines are
    // taken as written when they add up to the movement: all of them, else
    // those on an account named for dividends or distributions payable,
    // else those not on a trade payable or a tax account. Then nothing
    // else in the entry pays it (a supplier's credit there is the
    // supplier's, not part of the distribution). Otherwise, as before:
    // apportioned with the entry's other rows.
    const total = (os: Record<string, unknown>[]) =>
      os.reduce((t, o) => t + gave(o), 0n);
    const exact = [
      chosen,
      chosen.filter((o) => DISTRIBUTIONS_PAYABLE_WORDS.test(String(o.account))),
      chosen.filter(
        (o) =>
          !['Payable', 'Tax'].includes(
            chart.get(String(o.account))?.accountType ?? ''
          )
      ),
    ].find((os) => os.length && side === 'debit' && total(os) === amount);
    const use = exact ?? chosen;
    const seen = new Set<string>();
    for (const o of use) {
      const account = String(o.account);
      const key = declKey(`${type}|${name}`, account, partyOf(o));
      if (seen.has(key)) continue;
      seen.add(key);
      const d = plan.get(key);
      if (!d) {
        put(partyOf(o), 'open', gave(o));
        continue;
      }
      for (const { chunk, amount: x } of d.paid) {
        put(chunk.party || d.party, chunk.kind, x);
        if (chunk.kind !== 'learlier') continue;
        const ek = `${type}|${name}|${chunk.party || d.party}`;
        const list = earlierOf.get(ek) ?? [];
        if (!list.some((e) => e.referenceName === chunk.referenceName))
          list.push({
            date: chunk.date,
            referenceName: chunk.referenceName,
            amount: fromCents(x),
            kind: chunk.was === 'lproperty' ? 'property' : 'cash',
          });
        earlierOf.set(ek, list);
      }
      const open = d.got.get('open') ?? 0n;
      if (open) put(d.party, 'open', open);
    }
    // core2 r141: what this entry's own settlements took from a row
    // didn't pay the movement.
    const took = new Map<string, bigint>();
    for (const o of exact ? [] : rowsOf) {
      if (declared(o)) continue;
      let w = gave(o);
      if (side === 'debit' && !isLiability(String(o.account))) {
        const k = usedKey(type, name, String(o.account));
        const left = (used.get(k) ?? 0n) - (took.get(k) ?? 0n);
        const x = left < 0n ? 0n : left < w ? left : w;
        if (x > 0n) took.set(k, (took.get(k) ?? 0n) + x);
        w -= x;
      }
      if (w <= 0n) continue;
      put(OWN_ROWS, kindOfAccount(String(o.account)), w);
    }
    return { any: entry.length > 0, by, groups };
  };
  const out: EquityMovement[] = [];
  /** One movement per kind of what `wb` weighs, splitting `amt`. */
  const emit = (
    wb: Map<Weighed, bigint>,
    amt: bigint,
    b: Omit<EquityMovement, 'amount' | 'kind' | 'settledBy'>
  ) => {
    const parts = new Map(splitByWeight(amt, wb, WEIGHT_ORDER));
    const through = ['lcash', 'lproperty', 'open'].some((k) =>
      wb.has(k as Settle)
    );
    const got = (k: Exclude<Kind, 'internal'> | Settle) => parts.get(k) ?? 0n;
    // core2 r153: settled by an earlier span's payment beyond: listed,
    // not counted again.
    const earlier = got('learlier');
    if (earlier !== 0n)
      out.push({
        ...b,
        amount: fromCents(earlier),
        kind: 'earlier',
        countedEarlier:
          earlierOf.get(
            `${b.referenceType}|${b.referenceName}|${b.party ?? ''}`
          ) ?? [],
      });
    for (const kind of KIND_ORDER) {
      const part =
        kind === 'cash'
          ? got('cash') + got('lcash') + got('open')
          : kind === 'property'
          ? got('property') + got('lproperty')
          : got(kind);
      if (part === 0n) continue;
      const via =
        kind === 'cash'
          ? got('lcash') + got('open')
          : kind === 'property'
          ? got('lproperty')
          : 0n;
      out.push({
        ...b,
        amount: fromCents(part),
        kind,
        ...(through && via !== 0n
          ? {
              // core2 r141 (verifier-2 r140 S3-2): what the entry gave
              // itself counts too, so cash + property + open = amount.
              settledBy: {
                cash: fromCents(
                  kind === 'cash' ? got('cash') + got('lcash') : 0n
                ),
                property: fromCents(
                  kind === 'property' ? got('property') + got('lproperty') : 0n
                ),
                open: fromCents(kind === 'cash' ? got('open') : 0n),
              },
            }
          : {}),
      });
    }
  };
  for (const r of rows) {
    const type = String(r.referenceType);
    const name = String(r.referenceName);
    if (type === 'JournalEntry' && (closing.has(name) || opening.has(name)))
      continue;
    const net = cents(r.debit) - cents(r.credit);
    if (net === 0n) continue;
    const side: 'debit' | 'credit' = net > 0n ? 'debit' : 'credit';
    const amount = net < 0n ? -net : net;
    const against = [
      ...new Set(
        others
          .filter(
            (o) =>
              String(o.referenceType) === type &&
              String(o.referenceName) === name &&
              !set.has(String(o.account))
          )
          .map((o) => String(o.account))
      ),
    ].sort((a, b) => a.localeCompare(b));
    const base = {
      date: day(r.date),
      account: String(r.account),
      against,
      side,
      party: (r.party as string) || null,
      referenceType: type,
      referenceName: name,
    };
    const { any, by, groups } = weights(
      type,
      name,
      side,
      (r.party as string) || '',
      amount
    );
    if (!any) {
      out.push({ ...base, amount: fromCents(amount), kind: 'internal' });
      continue;
    }
    if (!by.size) {
      out.push({ ...base, amount: fromCents(amount), kind: 'other' });
      continue;
    }
    // core2 r145 (S2-1 rule 2): a movement naming no one whose payable
    // parts went to two or more (the settling payment's party, else the
    // payable line's) is split by them, the unnamed part first; what the
    // entry gave itself is then its own, unnamed. With one, that one
    // names the whole movement, as before.
    const parties = [...groups.keys()]
      .filter((p) => p !== OWN_ROWS)
      .sort((a, b) => (!a ? -1 : !b ? 1 : a.localeCompare(b)));
    if (base.party || parties.length <= 1) {
      emit(by, amount, { ...base, party: base.party ?? (parties[0] || null) });
      continue;
    }
    if (groups.has(OWN_ROWS)) parties.push(OWN_ROWS);
    const totals = new Map(
      parties.map((p) => [
        p,
        [...groups.get(p)!.values()].reduce((t, x) => t + x, 0n),
      ])
    );
    const sum = [...totals.values()].reduce((t, x) => t + x, 0n);
    const shares =
      sum === amount ? totals : new Map(splitByWeight(amount, totals, parties));
    for (const p of parties) {
      const x = shares.get(p) ?? 0n;
      if (x)
        emit(groups.get(p)!, x, {
          ...base,
          party: p && p !== OWN_ROWS ? p : null,
        });
    }
  }
  // core2 r146 (tools-dev on r160, Product/UX's S4-2 ruling): a payment
  // naming a shareholder with nothing of their own left to settle is their
  // distribution when paid, on the account that declared through that
  // liability (the latest declaring on or before the day, else the first).
  if (leftover.length) {
    const fallback =
      accounts.find(
        (a) =>
          /\b(dividends?|distributions?)\b/i.test(a) &&
          !DISTRIBUTIONS_PAYABLE_WORDS.test(a)
      ) ?? '';
    const declaredOn = new Map<string, { date: string; account: string }[]>();
    for (const r of rows) {
      if (cents(r.debit) - cents(r.credit) <= 0n) continue;
      for (const o of others)
        if (
          String(o.referenceType) === String(r.referenceType) &&
          String(o.referenceName) === String(r.referenceName) &&
          isLiability(String(o.account)) &&
          cents(o.credit) > cents(o.debit)
        )
          declaredOn.set(String(o.account), [
            ...(declaredOn.get(String(o.account)) ?? []),
            { date: day(r.date), account: String(r.account) },
          ]);
    }
    for (const { account: liability, chunk: c, amount: x } of leftover) {
      const by = declaredOn.get(liability) ?? [];
      // core2 r150: nothing declared through it, the company's account
      // named for dividends or distributions (with none, not counted:
      // the 1120/1120-S lists it).
      const to = [...by].reverse().find((x) => x.date <= c.date) ??
        by[0] ?? { account: fallback };
      if (!to.account) continue;
      const cash = c.kind === 'lcash';
      out.push({
        date: c.date,
        account: to.account,
        against: [liability],
        side: 'debit',
        party: c.party,
        referenceType: c.referenceType,
        referenceName: c.referenceName,
        amount: fromCents(x),
        kind: cash ? 'cash' : 'property',
        paidBeyond: true,
        settledBy: {
          cash: fromCents(cash ? x : 0n),
          property: fromCents(cash ? 0n : x),
          open: fromCents(0n),
        },
      });
    }
    // In date order, the movements of a day as they were.
    out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  }
  return out;
}

/** A liability named for dividends or distributions owed. */
export const DISTRIBUTIONS_PAYABLE_WORDS =
  /\b(dividends?|distributions?)\b.*\bpayable\b/i;

export interface PaidFromOpening {
  date: string;
  /** The liability. */
  account: string;
  party: string | null;
  amount: string;
  kind: 'cash' | 'property';
  referenceType: string;
  referenceName: string;
}

/**
 * core2 r139d (tools-dev's proposal, Product/UX r154 S2-2): the span's
 * payments of what a distributions payable owed at the span's start, oldest
 * first, by what paid them. Opt-in: `equityMovements` is unchanged (on a
 * C corporation's book Schedule M-2 a dividend counts when declared; an
 * S corporation's distribution counts when made).
 *
 * The liabilities: a liability named for dividends or distributions
 * payable (`DISTRIBUTIONS_PAYABLE_WORDS`; an Opening Entry can't show its
 * declaration), or one credited before the span in an entry that debits
 * one of `accounts`, never Accounts Payable (its trade balance isn't a
 * distribution). What each owed at the start is paid down as in
 * `equityMovements`: per party when the owed rows name one.
 */
export async function paidFromOpening(
  fyo: Fyo,
  chart: CorpChart,
  accounts: readonly string[],
  span: { fromDate: string; toDate: string }
): Promise<PaidFromOpening[]> {
  if (!accounts.length) return [];
  const LEDGER = ModelNameEnum.AccountingLedgerEntry;
  const set = new Set(accounts);
  const cents = (v: unknown) =>
    toCents(
      fyo
        .pesa(String(v ?? 0))
        .abs()
        .round(2)
    );
  const liabilities = new Set<string>();
  for (const a of chart.values())
    if (
      !a.isGroup &&
      a.rootType === 'Liability' &&
      DISTRIBUTIONS_PAYABLE_WORDS.test(a.name)
    )
      liabilities.add(a.name);
  const earlier = (await fyo.db.getAllRaw(LEDGER, {
    fields: ['referenceName', 'debit', 'credit'],
    filters: {
      reverted: false,
      account: ['in', [...accounts]],
      date: ['<', span.fromDate],
    },
  })) as Record<string, unknown>[];
  const refs = [
    ...new Set(
      earlier
        .filter((r) => cents(r.debit) > cents(r.credit))
        .map((r) => String(r.referenceName))
    ),
  ];
  if (refs.length)
    for (const o of (await fyo.db.getAllRaw(LEDGER, {
      fields: ['account', 'debit', 'credit'],
      filters: { reverted: false, referenceName: ['in', refs] },
    })) as Record<string, unknown>[]) {
      const a = chart.get(String(o.account));
      if (
        a &&
        a.rootType === 'Liability' &&
        a.accountType !== 'Payable' &&
        !set.has(a.name) &&
        cents(o.credit) > cents(o.debit)
      )
        liabilities.add(a.name);
    }
  const opening = new Set(
    (await bookStartOpeningRowsOn(fyo, span.fromDate)).map(
      (r) => r.referenceName
    )
  );
  const { plan } = await settlementPlan(
    fyo,
    chart,
    [...liabilities].sort((a, b) => a.localeCompare(b)),
    span,
    set,
    cents,
    opening
  );
  const out: PaidFromOpening[] = [];
  for (const d of plan.values()) {
    if (!d.opening) continue;
    for (const { chunk: c, amount } of d.paid)
      out.push({
        date: c.date,
        account: d.account,
        party: d.party || c.party || null,
        amount: fromCents(amount),
        kind: c.kind === 'lcash' ? 'cash' : 'property',
        referenceType: c.referenceType,
        referenceName: c.referenceName,
      });
  }
  return out.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.account.localeCompare(b.account) ||
      a.referenceName.localeCompare(b.referenceName)
  );
}

/** The split's order: ties to the books' own kinds first. */
const WEIGHT_ORDER: readonly (Exclude<Kind, 'internal'> | Settle)[] = [
  'cash',
  'lcash',
  'open',
  'property',
  'lproperty',
  'learlier',
  'stock',
  'other',
];

type Kind = EquityMovement['kind'];

/** Capital stock and paid-in capital: an equity side that makes a stock dividend. */
const STOCK_KEYS: readonly LKey[] = [
  'capitalStockPreferred',
  'capitalStockCommon',
  'paidInCapital',
];

const KIND_ORDER: readonly Exclude<Kind, 'internal'>[] = [
  'cash',
  'property',
  'stock',
  'other',
];

/**
 * `amount` split across the kinds in proportion to their weights, to the
 * cent, largest remainder (ties in KIND_ORDER), so the parts add up to it.
 */
export function splitByWeight<K extends string = Exclude<Kind, 'internal'>>(
  amount: bigint,
  by: Map<K, bigint>,
  order: readonly K[] = KIND_ORDER as readonly string[] as readonly K[]
): [K, bigint][] {
  const kinds = order.filter((k) => by.has(k));
  const total = kinds.reduce((t, k) => t + (by.get(k) as bigint), 0n);
  const parts = kinds.map((k) => {
    const x = amount * (by.get(k) as bigint);
    return { k, part: x / total, rem: x % total };
  });
  let left = amount - parts.reduce((t, p) => t + p.part, 0n);
  for (const p of [...parts].sort((a, b) =>
    a.rem === b.rem ? 0 : a.rem > b.rem ? -1 : 1
  )) {
    if (left <= 0n) break;
    p.part += 1n;
    left -= 1n;
  }
  return parts.filter((p) => p.part !== 0n).map((p) => [p.k, p.part]);
}

/**
 * core2 r157 (Product/UX on tools r165, verifier-2's r164 S4-2; one rule
 * for the Form 1120 and 1120-S): what a party is in these books for the
 * span. A supplier: role Supplier, or a submitted, uncancelled purchase
 * invoice dated in the span, or one dated before it still unpaid at the
 * span's start. core2 r158 (tools-dev's S3; Product/UX): unpaid by its own
 * amount (payments, journal entry settlements and credit notes against it
 * before that day), not by the party's whole trade balance. A customer:
 * the same with
 * Customer and sales invoices. Role Both alone says neither.
 */
export async function tradeRoles(
  fyo: Fyo,
  party: string,
  span: { fromDate: string; toDate: string }
): Promise<('supplier' | 'customer')[]> {
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.Party, {
    fields: ['role'],
    filters: { name: party },
  })) as Record<string, unknown>[];
  const dayOf = (v: unknown) => new Date(String(v)).toISOString().slice(0, 10);
  const cents = (v: unknown) => toCents(fyo.pesa(String(v ?? 0)).round(2));
  /** core2 r158: what settled an invoice on or after `day`. */
  const settledSince = async (name: string, day: string) => {
    let x = 0n;
    const after = async (schema: string, parents: string[]) =>
      new Set(
        parents.length
          ? (
              (await fyo.db.getAllRaw(schema, {
                fields: ['name', 'date'],
                filters: {
                  name: ['in', parents],
                  submitted: true,
                  cancelled: false,
                } as never,
              })) as Record<string, unknown>[]
            )
              .filter((r) => dayOf(r.date) >= day)
              .map((r) => String(r.name))
          : []
      );
    const pays = (await fyo.db.getAllRaw('PaymentFor', {
      fields: ['parent', 'amount'],
      filters: { referenceName: name },
    })) as Record<string, unknown>[];
    const paidLater = await after(
      ModelNameEnum.Payment,
      pays.map((r) => String(r.parent))
    );
    for (const r of pays)
      if (paidLater.has(String(r.parent))) x += cents(r.amount);
    const lines = (await fyo.db.getAllRaw('JournalEntryAccount', {
      fields: ['parent', 'debit', 'credit'],
      filters: { referenceName: name },
    })) as Record<string, unknown>[];
    const journalLater = await after(
      ModelNameEnum.JournalEntry,
      lines.map((r) => String(r.parent))
    );
    for (const r of lines)
      if (journalLater.has(String(r.parent))) {
        const n = cents(r.debit) - cents(r.credit);
        x += n < 0n ? -n : n;
      }
    return x;
  };
  // core2 r158 (tools-dev's S3 on r157; Product/UX's refined rule,
  // PRODUCTUX-r167-r168.md S3-1): an invoice dated before the span counts
  // if it was unpaid at the span's start by its own unpaid amount: its
  // outstanding now plus what settled it on or after that day (payments
  // for it, JE lines naming it (WP10), credit notes against it). The
  // party's other entries (an advance on the same account) settle nothing
  // here.
  const invoiced = async (schema: string) => {
    const all = (await fyo.db.getAllRaw(schema, {
      fields: [
        'name',
        'date',
        'outstandingAmount',
        'baseGrandTotal',
        'returnAgainst',
      ],
      filters: { party, submitted: true, cancelled: false } as never,
    })) as Record<string, unknown>[];
    const own = all.filter((r) => !r.returnAgainst);
    if (
      own.some(
        (r) => dayOf(r.date) >= span.fromDate && dayOf(r.date) <= span.toDate
      )
    )
      return true;
    for (const r of own) {
      if (dayOf(r.date) >= span.fromDate) continue;
      let open = cents(r.outstandingAmount);
      open += await settledSince(String(r.name), span.fromDate);
      for (const back of all)
        if (
          String(back.returnAgainst) === String(r.name) &&
          dayOf(back.date) >= span.fromDate
        ) {
          const n = cents(back.baseGrandTotal);
          open += n < 0n ? -n : n;
        }
      if (open > 0n) return true;
    }
    return false;
  };
  const out: ('supplier' | 'customer')[] = [];
  if (
    row?.role === 'Supplier' ||
    (await invoiced(ModelNameEnum.PurchaseInvoice))
  )
    out.push('supplier');
  if (row?.role === 'Customer' || (await invoiced(ModelNameEnum.SalesInvoice)))
    out.push('customer');
  return out;
}

/**
 * core2 r158 (tools-dev; one settlement for the Form 1120 M-2 and the Form
 * 1120-S AAA): payments beyond what was declared, counted in an earlier
 * year and carried into this one (carriedBeyond at fromDate), settled by
 * the year: the year's declarations take each party's first (the
 * `earlier` moves' countedEarlier, r156); then money the party pays back
 * on the payable in the year (a credit naming them in an entry that
 * debits cash, a bank or a receivable and touches no equity, r157)
 * returns what's left, oldest first, at most what's carried
 * (`overReturned` is the rest, a credit owed back to them); what remains,
 * cut to the party's debit at the year's end oldest first, is `stillOut`.
 */
export async function distributionReturns(
  fyo: Fyo,
  chart: CorpChart,
  moves: EquityMovement[],
  span: { fromDate: string; toDate: string }
) {
  const { fromDate, toDate } = span;
  const dayAfter = (d: string) => {
    const x = new Date(`${d}T00:00:00.000Z`);
    x.setUTCDate(x.getUTCDate() + 1);
    return x.toISOString().slice(0, 10);
  };
  const carriedIn = await carriedBeyond(fyo, chart, fromDate);
  // core2 r156 (Product/UX's r155 S3-1): what is still carried at the
  // year's end is what the year's declarations left of the payments
  // carried in (they settle the newest first, as the items say), as far
  // as the party is still in debit for them at the end (a return cancels
  // the oldest first, r149).
  const taken = new Map<string, bigint>();
  for (const m of moves)
    if (m.kind === 'earlier')
      for (const e of m.countedEarlier ?? []) {
        const k = `${m.party ?? ''}|${e.referenceName}`;
        taken.set(k, (taken.get(k) ?? 0n) + toCents(e.amount));
      }
  const endDebit = new Map<string, bigint>();
  for (const c of await carriedBeyond(fyo, chart, dayAfter(toDate)))
    if (c.date < fromDate)
      endDebit.set(
        `${c.account}|${c.party}`,
        (endDebit.get(`${c.account}|${c.party}`) ?? 0n) + c.amount
      );
  // core2 r157 (verifier-2's r155 S3-1, Product/UX's answer): money a
  // party paid back in the year on a payable named for distributions (a
  // credit naming them in an entry that brings in cash and touches no
  // equity) returns what was carried in for them, after the year's
  // declarations took theirs, oldest first, at most what is carried (more
  // is a credit owed back to them, not line 3). It goes on line 3. core2
  // r161: the year's declarations took only what was still carried on
  // their day (settlementPlan), so this order agrees with the dates.
  const returnsOf = new Map<
    string,
    { date: string; referenceName: string; amount: bigint }[]
  >();
  for (const key of new Set(carriedIn.map((c) => `${c.account}|${c.party}`))) {
    const [account, party] = key.split('|');
    const found = await returnsOn(fyo, chart, account, party, {
      fromDate,
      toDate,
    });
    if (found.length) returnsOf.set(key, found);
  }
  const returned: {
    account: string;
    party: string;
    date: string;
    referenceName: string;
    amount: bigint;
    of: typeof carriedIn;
  }[] = [];
  const overReturned: {
    account: string;
    party: string;
    date: string;
    referenceName: string;
    amount: bigint;
  }[] = [];
  const stillOut: typeof carriedIn = [];
  for (const key of new Set(carriedIn.map((c) => `${c.account}|${c.party}`))) {
    const left = carriedIn
      .filter((c) => `${c.account}|${c.party}` === key)
      .map((c) => {
        const k = `${c.party}|${c.referenceName}`;
        const x = taken.get(k) ?? 0n;
        const t = x < c.amount ? x : c.amount;
        taken.set(k, x - t);
        return { ...c, amount: c.amount - t };
      })
      .filter((c) => c.amount > 0n);
    // core2 r157: then the year's returns, each from the oldest left.
    for (const r of returnsOf.get(key) ?? []) {
      let want = r.amount;
      const of: typeof carriedIn = [];
      for (let i = left.length - 1; i >= 0 && want > 0n; i--) {
        if (left[i].amount <= 0n) continue;
        const t = left[i].amount < want ? left[i].amount : want;
        of.push({ ...left[i], amount: t });
        left[i] = { ...left[i], amount: left[i].amount - t };
        want -= t;
      }
      const got = r.amount - want;
      const [account, party] = key.split('|');
      if (got > 0n) returned.push({ account, party, ...r, amount: got, of });
      // More than what's carried: a credit owed back to them, not line 3.
      if (want > 0n)
        overReturned.push({
          account,
          party,
          date: r.date,
          referenceName: r.referenceName,
          amount: want,
        });
    }
    // newest first: trim the oldest (the list's end) down to the end debit.
    let over =
      left.reduce((t, c) => t + c.amount, 0n) - (endDebit.get(key) ?? 0n);
    for (let i = left.length - 1; i >= 0 && over > 0n; i--) {
      const t = left[i].amount < over ? left[i].amount : over;
      left[i] = { ...left[i], amount: left[i].amount - t };
      over -= t;
    }
    stillOut.push(...left.filter((c) => c.amount > 0n));
  }
  return { carriedIn, returned, overReturned, stillOut };
}

type DistributionReturns = Awaited<ReturnType<typeof distributionReturns>>;

/**
 * core2 r160b (tools-dev; Product/UX's answer-r159-q5b): what happened to
 * the carried payments one return came from (`from`: distributionReturns'
 * carriedIn entries named in `r.of`), in date order, a declaration before
 * a return on the same day: the year's declarations that took from them
 * (the `earlier` moves' countedEarlier), the earlier returns on them, and
 * `r` itself (`self`). `before` is what was still out of `from` before
 * the event, so "the other {before}" when `amount === before`. Each form
 * puts its own words around them (Form 1120 line 3, 1120-S AAA line 3).
 * One event alone: nothing else took from them.
 */
export function returnEvents(
  moves: EquityMovement[],
  returned: DistributionReturns['returned'],
  from: DistributionReturns['carriedIn'],
  r: DistributionReturns['returned'][number]
): {
  date: string;
  referenceName: string;
  verb: 'declared' | 'returned';
  amount: bigint;
  before: bigint;
  self: boolean;
}[] {
  const refs = new Set(from.map((c) => c.referenceName));
  const events: {
    date: string;
    referenceName: string;
    verb: 'declared' | 'returned';
    amount: bigint;
    self: boolean;
  }[] = [];
  for (const m of moves) {
    if (m.kind !== 'earlier' || m.party !== r.party) continue;
    let x = 0n;
    for (const e of m.countedEarlier ?? [])
      if (refs.has(e.referenceName)) x += toCents(e.amount);
    if (x > 0n)
      events.push({
        date: m.date,
        referenceName: m.referenceName,
        verb: 'declared',
        amount: x,
        self: false,
      });
  }
  for (const o of returned) {
    if (o.account !== r.account || o.party !== r.party) continue;
    if (o !== r && o.date > r.date) continue;
    const x = o.of
      .filter((c) => refs.has(c.referenceName))
      .reduce((t, c) => t + c.amount, 0n);
    if (x > 0n)
      events.push({
        date: o.date,
        referenceName: o.referenceName,
        verb: 'returned',
        amount: x,
        self: o === r,
      });
  }
  events.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      (a.verb === b.verb ? 0 : a.verb === 'declared' ? -1 : 1)
  );
  let rest = from.reduce((t, c) => t + c.amount, 0n);
  return events.map((e) => {
    const before = rest;
    rest -= e.amount;
    return { ...e, before };
  });
}
