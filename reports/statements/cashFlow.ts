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
 * - A fixed asset's disposal (IAS 7 §16, TT133 B03 codes 05 and 22; r6):
 *   the disposal entry's movements are moved, not changed. Its cost off
 *   the asset account and the accumulated depreciation it takes off leave
 *   their lines, so the depreciation line is the charge alone; with the
 *   gain or loss they make the proceeds, on their own line in investing;
 *   and the gain or loss, which is in the profit, is taken out of
 *   operating as an adjustment. Each period's lines still add up to the
 *   change in cash.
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
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { liveRowsUpTo, Span } from './ledger';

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
  cashAccounts: string[];
  periods: Span[];
  openingCash: Money[];
  closingCash: Money[];
  /** The cash accounts' own rows in each period, debit − credit. */
  cashMovement: Money[];
  netProfit: Money[];
  lines: CashFlowLineData[];
  /** Movements of balance-sheet accounts with no classification. */
  unclassified: { account: string; amounts: Money[] }[];
  exchangeEffect: Money[];
}

const ORDER = new Map(CASH_FLOW_LINES.map((l, i) => [l.key, i]));

/** The figures for each span (oldest or not: each is computed on its own). */
export async function cashFlowData(
  fyo: Fyo,
  periods: Span[]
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

  const zero = () => periods.map(() => fyo.pesa(0));
  const classOf = (account: string) => classification.accounts.get(account);
  const isCash = (account: string) =>
    classOf(account)?.cashFlow?.section === 'cash';

  const openingCash = zero();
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
      if (cash) {
        if (r.date < p.fromDate) openingCash[i] = openingCash[i].add(dc);
        if (r.date <= p.toDate) closingCash[i] = closingCash[i].add(dc);
      }
      if (r.date < p.fromDate || r.date > p.toDate) return;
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

  // Disposals (see the header): moved between lines, the totals unchanged.
  const proceeds = new Map<string, Money[]>();
  const gainLoss = new Map<string, Money[]>();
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
  const names = [...effects.keys()].sort((a, b) => a.localeCompare(b));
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
    ['fixedAssetDisposals', 'investing', proceeds],
    ['disposalGainLoss', 'operating', gainLoss],
  ] as const) {
    const accounts = [...m.keys()].sort((a, b) => a.localeCompare(b));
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
    line.accounts.sort((a, b) => a.account.localeCompare(b.account));
    line.amounts = line.amounts.map((v, i) => v.add(total[i]));
  }
  if (exchangeOnCash.some((v) => !v.isZero())) {
    const line = lineFor('unrealisedExchangeOnCash', 'operating');
    line.amounts = line.amounts.map((v, i) => v.sub(exchangeOnCash[i]));
  }

  const rank = (l: CashFlowLineData) => ORDER.get(l.key) ?? ORDER.size;
  const sorted = [...lines.values()].sort(
    (a, b) => rank(a) - rank(b) || a.key.localeCompare(b.key)
  );

  const cashAccounts = [...classification.accounts.values()]
    .filter((a) => a.cashFlow?.section === 'cash' && !a.isGroup)
    .map((a) => a.account)
    .sort((a, b) => a.localeCompare(b));

  return {
    classification,
    closingEntries,
    revaluationEntries: [...revaluationUsed].sort(),
    cashAccounts,
    periods,
    openingCash,
    closingCash,
    cashMovement,
    netProfit,
    lines: sorted,
    unclassified,
    exchangeEffect: exchangeOnCash,
  };
}
