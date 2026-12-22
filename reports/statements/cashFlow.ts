/**
 * Pacioli (issue #28): the cash flow statement, indirect method, for any
 * number of periods.
 *
 * Every journal entry balances, so over a period the change in cash equals
 * the profit plus, for every other balance-sheet account, its credit − debit
 * movement. Each of those movements lands in exactly one place: the line its
 * account is classified on (models/statements/classification.ts) in
 * operating, investing or financing, or the `unclassified` section. So the
 * sections add up to the change in cash by construction, and the statement
 * also checks it against the cash accounts' own rows.
 *
 * - Net profit is income − expense for the period, the profit and loss's
 *   figure; closing entries (models/statements/closingEntries.ts) are left
 *   out of the whole statement: they move profit to equity and touch no
 *   cash.
 * - Non-cash items: an accumulated depreciation account's movement is the
 *   depreciation charge, added back on its own line; likewise provisions.
 * - Unrealised exchange differences on cash: the rows a revaluation entry
 *   (entryType "Exchange Rate Revaluation") posts on a cash account are in
 *   the profit, but are no cash flow. They are taken out of operating and
 *   shown as the effect of exchange rate changes on cash, so
 *   opening cash + operating + investing + financing + that effect = closing
 *   cash, and closing cash is the balance sheet's cash and bank accounts.
 * - Unrealised exchange differences on other accounts (r92; IAS 7 §28,
 *   VAS 24, ASC 230): the rows a revaluation entry posts on any other
 *   balance-sheet account (a foreign loan, receivable or payable; its
 *   offset on the revaluation account, 4131, nets to zero within the
 *   entry) are in the profit but are no cash flow either. They are moved,
 *   not changed: off the account's own line, so that line shows only the
 *   cash that moved (a loan's financing line what was received or repaid),
 *   onto the `unrealisedExchange` adjustment, per account, which adds the
 *   difference back in operating. An account classified on that line
 *   itself (TT133 413, whose rows net to zero in each revaluation) shows
 *   once.
 * - Realised exchange differences on investing and financing items (#78;
 *   IAS 7 §25–28, VAS 24): a foreign-currency cash flow is recorded at the
 *   rate on the day it is paid. When a journal entry settles a foreign
 *   loan, deposit or other investing or financing account at a rate other
 *   than its book value, the account's line posts the book value and the
 *   difference is in the profit (the entry's generated exchange-difference
 *   line, 515 / 635). Each such line's difference, its transaction-rate
 *   amount less the amount posted (models/baseModels/JournalEntry/
 *   foreignCurrency.ts), is moved, not changed: onto the account's own line,
 *   which then shows the cash paid or received at the day's rate (a EUR
 *   1,000 loan booked at 25,000 and repaid at 26,000: borrowings
 *   −26,000,000), and off operating by the `realisedExchange` adjustment,
 *   per account (+1,000,000, the loss added back). Only when the entry's
 *   lines' differences add up to its generated line, so nothing is moved
 *   from an entry they no longer explain (an import, an older entry).
 *   Operating items (receivables, payables, a foreign accrual) keep their
 *   realised differences in operating, as before.
 * - Realised exchange differences on foreign-currency cash (lead r98;
 *   IAS 7 ¶28, TT133/TT200 line 61): a EUR bank paid out or sold at a rate
 *   other than its book rate posts its book value, and the difference is
 *   in the profit. It comes from the cash balance's own rate, so it is the
 *   effect of exchange rate changes on cash, like a revaluation of cash:
 *   taken out of operating by `realisedExchangeOnCash` and added to the
 *   exchange effect. Same per-line rule and guard as above.
 * - Opening balances (#85; lead r111, r112): an opening entry (entryType
 *   "Opening Entry") where the books start (no live row dated before it:
 *   bookStartOpenings) holds the balances the books start from; it is no
 *   cash flow, wherever it falls. Its other rows (opening capital,
 *   receivables, payables, and any income or expense carried in an opening
 *   made mid-year) are no movement of the period, so they are on no line
 *   and not in the profit. Its rows on cash: on a range's first day
 *   (`rangeStarts`) in the opening cash; anywhere else (later in the first
 *   period, or in a later period, its first day included) `openingBalances`,
 *   the opening balances brought in, in that period. So each period and the
 *   whole range read opening cash + opening balances brought in + net
 *   change = closing cash. Rows dated before the first day are in the
 *   opening anyway. An opening entry dated after earlier rows is read like
 *   any other entry, whatever its date (r112, option B).
 * - A fixed asset's disposal (IAS 7 §16, TT133 B03 codes 05 and 22; r6):
 *   the disposal entry's movements are moved, not changed. Its cost off
 *   the asset account and the accumulated depreciation it takes off leave
 *   their lines, so the depreciation line is the charge alone; with the
 *   gain or loss they make the proceeds, on their own line in investing;
 *   and the gain or loss, which is in the profit, is taken out of
 *   operating as an adjustment. Each period's lines still add up to the
 *   change in cash.
 * - Cash received with a donor restriction for long-lived assets (#90,
 *   lead core2-task r117; ASC 958-230-45, ASC 230-10-45-14 c): a gift to
 *   buy, build or improve them (its restriction marked `longLivedAssets`)
 *   is financing, not operating. Per journal entry (not an opening or a
 *   revaluation): its income rows naming such a restriction (the release
 *   account 4800 left out, whose rows net to zero and bring no cash)
 *   against the cash the entry took in (its cash debits), the smaller of
 *   the two; a refund (a debit on them) against the cash the entry paid
 *   out (its cash credits). Gross, not the entry's net cash (verifier-2
 *   r117): a gift and a salary paid in one entry move the whole gift and
 *   leave the salary in operating. Cash at the day's rate (lead r118,
 *   #78): a refund of EUR 1,000 paid from a EUR bank at 1.15, booked at
 *   1.10, is the 1,150 paid, not the bank's book 1,100, whose 50 is on
 *   the exchange effect (r98). That much is moved, not changed: onto the
 *   `restrictedLongLivedReceipts` line in financing, per income account,
 *   and off operating by the `restrictedLongLivedContributions`
 *   adjustment. A refund moves back the same way. A pledge (a receivable,
 *   no cash in its entry) moves nothing: it stays in the change in net
 *   assets and its receivable's line, as before.
 */
