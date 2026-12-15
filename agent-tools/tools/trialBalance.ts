/**
 * get_trial_balance — built on reports/TrialBalance.
 *
 * The report supplies the ledger query (its filters, e.g. reverted = false),
 * the account map and the opening / period / after date buckets. The report
 * itself sums in JS floats for display; this tool re-sums the *same entries*
 * from their stored decimal strings with pesa so totals are exact.
 */
import { Money } from 'pesa';
import { TrialBalance } from 'reports/TrialBalance/TrialBalance';
import {
  bookStartOpeningRowsOn,
  byChartOrder,
  chartOrderIndex,
} from 'reports/statements/ledger';
import { fieldError } from '../errors';
import { companyCurrency } from '../helpers';
import { addDays, moneyToString } from '../money';
import { InferShape, s } from '../spec';
import { ReadTool, ToolContext } from '../types';
import { accountLabels, labelOf } from 'models/baseModels/Account/accountLabel';

const input = s.object({
  fromDate: s.date('First day of the period (inclusive).'),
  toDate: s.date('Last day of the period (inclusive).'),
  includeZeroAccounts: s.optional(
    s.boolean('Also list leaf accounts with no balance and no movement (default false).')
  ),
  byParty: s.optional(
    s.boolean(
      'One row per account and party (`party`, null for rows without one) instead of per account (default false). Period debits and credits total the same; opening and closing are net per party, on its side, so a receivable account\'s customers who paid in advance show as credit balances next to the others\' debit balances, and the opening and closing totals can be larger than the plain trial balance\'s (balances are not netted across parties).'
    )
  ),
  excludeClosingEntries: s.optional(
    s.boolean(
      'Leave out posted closing entries, e.g. for a closed year\'s income and expense movements (default false: the trial balance counts them): those typed "Closing Entry" and the closes recognised by their accounts, the rule get_profit_and_loss and the cash flow and equity statements use (#49; a close on a month\'s or the fiscal year\'s last day, TT133\'s entries through 911 included). A Vietnamese year start, the Closing Entry dated a fiscal year\'s first day that moves last year\'s 4212 to 4211, is a closing entry too, so over a new year it is left out and 4211/4212 read as before it.'
    )
  ),
  bookStartOpening: s.optional(
    s.boolean(
      'Read an Opening Entry that starts the books on fromDate (no live row dated earlier) as the opening balance, not as the period\'s debits and credits (default true): the opening the statutory forms (B01, F01, Schedule III), the TT133 trial balance and the accounting books show. Any other row dated fromDate, and an Opening Entry after earlier rows, stays in the period. false: every row in the period as posted.'
    )
  ),
  closingAccounts: s.optional(
    s.array(s.string({ max: 200 }), {
      min: 1,
      max: 20,
      description:
        'With excludeClosingEntries: also leave out every journal entry with a row on one of these accounts (codes, a code taking its sub-accounts, or names): the accounts a chart uses only to close, such as TT133\'s 911, so a close made with ordinary journal entries (or imported with the books) is left out too.',
    })
  ),
});

type Bucket = 'opening' | 'period' | 'after';

interface Row {
  account: string;
  /** Only with byParty. */
  party?: string | null;
  accountNumber: string | null;
  rootType: string;
  parentAccount: string | null;
  openingDebit: Money;
  openingCredit: Money;
  debit: Money;
  credit: Money;
  closingDebit: Money;
  closingCredit: Money;
}

/**
 * ga7 (#157): one ledger read for every trial balance of one tool call.
 *
 * Inside withLedgerSnapshot(ctx, …), the trial balances run on that ctx
 * share the report's rows and their exact amounts, read once. The report's
 * selection doesn't depend on the dates (TrialBalance._getQueryFilters is
 * `reverted: false`), only on excludeClosingEntries, so the snapshot is
 * kept per that flag. A ctx is made for each tool call (invoke.ts) and tool
 * calls run one at a time, so nothing posts while a snapshot is in use, and
 * it ends with the call. Outside one, every trial balance reads as before.
 *
 * The sums are exact either way: each line's amount, read once through
 * pesa, is an integer count of the internal precision's last decimal
 * (Money.store), added as a BigInt and made a Money again once per account,
 * side and bucket: the same values pesa's own exact addition gives, without
 * a new Money for every addition.
 */
