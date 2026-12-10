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
import { bookStartOpeningRowsOn } from 'reports/statements/ledger';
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
   * cash (r139).
   */
  kind: 'cash' | 'property' | 'stock' | 'other' | 'internal';
  party: string | null;
  referenceType: string;
  referenceName: string;
  /**
   * core2 r139 (shared with Form 1120-S, tools-dev's 16d): on every
   * movement that went through a liability, how much of it the span
   * settled in cash (cash, bank, a receivable) or property (other
   * assets), and how much is still open at the span's end (in a cash
   * movement; 0 when settled). Dollars.
   */
  settledBy?: { cash: string; property: string; open: string };
  /**
   * core2 r139b (Product/UX r138c S4): the accounts on the entry's other
   * side (outside the given accounts), by name; [] for an internal move.
   */
  against: string[];
}

type Settle = 'lcash' | 'lproperty' | 'open';
interface Chunk {
  date: string;
  party: string;
  kind: 'lcash' | 'lproperty';
  left: bigint;
}

/**
 * core2 r139: the span's settlements of each liability, oldest first, in
 * single-kind chunks (cash: cash, bank, receivable; property: other
 * assets), after paying down what was owed at the span's start (before
 * it, or on an Opening Entry starting the books on its first day). A debit
 * on the liability whose entry touches `movementAccounts` is a reversal
 * of a declaration, not a settlement; one settled by anything else (another
 * liability, income) is no chunk, so it stays open.
 */
async function settlementQueues(
  fyo: Fyo,
  chart: CorpChart,
  liabilities: readonly string[],
  span: { fromDate: string; toDate: string },
  movementAccounts: ReadonlySet<string>,
  cents: (v: unknown) => bigint,
  /** The Opening Entry starting the books on the span's first day. */
  openingRefs: ReadonlySet<string>
): Promise<Map<string, Chunk[]>> {
  const out = new Map<string, Chunk[]>();
  if (!liabilities.length) return out;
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
  const before = (await fyo.db.getAllRaw(LEDGER, {
    fields: ['account', 'debit', 'credit'],
    filters: {
      reverted: false,
      account: ['in', [...liabilities]],
      date: ['<', span.fromDate],
    },
  })) as Record<string, unknown>[];
  const owed = new Map<string, bigint>();
  for (const r of before)
    owed.set(
      String(r.account),
      (owed.get(String(r.account)) ?? 0n) + cents(r.credit) - cents(r.debit)
    );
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
  // An Opening Entry on the span's first day is what was owed then too.
  for (const r of rows)
    if (openingRefs.has(String(r.referenceName)))
      owed.set(
        String(r.account),
        (owed.get(String(r.account)) ?? 0n) + cents(r.credit) - cents(r.debit)
      );
  const debits = rows.filter(
    (r) =>
      !openingRefs.has(String(r.referenceName)) &&
      cents(r.debit) > cents(r.credit)
  );
  const refs = [...new Set(debits.map((r) => String(r.referenceName)))];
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
  for (const r of debits) {
    const account = String(r.account);
    const type = String(r.referenceType);
    const name = String(r.referenceName);
    const entry = sides.filter(
      (o) =>
        String(o.referenceType) === type && String(o.referenceName) === name
    );
    if (entry.some((o) => movementAccounts.has(String(o.account)))) continue;
    const by = new Map<'lcash' | 'lproperty' | 'other', bigint>();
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
    }
    const paid = cents(r.debit) - cents(r.credit);
    if (!by.size) continue;
    const q = out.get(account) ?? [];
    for (const [kind, part] of splitByWeight(paid, by, [
      'lcash',
      'lproperty',
      'other',
    ]))
      if (kind !== 'other')
        q.push({
          date: day(r.date),
          party: (r.party as string) || '',
          kind,
          left: part,
        });
    out.set(account, q);
  }
  // What was owed at the span's start is paid first.
  for (const [account, q] of out) {
    let first = owed.get(account) ?? 0n;
    for (const c of q) {
      if (first <= 0n) break;
      const x = c.left < first ? c.left : first;
      c.left -= x;
      first -= x;
    }
  }
  return out;
}