import type { Fyo } from 'fyo';
import {
  ActivitySection,
  CASH_FLOW_LINES,
  Classification,
  lineInfo,
  loadClassification,
} from 'models/statements/classification';
import {
  ClosingEntry,
  closingEntriesOf,
} from 'models/statements/closingEntries';
import { postedDisposals } from 'models/fixedAssets/fixedAssets';
import {
  longLivedRestrictions,
  releaseAccount,
} from 'models/baseModels/DonorRestriction/restrictions';
import { atStoredRate, toBooks } from 'models/baseModels/Invoice/bookRate';
import {
  companyCurrency,
  currencyDecimals,
} from 'models/baseModels/JournalEntry/foreignCurrency';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { roundHalfAwayFromZero } from 'utils/currency';
import {
  bookStartOpenings,
  byChartOrder,
  chartOrderIndex,
  liveRowsUpTo,
  openingEntriesOf,
  opensSpan,
  Span,
} from './ledger';

export const REVALUATION_ENTRY_TYPE = 'Exchange Rate Revaluation';

export interface CashFlowLineData {
  key: string;
  label: string;
  section: ActivitySection;
  kind: 'adjustment' | 'workingCapital' | null;
  /** Per period: the line's cash effect. */
  amounts: Money[];
  accounts: { account: string; amounts: Money[] }[];
}