type Snapshot = {
  raw: TrialBalance['_rawData'];
  /** Each row's day, as _getRangeMapKey reads it. */
  days: string[];
  amounts: Map<number, { debit: bigint; credit: bigint }>;
  /** Decimals of the integers in `amounts`. */
  scale: number;
};

/** A decimal string as an integer of 10^-scale (scale ≥ its decimals). */
function scaled(store: string, scale: number): bigint {
  const neg = store.startsWith('-');
  const [int, frac = ''] = (neg ? store.slice(1) : store).split('.');
  const n = BigInt(int + frac.padEnd(scale, '0'));
  return neg ? -n : n;
}

/** The integer of 10^-scale back as a decimal string. */
function unscaled(n: bigint, scale: number): string {
  const neg = n < 0n;
  const digits = (neg ? -n : n).toString().padStart(scale + 1, '0');
  const int = scale ? digits.slice(0, -scale) : digits;
  return `${neg ? '-' : ''}${int}${scale ? `.${digits.slice(-scale)}` : ''}`;
}

const snapshots = new WeakMap<ToolContext, Map<string, Snapshot>>();

/** Runs `fn` with one ledger read shared by its trial balances on `ctx`. */
export async function withLedgerSnapshot<T>(
  ctx: ToolContext,
  fn: () => Promise<T>
): Promise<T> {
  if (snapshots.has(ctx)) return fn();
  snapshots.set(ctx, new Map());
  try {
    return await fn();
  } finally {
    snapshots.delete(ctx);
  }
}