const day = (v: unknown) => new Date(String(v)).toISOString().slice(0, 10);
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
  if (!rows.length) return [];
  const closing = await closingEntryNamesForStatements(fyo);
  const opening = new Set(
    (await bookStartOpeningRowsOn(fyo, span.fromDate)).map(
      (r) => r.referenceName
    )
  );
  const refs = [...new Set(rows.map((r) => String(r.referenceName)))];
  const others = (await fyo.db.getAllRaw(LEDGER, {
    fields: [
      'account',
      'debit',
      'credit',
      'party',
      'referenceType',
      'referenceName',
    ],
    filters: { reverted: false, referenceName: ['in', refs] },
  })) as Record<string, unknown>[];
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
   * The entry's other side, by kind, weighed by what it gave against a
   * movement on `side` (verifier-2 r138 S3-2: a dividend paid partly in
   * cash and partly in property is split by its credits).
   */
  const isLiability = (name: string) =>
    chart.get(name)?.rootType === 'Liability';
  const queues = await settlementQueues(
    fyo,
    chart,
    [
      ...new Set(
        others
          .map((o) => String(o.account))
          .filter((a) => !set.has(a) && isLiability(a))
      ),
    ],
    span,
    set,
    cents,
    opening
  );
  /**
   * core2 r139: what settled `amount` of a liability declared in the span
   * (first in, first out over the span's settlements, a payment made
   * before the declaration included; a declaration's party takes only
   * settlements with no party or its own). Once per entry and liability.
   */
  const taken = new Map<string, Map<Settle, bigint>>();
  const settle = (
    account: string,
    party: string,
    ref: string,
    amount: bigint
  ) => {
    const id = `${ref}|${account}|${party}`;
    const had = taken.get(id);
    if (had) return had;
    const got = new Map<Settle, bigint>();
    let left = amount;
    for (const c of queues.get(account) ?? []) {
      if (left <= 0n) break;
      if (c.left <= 0n) continue;
      if (party && c.party && c.party !== party) continue;
      const x = c.left < left ? c.left : left;
      c.left -= x;
      left -= x;
      got.set(c.kind, (got.get(c.kind) ?? 0n) + x);
    }
    if (left > 0n) got.set('open', left);
    taken.set(id, got);
    return got;
  };
  const weights = (type: string, name: string, side: 'debit' | 'credit') => {
    const by = new Map<Exclude<Kind, 'internal'> | Settle, bigint>();
    let any = false;
    for (const o of others) {
      if (
        String(o.referenceType) !== type ||
        String(o.referenceName) !== name ||
        set.has(String(o.account))
      )
        continue;
      any = true;
      const w =
        side === 'debit'
          ? cents(o.credit) - cents(o.debit)
          : cents(o.debit) - cents(o.credit);
      if (w <= 0n) continue;
      const account = String(o.account);
      if (side === 'debit' && isLiability(account)) {
        for (const [k, x] of settle(
          account,
          (o.party as string) || '',
          `${type}|${name}`,
          w
        ))
          by.set(k, (by.get(k) ?? 0n) + x);
        continue;
      }
      const k = kindOfAccount(account);
      by.set(k, (by.get(k) ?? 0n) + w);
    }
    return { any, by };
  };
  const out: EquityMovement[] = [];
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
    const { any, by } = weights(type, name, side);
    if (!any) {
      out.push({ ...base, amount: fromCents(amount), kind: 'internal' });
      continue;
    }
    if (!by.size) {
      out.push({ ...base, amount: fromCents(amount), kind: 'other' });
      continue;
    }
    const parts = new Map(splitByWeight(amount, by, WEIGHT_ORDER));
    const through = ['lcash', 'lproperty', 'open'].some((k) =>
      by.has(k as Settle)
    );
    const got = (k: Exclude<Kind, 'internal'> | Settle) => parts.get(k) ?? 0n;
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
        ...base,
        amount: fromCents(part),
        kind,
        ...(through && via !== 0n
          ? {
              settledBy: {
                cash: fromCents(kind === 'cash' ? got('lcash') : 0n),
                property: fromCents(
                  kind === 'property' ? got('lproperty') : 0n
                ),
                open: fromCents(kind === 'cash' ? got('open') : 0n),
              },
            }
          : {}),
      });
    }
  }
  return out;
}

/** The split's order: ties to the books' own kinds first. */
const WEIGHT_ORDER: readonly (Exclude<Kind, 'internal'> | Settle)[] = [
  'cash',
  'lcash',
  'open',
  'property',
  'lproperty',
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