export interface CashFlowData {
  classification: Classification;
  closingEntries: ClosingEntry[];
  revaluationEntries: string[];
  /** #85: the opening entries counted in a period's opening (cash or brought in). */
  openingEntries: string[];
  /**
   * Lead r111: each opening entry counted, per period: its date, its cash,
   * and whether that cash is in the period's opening cash or its opening
   * balances brought in.
   */
  openingDetails: OpeningDetail[];
  cashAccounts: string[];
  periods: Span[];
  openingCash: Money[];
  /** Lead r111: per period, the cash an opening entry brought in after its first day. */
  openingBalances: Money[];
  closingCash: Money[];
  /** The cash accounts' own rows in each period, debit − credit. */
  cashMovement: Money[];
  netProfit: Money[];
  lines: CashFlowLineData[];
  /** Movements of balance-sheet accounts with no classification. */
  unclassified: { account: string; amounts: Money[] }[];
  exchangeEffect: Money[];
}

export interface OpeningDetail {
  entry: string;
  date: string;
  /** The index in `periods`. */
  period: number;
  cash: Money;
  countedIn: 'openingCash' | 'openingBalances';
}

const ORDER = new Map(CASH_FLOW_LINES.map((l, i) => [l.key, i]));

interface RealisedPart {
  entry: string;
  account: string;
  /** Gain positive (credit − debit sense). */
  amount: Money;
  /** A credit line (cash paid out, a loan taken), not a debit. */
  credit: boolean;
}

/**
 * #78: the exchange difference each journal entry among `entries` realised
 * on the accounts `keep` picks (header: investing and financing items, and
 * from lead r98 cash): per foreign-currency line, its
 * transaction-rate amount, `round(foreign × exchangeRate)` (or its
 * transactionAmount without a rate), less the amount posted; gain
 * positive. An entry counts only when its lines' differences add up to its
 * generated exchange-difference line, as posting made them, or to 0 when it
 * has none (differences that cancel within the entry).
 *
 * The entries read are those with a foreign line on a kept account: any
 * entry with a part to keep has one. An entry whose differences cancel has
 * no generated line (posting adds one only for a non-zero total), so the
 * generated lines can't be the way in (verifier-2 r96, r97 note 1).
 */
async function realisedOn(
  fyo: Fyo,
  entries: Set<string>,
  keep: (account: string) => boolean
): Promise<RealisedPart[]> {
  const foreign = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: ['parent', 'account'],
    filters: { currency: ['!=', ''] },
  })) as { parent: string; account: string }[];
  const names = [
    ...new Set(
      foreign.filter((f) => keep(String(f.account))).map((f) => f.parent)
    ),
  ].filter((n) => entries.has(n));
  type Line = Record<string, unknown>;
  const byEntry = new Map<string, Line[]>();
  for (let i = 0; i < names.length; i += 500) {
    for (const l of (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
      fields: [
        'parent',
        'account',
        'debit',
        'credit',
        'foreignDebit',
        'foreignCredit',
        'exchangeRate',
        'transactionAmount',
        'currency',
        'fxAdjustment',
        'isExchangeDifference',
      ],
      filters: { parent: ['in', names.slice(i, i + 500)] },
    })) as Line[]) {
      const parent = String(l.parent);
      byEntry.set(parent, [...(byEntry.get(parent) ?? []), l]);
    }
  }

  const pesa = (v: unknown) => fyo.pesa(String(v ?? 0));
  const base = currencyDecimals(companyCurrency(fyo));
  const out: RealisedPart[] = [];
  for (const [entry, lines] of byEntry) {
    // At the printed rate, or as an entry saved before issue 276 holds it.
    for (const way of [toBooks, atStoredRate]) {
      let fromGenerated = fyo.pesa(0);
      let sum = fyo.pesa(0);
      const parts: RealisedPart[] = [];
      for (const l of lines) {
        if (l.isExchangeDifference) {
          fromGenerated = fromGenerated.add(pesa(l.credit)).sub(pesa(l.debit));
          continue;
        }
        const fd = Number(l.foreignDebit ?? 0);
        const fc = Number(l.foreignCredit ?? 0);
        if (!l.currency || l.fxAdjustment || fd > 0 === fc > 0) continue;
        const credit = fc > 0;
        const foreign = roundHalfAwayFromZero(
          pesa(credit ? fc : fd),
          currencyDecimals(String(l.currency))
        );
        const rate = Number(l.exchangeRate ?? 0);
        const atRate =
          rate > 0
            ? way(foreign, rate, base)
            : roundHalfAwayFromZero(pesa(l.transactionAmount), base);
        const posted = pesa(credit ? l.credit : l.debit);
        const amount = credit ? atRate.sub(posted) : posted.sub(atRate);
        sum = sum.add(amount);
        const account = String(l.account);
        if (!amount.isZero() && keep(account))
          parts.push({ entry, account, amount, credit });
      }
      if (sum.eq(fromGenerated)) {
        out.push(...parts);
        break;
      }
    }
  }
  return out;
}