export const getTrialBalance: ReadTool = {
  name: 'get_trial_balance',
  kind: 'read',
  description:
    'Trial balance for a date range (both ends inclusive) from the ledger: per leaf account the net opening balance (with an Opening Entry that starts the books on fromDate, as the statutory forms read it: see bookStartOpening), period debits and credits, and net closing balance, plus column totals and whether debits equal credits. Rows by root type, assets, liabilities, equity (net assets), income, expenses, and in the chart\'s order within each. Amounts are exact decimal strings.',
  input,
  async run(ctx, args: InferShape<typeof input.shape>) {
    const { fyo } = ctx;
    if (args.toDate < args.fromDate) {
      throw fieldError('toDate', `must be on or after fromDate (${args.fromDate})`);
    }
    // verifier-2 s08 r7 note 1: not silently ignored.
    if (args.closingAccounts?.length && !args.excludeClosingEntries) {
      throw fieldError(
        'closingAccounts',
        'applies only with excludeClosingEntries: true (it names the accounts whose journal entries are closes to leave out)'
      );
    }

    const report = new TrialBalance(fyo);
    report.fromDate = args.fromDate;
    // The report's period range is [fromDate, toDate); make toDate inclusive.
    report.toDate = addDays(args.toDate, 1);
    report.excludeClosingEntries = !!args.excludeClosingEntries;
    await report._setDateRanges();
    const scope = snapshots.get(ctx);
    const snapKey = String(!!args.excludeClosingEntries);
    let snap = scope?.get(snapKey);
    if (snap) {
      report._rawData = snap.raw;
    } else {
      await report._setRawData();
      const filters = await report._getQueryFilters();
      const exact = await fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['name', 'debit', 'credit'],
        filters,
      });
      // Through pesa once (its rounding to the internal precision, abs()),
      // then as integers at the most decimals any of them has.
      const stores = exact.map((e) => ({
        name: Number(e.name),
        debit: fyo.pesa(e.debit as string).abs().store,
        credit: fyo.pesa(e.credit as string).abs().store,
      }));
      const decimals = (st: string) => (st.split('.')[1] ?? '').length;
      const scale = stores.reduce(
        (m, e) => Math.max(m, decimals(e.debit), decimals(e.credit)),
        decimals(fyo.pesa(0).store)
      );
      const amounts = new Map<number, { debit: bigint; credit: bigint }>();
      for (const e of stores) {
        amounts.set(e.name, {
          debit: scaled(e.debit, scale),
          credit: scaled(e.credit, scale),
        });
      }
      snap = {
        scale,
        raw: report._rawData,
        days: report._rawData.map((e) => e.date!.toISOString().split('T')[0]),
        amounts,
      };
      scope?.set(snapKey, snap);
    }
    const amounts = snap.amounts;
    const accountMap = await report._setAndReturnAccountMap(true);
    const ranges = report._dateRanges!;
    // _getRangeMapKey reads only the entry's day: once per day.
    const rangeOfDay = new Map<string, ReturnType<typeof report._getRangeMapKey>>();

    // Journal entries through a closing account (e.g. 911), left out with
    // excludeClosingEntries: the report leaves out those typed "Closing
    // Entry" and the closes its rule recognises (#49: dated on a period's
    // last day), so this adds a close dated within a month.
    const skipped = new Set<string>();
    if (args.excludeClosingEntries && args.closingAccounts?.length) {
      const takes = (c: string, a: { name: string; accountNumber?: string | null }) =>
        a.name === c || (!!a.accountNumber && a.accountNumber.startsWith(c));
      const accounts = Object.values(accountMap);
      args.closingAccounts.forEach((c, i) => {
        if (!accounts.some((a) => takes(c, a))) {
          throw fieldError(
            `closingAccounts[${i}]`,
            `"${c}" is neither an account name nor the start of an account code in this chart`
          );
        }
      });
      const closing = new Set(
        accounts
          .filter((a) => args.closingAccounts!.some((c) => takes(c, a)))
          .map((a) => a.name)
      );
      for (const e of report._rawData) {
        if (e.referenceType === 'JournalEntry' && closing.has(e.account)) {
          skipped.add(e.referenceName);
        }
      }
    }

    // core2 r132 item 1 (bookkeeper, v0.4.9 check): an Opening Entry that
    // starts the books on fromDate is the period's opening, as B01, F01 and
    // the TT133 trial balance read it (core2 r125/r127; #85, lead r112).
    const openers =
      args.bookStartOpening ?? true
        ? new Set(
            (await bookStartOpeningRowsOn(fyo, args.fromDate)).map(
              (r) => r.referenceName
            )
          )
        : new Set<string>();

    const zero = () => fyo.pesa(0);
    const exactSums = new Map<string, Record<Bucket, { debit: bigint; credit: bigint }>>();
    for (let i = 0; i < report._rawData.length; i++) {
      const entry = report._rawData[i];
      if (entry.referenceType === 'JournalEntry' && skipped.has(entry.referenceName)) {
        continue;
      }
      const day = snap.days[i];
      let range = rangeOfDay.get(day);
      if (range === undefined) {
        range = report._getRangeMapKey(entry);
        rangeOfDay.set(day, range);
      }
      let bucket: Bucket =
        range === ranges[0] ? 'opening' : range === ranges[1] ? 'period' : 'after';
      if (
        bucket === 'period' &&
        entry.referenceType === 'JournalEntry' &&
        openers.has(entry.referenceName)
      ) {
        bucket = 'opening';
      }
      const exactAmounts = amounts.get(Number(entry.name));
      if (!exactAmounts) {
        throw new Error(`ledger entry ${String(entry.name)} vanished during trial balance`);
      }

      const key = args.byParty
        ? `${entry.account}\u0000${entry.party ?? ''}`
        : entry.account;
      if (!exactSums.has(key)) {
        exactSums.set(key, {
          opening: { debit: 0n, credit: 0n },
          period: { debit: 0n, credit: 0n },
          after: { debit: 0n, credit: 0n },
        });
      }

      // After toDate: its key stays (as before), but the rows read only the
      // opening and the period, so it isn't added up.
      if (bucket === 'after') continue;
      const b = exactSums.get(key)![bucket];
      b.debit += exactAmounts.debit;
      b.credit += exactAmounts.credit;
    }
    const money = (n: bigint) => fyo.pesa(unscaled(n, snap!.scale));
    const sums = new Map<string, Record<Bucket, { debit: Money; credit: Money }>>();
    for (const [k, v] of exactSums) {
      sums.set(k, {
        opening: { debit: money(v.opening.debit), credit: money(v.opening.credit) },
        period: { debit: money(v.period.debit), credit: money(v.period.credit) },
        after: { debit: zero(), credit: zero() },
      });
    }

    const rows: Row[] = [];
    const keys = [...sums.keys()];
    if (args.includeZeroAccounts) {
      const present = new Set(keys.map((k) => k.split('\u0000')[0]));
      for (const a of Object.values(accountMap)) {
        if (!a.isGroup && !present.has(a.name)) {
          keys.push(args.byParty ? `${a.name}\u0000` : a.name);
        }
      }
    }

    for (const key of keys) {
      const [account, party] = key.split('\u0000');
      const info = accountMap[account];
      const sum = sums.get(key);
      const openingNet = sum ? sum.opening.debit.sub(sum.opening.credit) : zero();
      const debit = sum?.period.debit ?? zero();
      const credit = sum?.period.credit ?? zero();
      const closingNet = openingNet.add(debit).sub(credit);
      if (
        !args.includeZeroAccounts &&
        openingNet.isZero() &&
        debit.isZero() &&
        credit.isZero()
      ) {
        continue; // only activity after toDate: not part of this period
      }

      rows.push({
        account,
        ...(args.byParty ? { party: party || null } : {}),
        accountNumber: info?.accountNumber ?? null,
        rootType: info?.rootType ?? 'Unknown',
        parentAccount: info?.parentAccount ?? null,
        openingDebit: openingNet.isPositive() ? openingNet : zero(),
        openingCredit: openingNet.isNegative() ? openingNet.neg() : zero(),
        debit,
        credit,
        closingDebit: closingNet.isPositive() ? closingNet : zero(),
        closingCredit: closingNet.isNegative() ? closingNet.neg() : zero(),
      });
    }

    const rootOrder = report.rootTypes as string[];
    // #89 S4-2 (lead core2-task r117): within a root type, the chart's
    // order (as the balance sheet and P&L list accounts), not by name: a
    // Standard company's unnumbered chart reads as its statements do.
    const order = byChartOrder(await chartOrderIndex(fyo));
    rows.sort((a, b) => {
      const r = rootOrder.indexOf(a.rootType) - rootOrder.indexOf(b.rootType);
      const byAccount = order(a.account, b.account);
      return r !== 0
        ? r
        : byAccount !== 0
        ? byAccount
        : String(a.party ?? '').localeCompare(String(b.party ?? ''));
    });

    const columns = [
      'openingDebit',
      'openingCredit',
      'debit',
      'credit',
      'closingDebit',
      'closingCredit',
    ] as const;

    const total = (subset: Row[]) =>
      Object.fromEntries(
        columns.map((c) => [c, subset.reduce((acc, r) => acc.add(r[c]), zero())])
      ) as Record<(typeof columns)[number], Money>;

    const toStrings = (t: Record<string, Money>) =>
      Object.fromEntries(Object.entries(t).map(([k, v]) => [k, moneyToString(v)]));

    const totals = total(rows);
    const rootTypeTotals = Object.fromEntries(
      rootOrder
        .filter((rt) => rows.some((r) => r.rootType === rt))
        .map((rt) => [rt, toStrings(total(rows.filter((r) => r.rootType === rt)))])
    );

    // #48: each row shows the account's label (else its name), the key kept.
    const labels = await accountLabels(fyo);
    return {
      fromDate: args.fromDate,
      toDate: args.toDate,
      currency: companyCurrency(fyo),
      source: 'reports/TrialBalance (entry selection, date buckets, account map); exact pesa sums',
      accounts: rows.map((r) => ({
        account: r.account,
        label: labelOf(labels, r.account),
        ...(args.byParty ? { party: r.party ?? null } : {}),
        accountNumber: r.accountNumber,
        rootType: r.rootType,
        parentAccount: r.parentAccount,
        ...toStrings({
          openingDebit: r.openingDebit,
          openingCredit: r.openingCredit,
          debit: r.debit,
          credit: r.credit,
          closingDebit: r.closingDebit,
          closingCredit: r.closingCredit,
        }),
      })),
      rootTypeTotals,
      totals: toStrings(totals),
      balanced:
        totals.debit.eq(totals.credit) &&
        totals.openingDebit.eq(totals.openingCredit) &&
        totals.closingDebit.eq(totals.closingCredit),
    };
  },
};
