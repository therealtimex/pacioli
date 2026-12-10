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
   * gave (r138c).
   */
  kind: 'cash' | 'property' | 'stock' | 'other' | 'internal';
  party: string | null;
  referenceType: string;
  referenceName: string;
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
    fields: ['account', 'debit', 'credit', 'referenceType', 'referenceName'],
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
  const weights = (type: string, name: string, side: 'debit' | 'credit') => {
    const by = new Map<Exclude<Kind, 'internal'>, bigint>();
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
      const k = kindOfAccount(String(o.account));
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
    const base = {
      date: day(r.date),
      account: String(r.account),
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
    for (const [kind, part] of splitByWeight(amount, by))
      out.push({ ...base, amount: fromCents(part), kind });
  }
  return out;
}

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
export function splitByWeight(
  amount: bigint,
  by: Map<Exclude<Kind, 'internal'>, bigint>
): [Exclude<Kind, 'internal'>, bigint][] {
  const kinds = KIND_ORDER.filter((k) => by.has(k));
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