/**
 * The figures for each span (oldest or not: each is computed on its own).
 * `rangeStarts`: the indexes of the spans that start a range a reader
 * totals (the main periods' first, a comparison's first); an opening entry
 * on such a span's first day is its opening cash (lead r111).
 */
export async function cashFlowData(
  fyo: Fyo,
  periods: Span[],
  rangeStarts: number[] = [0]
): Promise<CashFlowData> {
  const last = periods.reduce(
    (a, p) => (p.toDate > a ? p.toDate : a),
    periods[0].toDate
  );
  const classification = await loadClassification(fyo);
  const all = await liveRowsUpTo(fyo, last);
  const closingEntries = await closingEntriesOf(fyo, all, classification);
  const closing = new Set(closingEntries.map((c) => c.name));
  const isJE = (r: { referenceType: string }) =>
    r.referenceType === ModelNameEnum.JournalEntry;
  const rows = all.filter((r) => !(isJE(r) && closing.has(r.referenceName)));

  const revaluation = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
        fields: ['name'],
        filters: { entryType: REVALUATION_ENTRY_TYPE },
      })) as { name: string }[]
    ).map((r) => r.name)
  );

  const opening = await openingEntriesOf(fyo);
  const starts = bookStartOpenings(all, opening);
  const firstOfRange = new Set(rangeStarts);
  const openingUsed = new Set<string>();
  const details = new Map<string, OpeningDetail>();

  const zero = () => periods.map(() => fyo.pesa(0));
  const classOf = (account: string) => classification.accounts.get(account);
  const isCash = (account: string) =>
    classOf(account)?.cashFlow?.section === 'cash';

  const openingCash = zero();
  const openingBalances = zero();
  const closingCash = zero();
  const cashMovement = zero();
  const netProfit = zero();
  const exchangeOnCash = zero();
  const effects = new Map<string, Money[]>();
  /** r92: revaluation differences on non-cash accounts, per account. */
  const unrealised = new Map<string, Money[]>();
  const revaluationUsed = new Set<string>();

  for (const r of rows) {
    const c = classOf(r.account);
    const dc = r.debit.sub(r.credit);
    const cd = r.credit.sub(r.debit);
    const cash = isCash(r.account);
    periods.forEach((p, i) => {
      // #85 (see the header): an opening entry where the books start opens
      // the period it falls in.
      const opens = opensSpan(r, p, opening, starts);
      const asStart = opens && r.date === p.fromDate && firstOfRange.has(i);
      if (opens) {
        openingUsed.add(r.referenceName);
        const key = `${i}\u0000${r.referenceName}`;
        let d = details.get(key);
        if (!d) {
          d = {
            entry: r.referenceName,
            date: r.date,
            period: i,
            cash: fyo.pesa(0),
            countedIn: asStart ? 'openingCash' : 'openingBalances',
          };
          details.set(key, d);
        }
        if (cash) d.cash = d.cash.add(dc);
      }
      if (cash) {
        if (r.date < p.fromDate || asStart)
          openingCash[i] = openingCash[i].add(dc);
        else if (opens) openingBalances[i] = openingBalances[i].add(dc);
        if (r.date <= p.toDate) closingCash[i] = closingCash[i].add(dc);
      }
      if (r.date < p.fromDate || r.date > p.toDate || opens) return;
      if (cash) {
        cashMovement[i] = cashMovement[i].add(dc);
        if (isJE(r) && revaluation.has(r.referenceName)) {
          exchangeOnCash[i] = exchangeOnCash[i].add(dc);
          revaluationUsed.add(r.referenceName);
        }
        return;
      }
      if (c?.rootType === 'Income' || c?.rootType === 'Expense') {
        netProfit[i] = netProfit[i].add(cd);
        return;
      }
      if (isJE(r) && revaluation.has(r.referenceName)) {
        // r92: unrealised, so not on the account's own line (the header).
        let u = unrealised.get(r.account);
        if (!u) unrealised.set(r.account, (u = zero()));
        u[i] = u[i].add(cd);
        if (!cd.isZero()) revaluationUsed.add(r.referenceName);
        return;
      }
      let e = effects.get(r.account);
      if (!e) effects.set(r.account, (e = zero()));
      e[i] = e[i].add(cd);
    });
  }

  const into = (
    m: Map<string, Money[]>,
    account: string,
    i: number,
    v: Money
  ) => {
    let a = m.get(account);
    if (!a) m.set(account, (a = zero()));
    a[i] = a[i].add(v);
  };

  // #78 (see the header): a realised difference on an investing or
  // financing item, moved onto its line and off operating.
  const realised = new Map<string, Money[]>();
  const entryDate = new Map<string, string>();
  for (const r of rows) {
    if (isJE(r) && !revaluation.has(r.referenceName))
      entryDate.set(r.referenceName, r.date);
  }
  const onItem = (account: string) => {
    const section = classOf(account)?.cashFlow?.section;
    return section === 'investing' || section === 'financing';
  };
  // Lead r98 (see the header): cash's own realised difference, out of
  // operating and onto the exchange effect.
  const realisedOnCash = zero();
  const realisedParts = await realisedOn(
    fyo,
    new Set(entryDate.keys()),
    (account) => onItem(account) || isCash(account)
  );
  for (const part of realisedParts) {
    const date = entryDate.get(part.entry)!;
    const cash = isCash(part.account);
    periods.forEach((p, i) => {
      if (date < p.fromDate || date > p.toDate) return;
      // #85: an opening entry that opens the period moves nothing in it.
      if (
        opensSpan(
          {
            date,
            referenceType: ModelNameEnum.JournalEntry,
            referenceName: part.entry,
          },
          p,
          opening,
          starts
        )
      )
        return;
      if (cash) {
        realisedOnCash[i] = realisedOnCash[i].add(part.amount);
        return;
      }
      into(effects, part.account, i, part.amount);
      into(realised, part.account, i, part.amount.neg());
    });
  }

  // Disposals (see the header): moved between lines, the totals unchanged.
  const proceeds = new Map<string, Money[]>();
  const gainLoss = new Map<string, Money[]>();
  for (const d of await postedDisposals(fyo, last)) {
    if (closing.has(d.entry)) continue;
    periods.forEach((p, i) => {
      if (d.date < p.fromDate || d.date > p.toDate) return;
      into(effects, d.accumulatedDepreciationAccount, i, d.accumulatedRemoved);
      into(effects, d.assetAccount, i, d.cost.neg());
      into(proceeds, d.assetAccount, i, d.cost);
      into(
        proceeds,
        d.accumulatedDepreciationAccount,
        i,
        d.accumulatedRemoved.neg()
      );
      for (const g of d.gainAccounts) {
        into(proceeds, g.account, i, g.amount);
        into(gainLoss, g.account, i, g.amount.neg());
      }
    });
  }

  // #90 r117 (see the header): cash received for long-lived assets, moved
  // off operating and onto financing.
  const longLivedReceipts = new Map<string, Money[]>();
  const longLivedAdjustment = new Map<string, Money[]>();
  const longLived = await longLivedRestrictions(fyo);
  if (longLived.size) {
    const release = await releaseAccount(fyo);
    const entries = new Map<
      string,
      {
        date: string;
        cashIn: Money;
        cashOut: Money;
        restricted: Map<string, Money>;
      }
    >();
    for (const r of rows) {
      if (!isJE(r) || revaluation.has(r.referenceName)) continue;
      let e = entries.get(r.referenceName);
      if (!e)
        entries.set(
          r.referenceName,
          (e = {
            date: r.date,
            cashIn: fyo.pesa(0),
            cashOut: fyo.pesa(0),
            restricted: new Map(),
          })
        );
      if (isCash(r.account)) {
        e.cashIn = e.cashIn.add(r.debit);
        e.cashOut = e.cashOut.add(r.credit);
      } else if (
        r.donorRestriction &&
        longLived.has(r.donorRestriction) &&
        classOf(r.account)?.rootType === 'Income' &&
        r.account !== release
      )
        e.restricted.set(
          r.account,
          (e.restricted.get(r.account) ?? fyo.pesa(0)).add(
            r.credit.sub(r.debit)
          )
        );
    }
    // Lead r118 (#78): cash at the day's rate, as the cash flow reads it: a
    // EUR bank paying a refund out posts its book value, and its own
    // realised difference goes to the exchange effect (r98).
    for (const part of realisedParts) {
      const e = entries.get(part.entry);
      if (!e || !isCash(part.account)) continue;
      if (part.credit) e.cashOut = e.cashOut.add(part.amount);
      else e.cashIn = e.cashIn.sub(part.amount);
    }
    const sameSign = (a: Money, b: Money) =>
      !a.isZero() && !b.isZero() && a.isPositive() === b.isPositive();
    for (const [entry, e] of entries) {
      const restricted = [...e.restricted.values()].reduce(
        (a, v) => a.add(v),
        fyo.pesa(0)
      );
      // The cash received for it (paid back, for a refund): no more than
      // either.
      const cash = restricted.isPositive() ? e.cashIn : e.cashOut.neg();
      if (!sameSign(restricted, cash)) continue;
      let left = restricted.abs().lte(cash.abs()) ? restricted : cash;
      const parts: [string, Money][] = [];
      for (const account of [...e.restricted.keys()].sort()) {
        const v = e.restricted.get(account)!;
        if (!sameSign(v, left)) continue;
        const take = v.abs().lte(left.abs()) ? v : left;
        parts.push([account, take]);
        left = left.sub(take);
      }
      periods.forEach((p, i) => {
        if (e.date < p.fromDate || e.date > p.toDate) return;
        // #85: an opening entry that opens the period moves nothing in it.
        if (
          opensSpan(
            {
              date: e.date,
              referenceType: ModelNameEnum.JournalEntry,
              referenceName: entry,
            },
            p,
            opening,
            starts
          )
        )
          return;
        for (const [account, v] of parts) {
          into(longLivedReceipts, account, i, v);
          into(longLivedAdjustment, account, i, v.neg());
        }
      });
    }
  }

  // Lines from the accounts' classification.
  const lines = new Map<string, CashFlowLineData>();
  const lineFor = (key: string, section: ActivitySection) => {
    const id = `${section}:${key}`;
    let l = lines.get(id);
    if (!l) {
      const info = lineInfo(key);
      const known = info && info.section === section;
      l = {
        key,
        label: known ? info.label : key,
        section,
        kind:
          section === 'operating'
            ? known
              ? info.kind ?? 'workingCapital'
              : 'workingCapital'
            : null,
        amounts: zero(),
        accounts: [],
      };
      lines.set(id, l);
    }
    return l;
  };
  const unclassified: CashFlowData['unclassified'] = [];
  // #89 S4-2 (r117): accounts in the chart's order, as the statements.
  const order = byChartOrder(await chartOrderIndex(fyo));
  const names = [...effects.keys()].sort(order);
  for (const account of names) {
    const amounts = effects.get(account)!;
    if (amounts.every((a) => a.isZero())) continue;
    const cls = classOf(account)?.cashFlow;
    if (!cls || cls.section === 'cash') {
      unclassified.push({ account, amounts });
      continue;
    }
    const line = lineFor(cls.line ?? 'other', cls.section);
    line.accounts.push({ account, amounts });
    line.amounts = line.amounts.map((v, i) => v.add(amounts[i]));
  }
  for (const [key, section, m] of [
    ['unrealisedExchange', 'operating', unrealised],
    ['realisedExchange', 'operating', realised],
    ['fixedAssetDisposals', 'investing', proceeds],
    ['disposalGainLoss', 'operating', gainLoss],
    ['restrictedLongLivedContributions', 'operating', longLivedAdjustment],
    ['restrictedLongLivedReceipts', 'financing', longLivedReceipts],
  ] as const) {
    const accounts = [...m.keys()].sort(order);
    const total = zero();
    for (const account of accounts) {
      m.get(account)!.forEach((v, i) => (total[i] = total[i].add(v)));
    }
    // r92: a line whose accounts net to zero still shows them (a loan's
    // loss and a receivable's equal gain), or their movements land nowhere.
    if (accounts.every((a) => m.get(a)!.every((v) => v.isZero()))) continue;
    const line = lineFor(key, section);
    for (const account of accounts) {
      const amounts = m.get(account)!;
      if (amounts.every((a) => a.isZero())) continue;
      // An account classified on this line itself shows once (r92).
      const own = line.accounts.find((a) => a.account === account);
      if (own) own.amounts = own.amounts.map((v, i) => v.add(amounts[i]));
      else line.accounts.push({ account, amounts });
    }
    line.accounts.sort((a, b) => order(a.account, b.account));
    line.amounts = line.amounts.map((v, i) => v.add(total[i]));
  }
  if (exchangeOnCash.some((v) => !v.isZero())) {
    const line = lineFor('unrealisedExchangeOnCash', 'operating');
    line.amounts = line.amounts.map((v, i) => v.sub(exchangeOnCash[i]));
  }
  if (realisedOnCash.some((v) => !v.isZero())) {
    const line = lineFor('realisedExchangeOnCash', 'operating');
    line.amounts = line.amounts.map((v, i) => v.sub(realisedOnCash[i]));
  }

  const rank = (l: CashFlowLineData) => ORDER.get(l.key) ?? ORDER.size;
  const sorted = [...lines.values()].sort(
    (a, b) => rank(a) - rank(b) || a.key.localeCompare(b.key)
  );

  const cashAccounts = [...classification.accounts.values()]
    .filter((a) => a.cashFlow?.section === 'cash' && !a.isGroup)
    .map((a) => a.account)
    .sort(order);

  return {
    classification,
    closingEntries,
    revaluationEntries: [...revaluationUsed].sort(),
    openingEntries: [...openingUsed].sort(),
    openingDetails: [...details.values()].sort(
      (a, b) =>
        a.period - b.period ||
        a.date.localeCompare(b.date) ||
        a.entry.localeCompare(b.entry)
    ),
    cashAccounts,
    periods,
    openingCash,
    openingBalances,
    closingCash,
    cashMovement,
    netProfit,
    lines: sorted,
    unclassified,
    exchangeEffect: exchangeOnCash.map((v, i) => v.add(realisedOnCash[i])),
  };
}
