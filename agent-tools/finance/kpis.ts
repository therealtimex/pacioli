/**
 * Issue 232 (FP&A phase 1, round 1; plan PLAN-232, lead LEAD-OK-232): the
 * company's key figures, read-only, each with the parts it is made of so an
 * owner or an accountant can check it by hand.
 *
 * - **The window**: `months` whole calendar months (3 unless asked, 1–12)
 *   ending at the last month-end on or before `asOf`.
 * - **Cash** is the cash-flow statement's: the accounts its classification
 *   calls cash (company setting, chart rule, account type), and the same
 *   rows (closing entries left out, an opening entry where the books start
 *   is no movement), so the figures tie to get_cash_flow_statement.
 * - **Burn** (lead L-1), per month, by entry: each entry that moves cash is
 *   read by the accounts on its other side, in the cash-flow statement's
 *   sections (an income or expense account is operating). Per entry and
 *   section, the cash the entry moved; a negative amount is paid out, a
 *   positive one received. An entry on cash accounts only (a transfer
 *   between them) is neither. A revaluation of foreign cash is no cash moved.
 *   - gross burn = everything paid out, in all sections;
 *   - net burn = paid out − received, **financing inflows left out** (new
 *     loans, owners' money), so a raise or a loan never lengthens the
 *     runway; they are given as `financingInflows`.
 *   - each month ties: the cash the entries moved + the revaluation of
 *     cash = the cash accounts' movement (get_cash_flow_statement's netChange
 *     less its openingBalances).
 * - **Runway** = the cash at the window's end ÷ the average monthly net
 *   burn; "notBurning" when that average is 0 or less (never a number), and
 *   "noCash" when it burns with no cash left.
 * - **Operating margin** = operating profit ÷ net revenue. Vietnam (TT133,
 *   TT99): the B02 form's lines 30 ÷ 10. Elsewhere: net revenue is income
 *   less what is under an "Indirect Income" group; operating profit is net
 *   revenue less every expense but income tax (accountType Tax) (lead L-4).
 * - **Working capital** = current assets − current liabilities at the
 *   window's end. Vietnam: B01-DN lines 100 − 310 (TT99), B01b-DNN lines
 *   100 − 410 (TT133). Elsewhere: the accounts under the chart's "Current
 *   Assets" and "Current Liabilities" groups; a chart without them gets
 *   none, by name (lead L-6).
 * - **DSO / DPO** = the trade receivables (payables) at the window's end ÷
 *   the sales (purchases) invoiced in the window, tax included, returns
 *   netted, × the window's days (lead L-2); beside them, the revenue and
 *   cost-of-sales figures to compute the textbook version.
 *
 * pesa throughout; ratios are rounded half away from zero, and the exact
 * quotient is given with them. Nothing is written.
 */
import type { Fyo } from 'fyo';
import type { Money } from 'pesa';
import { DateTime } from 'luxon';
import { closingPack } from 'models/closing/yearEnd';
import { statedFiscalYear } from 'models/fiscalYear';
import { ModelNameEnum } from 'models/types';
import { cashFlowData } from 'reports/statements/cashFlow';
import {
  bookStartOpenings,
  booksStartDate,
  liveRowsUpTo,
  openingEntriesOf,
  opensSpan,
  Span,
  StatementRow,
} from 'reports/statements/ledger';
import { roundHalfAwayFromZero } from 'utils/currency';
import { fieldError } from '../errors';
import { companyCurrency } from '../helpers';
import { moneyToString } from '../money';
import { ToolContext } from '../types';
import {
  add,
  F0,
  Frac,
  fracOf,
  over,
  positive,
  roundFrac,
  roundUnits,
  sub,
  times,
} from './frac';
import { formatUnits } from '../decimal';
import { readStatutoryForm } from '../tools/forms';

export const DEFAULT_MONTHS = 3;
export const MAX_MONTHS = 12;
const REVALUATION = 'Exchange Rate Revaluation';
const SECTIONS = [
  'operating',
  'investing',
  'financing',
  'unclassified',
] as const;
type Section = typeof SECTIONS[number];
const OFFSET_ORDER: Section[] = [
  'investing',
  'unclassified',
  'operating',
  'financing',
];

/** An entry's side settled without cash (232a addendum). */
interface NonCash {
  referenceType: string;
  referenceName: string;
  date: string;
  /** What its other side settled without cash. */
  amount: Money;
  /** Paid out partly without cash, or received partly without cash. */
  kind: 'paidPartlyWithoutCash' | 'receivedPartlyWithoutCash';
  /** Of `amount`, a loan or the owners' (the financing section). */
  financing: Money;
  cashMoved: Money;
}

interface AccountInfo {
  name: string;
  rootType: string | null;
  accountType: string | null;
  parentAccount: string | null;
  isGroup: boolean;
}

const iso = (d: DateTime) => d.toISODate()!;

/** The date of the latest live ledger row (booksStartDate's other end). */
async function lastEntryDate(fyo: Fyo): Promise<string> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['date'],
    filters: { reverted: false },
    orderBy: 'date',
    order: 'desc',
    limit: 1,
  })) as { date: string }[];
  return String(rows[0].date).slice(0, 10);
}

/** The window: `months` whole months ending at the last month-end ≤ asOf. */
export function windowOf(asOf: string, months: number): Span[] {
  const at = DateTime.fromISO(asOf);
  const lastEnd =
    at.day === at.daysInMonth ? at : at.startOf('month').minus({ days: 1 });
  const spans: Span[] = [];
  for (let k = months - 1; k >= 0; k--) {
    const m = lastEnd.minus({ months: k });
    spans.push({
      fromDate: iso(m.startOf('month')),
      toDate: iso(m.endOf('month').startOf('day')),
    });
  }
  return spans;
}

/** A group's name without an account number in front ("4100 - Income"). */
const bare = (name: string) =>
  name
    .replace(/^\s*[\dA-Za-z.]*\d[\dA-Za-z.]*\s*-\s*/, '')
    .trim()
    .toLowerCase();

async function accountsOf(fyo: Fyo): Promise<Map<string, AccountInfo>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'rootType', 'accountType', 'parentAccount', 'isGroup'],
  })) as Record<string, unknown>[];
  return new Map(
    rows.map((r) => [
      String(r.name),
      {
        name: String(r.name),
        rootType: (r.rootType as string) ?? null,
        accountType: (r.accountType as string) ?? null,
        parentAccount: (r.parentAccount as string) ?? null,
        isGroup: !!r.isGroup,
      },
    ])
  );
}

/** Whether `account` is under a group whose bare name is one of `names`. */
function under(
  accounts: Map<string, AccountInfo>,
  account: string,
  names: string[]
): string | null {
  const seen = new Set<string>();
  let at = accounts.get(account)?.parentAccount ?? null;
  while (at && !seen.has(at)) {
    seen.add(at);
    if (names.includes(bare(at))) return at;
    at = accounts.get(at)?.parentAccount ?? null;
  }
  return null;
}

const money = (m: Money) => moneyToString(m);

/** `a ÷ b` rounded half away from zero to `places`, and to 6 places. */
export function ratio(a: Money, b: Money, places: number) {
  const q = a.div(b);
  return {
    rounded: roundHalfAwayFromZero(q, places).round(places),
    exact: roundHalfAwayFromZero(q, 6).round(6),
  };
}

/**
 * Invoices of `schema` posted and dated from..to: their count and their
 * grand total in the company currency, tax included, returns netted (a
 * return's total is negative). Issue 236's supplier timing reads the
 * purchases here too, so the two tools count them alike.
 */
export async function invoicedIn(
  fyo: Fyo,
  schema: string,
  from: string,
  to: string
) {
  const rows = (await fyo.db.getAllRaw(schema, {
    fields: ['name', 'date', 'baseGrandTotal'],
    filters: { submitted: true, cancelled: false },
  })) as Record<string, unknown>[];
  const inside = rows.filter((r) => {
    const d = String(r.date ?? '').slice(0, 10);
    return d >= from && d <= to;
  });
  return {
    count: inside.length,
    total: inside.reduce(
      (a, r) => a.add(fyo.pesa(String(r.baseGrandTotal ?? 0))),
      fyo.pesa(0)
    ),
  };
}

export interface KpiArgs {
  asOf: string;
  months?: number;
  /** Issue 236: add "collecting N days faster frees about N × daily sales". */
  fasterCollectionDays?: number;
}

export async function financeKpis(ctx: ToolContext, args: KpiArgs) {
  const { fyo } = ctx;
  const months = args.months ?? DEFAULT_MONTHS;
  if (!(await statedFiscalYear(fyo))) {
    throw fieldError(
      'asOf',
      'the company has no fiscal year set, so its figures have no year to be read in; set it in the company settings first',
      'BUSINESS_RULE_VIOLATION',
      { sourceCode: 'NO_FISCAL_YEAR' }
    );
  }
  const periods = windowOf(args.asOf, months);
  const from = periods[0].fromDate;
  const to = periods[periods.length - 1].toDate;

  const all = await liveRowsUpTo(fyo, to);
  // From the whole ledger, not the rows up to the window's end: a window
  // wholly before the books holds none (lead, 232a v2).
  const first = await booksStartDate(fyo);
  if (!first || first > from) {
    const whole = first ? periods.filter((p) => p.fromDate >= first).length : 0;
    throw fieldError(
      'months',
      first
        ? first > to
          ? `the books start on ${first}, after the whole window (${from}..${to}): none of its months are in the books; ask for an asOf on or after the end of the books' first whole month`
          : `the books start on ${first}, after the window's first day (${from}), so ${
              whole
                ? `${whole} whole month(s) of the ${months} asked for are in the books: ask for ${whole}`
                : 'no whole month of the window is in the books yet: ask again after the first whole month'
            }`
        : 'the books have no posted entries yet',
      'BUSINESS_RULE_VIOLATION',
      {
        sourceCode: 'TOO_FEW_MONTHS',
        booksStart: first,
        wholeMonths: whole,
        windowStart: from,
        windowEnd: to,
        beforeTheBooks: !!first && first > to,
      }
    );
  }

  // Lead (232a S4-3): a window after the last entry is refused by name,
  // not answered with zeros. (Pacioli's years roll from the stated one,
  // so every date is in a fiscal year once one is stated: NO_FISCAL_YEAR
  // covers the rest.)
  const last = await lastEntryDate(fyo);
  if (last < from) {
    throw fieldError(
      'asOf',
      `the last entry in the books is dated ${last}, before the window's first day (${from}): there is nothing to read in ${from}..${to}; ask for an asOf no later than the month after ${last.slice(
        0,
        7
      )}`,
      'BUSINESS_RULE_VIOLATION',
      { sourceCode: 'AFTER_LAST_ENTRY', lastEntryDate: last, windowStart: from }
    );
  }
  const data = await cashFlowData(fyo, periods);
  const accounts = await accountsOf(fyo);
  const classOf = (a: string) => data.classification.accounts.get(a);
  const cash = new Set(data.cashAccounts);
  const closing = new Set(data.closingEntries.map((c) => c.name));
  const revaluation = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
        fields: ['name'],
        filters: { entryType: REVALUATION },
      })) as { name: string }[]
    ).map((r) => r.name)
  );
  const opening = await openingEntriesOf(fyo);
  const starts = bookStartOpenings(all, opening);
  const isJE = (r: StatementRow) =>
    r.referenceType === ModelNameEnum.JournalEntry;
  const zero = () => fyo.pesa(0);

  const sectionOf = (account: string): Section => {
    const c = classOf(account);
    if (c?.rootType === 'Income' || c?.rootType === 'Expense')
      return 'operating';
    const s = c?.cashFlow?.section;
    return s === 'operating' || s === 'investing' || s === 'financing'
      ? s
      : 'unclassified';
  };

  /* ---------------------------------------------------------- burn */
  const burnMonths = periods.map((p, i) => {
    const inMonth = all.filter(
      (r) =>
        r.date >= p.fromDate &&
        r.date <= p.toDate &&
        !(isJE(r) && closing.has(r.referenceName)) &&
        !opensSpan(r, p, opening, starts)
    );
    const byEntry = new Map<string, StatementRow[]>();
    for (const r of inMonth) {
      const key = `${r.referenceType}\u0000${r.referenceName}`;
      byEntry.set(key, [...(byEntry.get(key) ?? []), r]);
    }
    const paidOut = Object.fromEntries(
      SECTIONS.map((s) => [s, zero()])
    ) as Record<Section, Money>;
    const received = Object.fromEntries(
      SECTIONS.map((s) => [s, zero()])
    ) as Record<Section, Money>;
    let transfers = zero();
    let moved = zero();
    const nonCash: NonCash[] = [];
    let revaluedCash = zero();
    for (const rows of byEntry.values()) {
      const cashRows = rows.filter((r) => cash.has(r.account));
      if (!cashRows.length) continue;
      const net = cashRows.reduce(
        (a, r) => a.add(r.debit.sub(r.credit)),
        zero()
      );
      if (isJE(rows[0]) && revaluation.has(rows[0].referenceName)) {
        revaluedCash = revaluedCash.add(net);
        continue;
      }
      moved = moved.add(net);
      const others = rows.filter((r) => !cash.has(r.account));
      if (!others.length) {
        // On cash accounts only: money moved between them.
        transfers = transfers.add(
          cashRows.reduce(
            (a, r) =>
              a.add(
                r.debit.sub(r.credit).isPositive() ? r.debit.sub(r.credit) : 0
              ),
            zero()
          )
        );
        continue;
      }
      const bySection = Object.fromEntries(
        SECTIONS.map((s) => [s, zero()])
      ) as Record<Section, Money>;
      for (const r of others) {
        const s = sectionOf(r.account);
        bySection[s] = bySection[s].add(r.credit.sub(r.debit));
      }
      // Lead (232a addendum): an entry pays out, or receives, only the
      // cash it moved. What its other side settles without cash (equipment
      // bought partly on a loan, a loan repaid out of a sale's proceeds) is
      // no cash flow: a part, by name. The side that moved no cash is
      // taken off in the order investing, unclassified, operating,
      // financing (an acquisition on a loan is no cash paid for the asset).
      const outflow = !net.isPositive();
      const offset = SECTIONS.reduce(
        (a, s) =>
          outflow
            ? a.add(bySection[s].isPositive() ? bySection[s] : 0)
            : a.add(bySection[s].isNegative() ? bySection[s].neg() : 0),
        zero()
      );
      if (!offset.isZero()) {
        const fin = bySection.financing;
        const financed = outflow
          ? fin.isPositive()
            ? fin
            : zero()
          : fin.isNegative()
          ? fin.neg()
          : zero();
        const entry = rows[0];
        nonCash.push({
          referenceType: entry.referenceType,
          referenceName: entry.referenceName,
          date: entry.date,
          amount: offset,
          kind: outflow ? 'paidPartlyWithoutCash' : 'receivedPartlyWithoutCash',
          financing: financed,
          cashMoved: net,
        });
      }
      let left = offset;
      for (const s of OFFSET_ORDER) {
        const v = bySection[s];
        if (outflow ? v.isPositive() : v.isNegative()) {
          bySection[s] = zero();
          continue;
        }
        const size = v.abs();
        const take = left.gt(size) ? size : left;
        left = left.sub(take);
        bySection[s] = outflow ? v.add(take) : v.sub(take);
      }
      for (const s of SECTIONS) {
        const v = bySection[s];
        if (v.isNegative()) paidOut[s] = paidOut[s].add(v.neg());
        else if (v.isPositive()) received[s] = received[s].add(v);
      }
    }
    const grossBurn = SECTIONS.reduce((a, s) => a.add(paidOut[s]), zero());
    const counted = received.operating
      .add(received.investing)
      .add(received.unclassified);
    const netBurn = grossBurn.sub(counted);
    const statement = data.cashMovement[i];
    return {
      fromDate: p.fromDate,
      toDate: p.toDate,
      grossBurn,
      netBurn,
      paidOut,
      received,
      financingInflows: received.financing,
      transfersBetweenCashAccounts: transfers,
      cashMoved: moved,
      revaluationOfCash: revaluedCash,
      cashAccountsMovement: statement,
      ties: moved.add(revaluedCash).eq(statement),
      nonCash,
    };
  });
  const sum = (f: (m: typeof burnMonths[number]) => Money) =>
    burnMonths.reduce((a, m) => a.add(f(m)), zero());
  const grossTotal = sum((m) => m.grossBurn);
  const netTotal = sum((m) => m.netBurn);
  const averageNetBurn = roundHalfAwayFromZero(netTotal.div(months), 2);
  const closingCash = data.closingCash[periods.length - 1];

  /* -------------------------------------------------------- runway */
  // From the exact average (cash × months ÷ net burn), not the rounded one.
  const lasts = netTotal.isPositive()
    ? ratio(closingCash.mul(months), netTotal, 1)
    : null;
  const runway = !lasts
    ? { status: 'notBurning' as const, months: null, exact: null }
    : closingCash.isPositive()
    ? { status: 'burning' as const, months: lasts.rounded, exact: lasts.exact }
    : { status: 'noCash' as const, months: '0.0', exact: '0.000000' };

  /* ------------------------------------------------ margin, capital */
  const pack = (await closingPack(fyo)).kind;
  const vn = pack === 'TT133' || pack === 'TT99';
  const inWindow = all.filter(
    (r) =>
      r.date >= from &&
      r.date <= to &&
      !(isJE(r) && closing.has(r.referenceName)) &&
      !periods.some((p) => opensSpan(r, p, opening, starts))
  );
  const balanceAt = (account: string, side: 'dc' | 'cd') =>
    all
      .filter((r) => r.account === account && r.date <= to)
      .reduce(
        (a, r) =>
          a.add(side === 'dc' ? r.debit.sub(r.credit) : r.credit.sub(r.debit)),
        zero()
      );

  const margin = vn
    ? await vnMargin(ctx, pack, from, to)
    : chartMargin(fyo, accounts, inWindow);
  const capital = vn
    ? await vnCapital(ctx, pack, to)
    : chartCapital(fyo, accounts, balanceAt);

  /* ------------------------------------------------------- DSO, DPO */
  const days = Math.round(
    DateTime.fromISO(to).diff(DateTime.fromISO(from), 'days').days + 1
  );
  const leaves = [...accounts.values()].filter((a) => !a.isGroup);
  const ofType = (t: string, side: 'dc' | 'cd') =>
    leaves
      .filter((a) => a.accountType === t)
      .map((a) => ({ account: a.name, balance: balanceAt(a.name, side) }))
      .filter((a) => !a.balance.isZero());
  const receivables = ofType('Receivable', 'dc');
  const payables = ofType('Payable', 'cd');
  const total = (xs: { balance: Money }[]) =>
    xs.reduce((a, x) => a.add(x.balance), zero());
  const invoiced = (schema: string) => invoicedIn(fyo, schema, from, to);
  const sales = await invoiced(ModelNameEnum.SalesInvoice);
  const purchases = await invoiced(ModelNameEnum.PurchaseInvoice);
  const receivable = total(receivables);
  const payable = total(payables);
  const daysOf = (balance: Money, flow: Money) =>
    ratio(balance.mul(days), flow, 1);
  const costOfSales = inWindow
    .filter(
      (r) => accounts.get(r.account)?.accountType === 'Cost of Goods Sold'
    )
    .reduce((a, r) => a.add(r.debit.sub(r.credit)), zero());

  /* ------------------------------- DIO and the CCC (issue 236, 4.8) */
  const stockRead = vn
    ? await vnStock(ctx, pack, from, to)
    : chartStock(leaves, balanceAt, costOfSales);
  const cycle = cashCycle({
    days,
    receivable,
    payable,
    sales: sales.total,
    purchases: purchases.total,
    stock: stockRead.stock,
    costOfSales: stockRead.costOfSales,
    revenue: fyo.pesa(margin.revenue),
    fasterCollectionDays: args.fasterCollectionDays,
  });

  return {
    asOf: args.asOf,
    currency: companyCurrency(fyo),
    window: {
      months,
      fromDate: from,
      toDate: to,
      days,
      periods: periods.map((p) => ({ fromDate: p.fromDate, toDate: p.toDate })),
      // Verifier S4-3: entries after the window, none in it, say so.
      entries: new Set(
        inWindow.map((r) => `${r.referenceType}\u0000${r.referenceName}`)
      ).size,
      lastEntryDate: last,
      ...(inWindow.length
        ? {}
        : {
            note: 'nothing is posted in the window, though the books go on after it: every figure here is 0',
          }),
    },
    burn: {
      formula: {
        grossBurn:
          "the cash that left the cash and bank accounts, by the entries that moved it, in every section (operating, investing, financing), read from the accounts on each entry's other side; what an entry's other side settled without cash (equipment bought partly on a loan, a loan repaid out of a sale's proceeds) is no cash flow and is given in nonCash; money moved between cash accounts and the revaluation of foreign cash are not counted",
        netBurn:
          "gross burn − cash received, leaving out financing inflows (new loans, owners' money): a raise or a loan never lengthens the runway. Each month, net burn − financing inflows = the fall in cash (cashMoved, negated)",
      },
      grossBurn: {
        total: money(grossTotal),
        averagePerMonth: money(
          roundHalfAwayFromZero(grossTotal.div(months), 2)
        ),
      },
      netBurn: {
        total: money(netTotal),
        averagePerMonth: money(averageNetBurn),
      },
      financingInflows: money(sum((m) => m.financingInflows)),
      nonCash: money(
        burnMonths.reduce(
          (a, m) => m.nonCash.reduce((b, x) => b.add(x.amount), a),
          zero()
        )
      ),
      months: burnMonths.map((m) => ({
        fromDate: m.fromDate,
        toDate: m.toDate,
        grossBurn: money(m.grossBurn),
        netBurn: money(m.netBurn),
        paidOut: strings(m.paidOut),
        received: strings(m.received),
        financingInflows: money(m.financingInflows),
        transfersBetweenCashAccounts: money(m.transfersBetweenCashAccounts),
        nonCash: m.nonCash.map((x) => ({
          referenceType: x.referenceType,
          referenceName: x.referenceName,
          date: x.date,
          amount: money(x.amount),
          financing: money(x.financing),
          cashMoved: money(x.cashMoved),
          kind: x.kind,
          label: x.financing.isZero()
            ? 'set off within the entry, no cash moved'
            : x.kind === 'paidPartlyWithoutCash'
            ? "bought on a loan or with the owners' money, no cash moved"
            : "a loan or the owners' money repaid out of what came in, no cash moved",
        })),
        cashMoved: money(m.cashMoved),
        revaluationOfCash: money(m.revaluationOfCash),
        cashAccountsMovement: money(m.cashAccountsMovement),
        ties: m.ties,
      })),
    },
    runway: {
      formula:
        'cash at the window\'s end ÷ the average monthly net burn; "notBurning" when that average is 0 or less (the cash is not running down), "noCash" when it burns with no cash left',
      ...runway,
      closingCash: money(closingCash),
      averageNetBurn: money(averageNetBurn),
    },
    operatingMargin: margin,
    workingCapital: capital,
    dso: {
      formula: `trade receivables at ${to} ÷ sales invoiced ${from}..${to} (tax included, returns netted) × ${days} days`,
      ...(sales.total.isPositive()
        ? {
            days: daysOf(receivable, sales.total).rounded,
            exact: daysOf(receivable, sales.total).exact,
          }
        : { days: null, reason: 'NO_SALES' }),
      receivables: money(receivable),
      sales: money(sales.total),
      invoices: sales.count,
      accounts: receivables.map((a) => ({
        account: a.account,
        balance: money(a.balance),
      })),
    },
    dpo: {
      formula: `trade payables at ${to} ÷ purchases invoiced ${from}..${to} (tax included, returns netted) × ${days} days`,
      ...(purchases.total.isPositive()
        ? {
            days: daysOf(payable, purchases.total).rounded,
            exact: daysOf(payable, purchases.total).exact,
          }
        : { days: null, reason: 'NO_PURCHASES' }),
      payables: money(payable),
      purchases: money(purchases.total),
      invoices: purchases.count,
      accounts: payables.map((a) => ({
        account: a.account,
        balance: money(a.balance),
      })),
    },
    textbook: {
      note: "the figures for DSO on revenue and DPO on cost of sales, without tax: revenue is the operating margin's net revenue",
      revenue: margin.revenue,
      costOfSales: money(costOfSales),
    },
    dio: {
      formula: `${stockRead.stockFrom} at ${to} ÷ ${stockRead.costFrom} ${from}..${to} × ${days} days`,
      ...cycle.dio,
      stock: money(stockRead.stock),
      costOfSales: money(stockRead.costOfSales),
      ...(stockRead.accounts ? { accounts: stockRead.accounts } : {}),
    },
    ccc: {
      formula:
        'DSO + DIO − DPO (the invoiced basis: receivables and payables include tax, as dso and dpo), summed from the unrounded figures',
      ...cycle.ccc,
    },
    textbookRatios: {
      note: "receivables and payables include VAT/GST while revenue and cost of sales do not, so DSO here runs above the invoiced dso by about the tax rate; a lender's own ratio may differ for that reason",
      dso: {
        formula: `trade receivables at ${to} ÷ net revenue ${from}..${to} (textbook.revenue) × ${days} days`,
        ...cycle.dsoT,
      },
      dpo: {
        formula: `trade payables at ${to} ÷ cost of sales ${from}..${to} (dio.costOfSales) × ${days} days`,
        ...cycle.dpoT,
      },
      ccc: {
        formula:
          'textbook DSO + DIO − textbook DPO, summed from the unrounded figures',
        ...cycle.cccT,
      },
    },
    dailySales: {
      formula: `sales invoiced ${from}..${to} (tax included, returns netted, as dso.sales) ÷ ${days} days`,
      amount: cycle.dailySales,
    },
    ...(cycle.cashFreed ? { cashFreedIllustration: cycle.cashFreed } : {}),
    basis: {
      cashAccounts: data.cashAccounts,
      chart: vn ? pack : 'chart groups',
      sections:
        "a payment is read by the account it settles: an asset bought on credit and paid later is paid out under its payable's section (operating), not investing; a purchase paid at once is read by the asset (investing)",
      foreignCurrency:
        "every figure is in the company currency; foreign-currency balances are at their book value (run create_draft_revaluation first for today's rates)",
      source:
        'the live ledger as get_cash_flow_statement reads it (closing entries left out, an opening entry where the books start is no movement); Vietnam: the B01 and B02 forms; nothing is written',
    },
  };
}

function strings(r: Record<Section, Money>) {
  return Object.fromEntries(
    SECTIONS.map((s) => [s, moneyToString(r[s])])
  ) as Record<Section, string>;
}

/* -------------------------------------------------------------------- */
/* Operating margin                                                     */
/* -------------------------------------------------------------------- */

function chartMargin(
  fyo: Fyo,
  accounts: Map<string, AccountInfo>,
  rows: StatementRow[]
) {
  const zero = fyo.pesa(0);
  const per = new Map<string, Money>();
  for (const r of rows) {
    const a = accounts.get(r.account);
    if (a?.rootType !== 'Income' && a?.rootType !== 'Expense') continue;
    per.set(r.account, (per.get(r.account) ?? zero).add(r.credit.sub(r.debit)));
  }
  let revenue = zero;
  let indirect = zero;
  let costs = zero;
  let tax = zero;
  const leftOut: { account: string; amount: string; why: string }[] = [];
  for (const [account, cd] of per) {
    const a = accounts.get(account)!;
    if (a.rootType === 'Income') {
      // The standard chart has an "Indirect Income" account; other
      // charts a group of that name.
      const group =
        bare(account) === 'indirect income'
          ? account
          : under(accounts, account, ['indirect income']);
      if (group) {
        indirect = indirect.add(cd);
        leftOut.push({
          account,
          amount: moneyToString(cd),
          why: group === account ? 'other income' : `under ${group}`,
        });
      } else revenue = revenue.add(cd);
    } else if (a.accountType === 'Tax') {
      tax = tax.add(cd.neg());
      leftOut.push({
        account,
        amount: moneyToString(cd.neg()),
        why: 'income tax (account type Tax)',
      });
    } else costs = costs.add(cd.neg());
  }
  const operatingProfit = revenue.sub(costs);
  return {
    method: 'chart',
    formula:
      'operating profit ÷ net revenue; net revenue = income less what is under an "Indirect Income" group; operating profit = net revenue − every expense but income tax (account type Tax)',
    ...(revenue.isPositive()
      ? marginOf(operatingProfit, revenue)
      : { value: null, percent: null, reason: 'NO_REVENUE' }),
    revenue: moneyToString(revenue),
    operatingCosts: moneyToString(costs),
    operatingProfit: moneyToString(operatingProfit),
    leftOut: leftOut.sort((x, y) => x.account.localeCompare(y.account)),
    netProfit: moneyToString(revenue.add(indirect).sub(costs).sub(tax)),
  };
}

function marginOf(profit: Money, revenue: Money) {
  const q = ratio(profit, revenue, 4);
  return {
    value: q.rounded,
    percent: ratio(profit.mul(100), revenue, 2).rounded,
    exact: q.exact,
  };
}

const VN_FORMS = {
  TT133: { b02: 'VN-B02-DNN', b01: 'VN-B01b-DNN', liabilities: '410' },
  TT99: { b02: 'VN-B02-DN', b01: 'VN-B01-DN', liabilities: '310' },
} as const;

async function formLines(
  ctx: ToolContext,
  args: { form: string; asOf?: string; fromDate?: string; toDate?: string }
) {
  const read = await readStatutoryForm(ctx, args);
  const lines = (
    read.out as {
      lines: { code: string; amounts: Record<string, string | null> }[];
    }
  ).lines;
  return (code: string) => {
    const v = lines.find((l) => l.code === code)?.amounts.current;
    return v === null || v === undefined ? null : v;
  };
}

async function vnMargin(
  ctx: ToolContext,
  pack: 'TT133' | 'TT99',
  fromDate: string,
  toDate: string
) {
  const { fyo } = ctx;
  const form = VN_FORMS[pack].b02;
  const line = await formLines(ctx, { form, fromDate, toDate });
  const revenue = fyo.pesa(line('10') ?? '0');
  const profit = fyo.pesa(line('30') ?? '0');
  return {
    method: form,
    formula: `${form} line 30 (lợi nhuận thuần từ hoạt động kinh doanh) ÷ line 10 (doanh thu thuần); by Vietnamese rules line 30 includes financial income and costs (lines 21, 22)`,
    ...(revenue.isPositive()
      ? marginOf(profit, revenue)
      : { value: null, percent: null, reason: 'NO_REVENUE' }),
    revenue: moneyToString(revenue),
    operatingProfit: moneyToString(profit),
  };
}

/* -------------------------------------------------------------------- */
/* Working capital                                                      */
/* -------------------------------------------------------------------- */

function chartCapital(
  fyo: Fyo,
  accounts: Map<string, AccountInfo>,
  balanceAt: (account: string, side: 'dc' | 'cd') => Money
) {
  const zero = fyo.pesa(0);
  const side = (group: string, sign: 'dc' | 'cd') => {
    const list = [...accounts.values()]
      .filter((a) => !a.isGroup && under(accounts, a.name, [group]))
      .map((a) => ({ account: a.name, balance: balanceAt(a.name, sign) }))
      .filter((a) => !a.balance.isZero())
      .sort((x, y) => x.account.localeCompare(y.account));
    return {
      found: [...accounts.values()].some((a) => bare(a.name) === group),
      total: list.reduce((a, x) => a.add(x.balance), zero),
      accounts: list.map((a) => ({
        account: a.account,
        balance: moneyToString(a.balance),
      })),
    };
  };
  const assets = side('current assets', 'dc');
  const liabilities = side('current liabilities', 'cd');
  if (!assets.found || !liabilities.found) {
    return {
      method: 'chart',
      value: null,
      reason: 'NO_CURRENT_GROUPS',
      note: 'the chart has no "Current Assets" and "Current Liabilities" groups (a US nonprofit or HOA chart goes straight to cash, receivables, payables…), so Pacioli can\'t tell what is current; working capital isn\'t given',
      looked: ['Current Assets', 'Current Liabilities'],
    };
  }
  return {
    method: 'chart',
    formula:
      'the accounts under "Current Assets" − those under "Current Liabilities", at the window\'s end',
    value: moneyToString(assets.total.sub(liabilities.total)),
    currentAssets: {
      total: moneyToString(assets.total),
      accounts: assets.accounts,
    },
    currentLiabilities: {
      total: moneyToString(liabilities.total),
      accounts: liabilities.accounts,
    },
  };
}

async function vnCapital(
  ctx: ToolContext,
  pack: 'TT133' | 'TT99',
  asOf: string
) {
  const { fyo } = ctx;
  const f = VN_FORMS[pack];
  const line = await formLines(ctx, { form: f.b01, asOf });
  const assets = fyo.pesa(line('100') ?? '0');
  const liabilities = fyo.pesa(line(f.liabilities) ?? '0');
  return {
    method: f.b01,
    formula: `${f.b01} line 100 (tài sản ngắn hạn) − line ${f.liabilities} (nợ ngắn hạn), at the window's end`,
    value: moneyToString(assets.sub(liabilities)),
    currentAssets: { total: moneyToString(assets) },
    currentLiabilities: { total: moneyToString(liabilities) },
    note: "Pacioli keeps no term on a balance, so every amount is on its short-term line (the form's own note): a long-term loan counts as current here",
  };
}

/* -------------------------------------------------------------------- */
/* DIO and the cash conversion cycle (issue 236, spec 03 4.8)           */
/* -------------------------------------------------------------------- */

interface StockRead {
  stockFrom: string;
  costFrom: string;
  stock: Money;
  costOfSales: Money;
  accounts?: { account: string; balance: string }[];
}

/**
 * Vietnam: B01 line 141, stock before the line 142 write-down provision
 * (net of 151–157 on TT133, of 15x on TT99: only 156 carries the type
 * Stock), and B02 line 11 (632).
 */
async function vnStock(
  ctx: ToolContext,
  pack: 'TT133' | 'TT99',
  fromDate: string,
  toDate: string
): Promise<StockRead> {
  const { fyo } = ctx;
  const f = VN_FORMS[pack];
  const b01 = await formLines(ctx, { form: f.b01, asOf: toDate });
  const b02 = await formLines(ctx, { form: f.b02, fromDate, toDate });
  return {
    stockFrom: `${f.b01} line 141 (hàng tồn kho, before the line 142 provision)`,
    costFrom: `${f.b02} line 11 (giá vốn hàng bán)`,
    stock: fyo.pesa(b01('141') ?? '0'),
    costOfSales: fyo.pesa(b02('11') ?? '0'),
  };
}

/** Elsewhere: the leaf accounts of type Stock, and Cost of Goods Sold. */
function chartStock(
  leaves: AccountInfo[],
  balanceAt: (account: string, side: 'dc' | 'cd') => Money,
  costOfSales: Money
): StockRead {
  const list = leaves
    .filter((a) => a.accountType === 'Stock')
    .map((a) => ({ account: a.name, balance: balanceAt(a.name, 'dc') }))
    .filter((a) => !a.balance.isZero())
    .sort((x, y) => x.account.localeCompare(y.account));
  return {
    stockFrom:
      'the balance of the leaf accounts of type Stock (Stock Received But Not Billed is a liability, never stock)',
    costFrom: 'the movement on the accounts of type Cost of Goods Sold',
    stock: list.reduce((a, x) => a.add(x.balance), costOfSales.mul(0)),
    costOfSales,
    accounts: list.map((a) => ({
      account: a.account,
      balance: moneyToString(a.balance),
    })),
  };
}

type Days = { days: string; exact: string } | { days: null; reason: string };

/** A part × days ÷ a whole, exact; or the reason there is none. */
function daysFigure(f: Frac | string): Days {
  return typeof f === 'string'
    ? { days: null, reason: f }
    : { days: roundFrac(f, 1), exact: roundFrac(f, 6) };
}

function cashCycle(a: {
  days: number;
  receivable: Money;
  payable: Money;
  sales: Money;
  purchases: Money;
  stock: Money;
  costOfSales: Money;
  revenue: Money;
  fasterCollectionDays?: number;
}) {
  const f = (m: Money) => fracOf(moneyToString(m));
  const D = BigInt(a.days);
  const per = (part: Money, whole: Money): Frac =>
    over(times(f(part), D), f(whole));
  const cogs = positive(f(a.costOfSales));
  // A figure, or the reason (as dso and dpo give theirs).
  const dso: Frac | string = a.sales.isPositive()
    ? per(a.receivable, a.sales)
    : 'NO_SALES';
  const dpo: Frac | string = a.purchases.isPositive()
    ? per(a.payable, a.purchases)
    : 'NO_PURCHASES';
  const dio: Frac | string = a.stock.isZero()
    ? F0
    : a.stock.isNegative()
    ? 'NEGATIVE_STOCK'
    : cogs
    ? per(a.stock, a.costOfSales)
    : 'NO_COST_OF_SALES';
  const dsoT: Frac | string = a.revenue.isPositive()
    ? per(a.receivable, a.revenue)
    : 'NO_REVENUE';
  const dpoT: Frac | string = cogs
    ? per(a.payable, a.costOfSales)
    : 'NO_COST_OF_SALES';
  const cycle = (x: Frac | string, y: Frac | string, z: Frac | string) =>
    typeof x === 'string'
      ? x
      : typeof y === 'string'
      ? y
      : typeof z === 'string'
      ? z
      : sub(add(x, y), z);
  const salesF = f(a.sales);
  const money = (x: Frac) => formatUnits(roundUnits(x), 2);
  const N = a.fasterCollectionDays;
  return {
    dio: {
      ...daysFigure(dio),
      ...(a.stock.isZero() ? { reason: 'NO_STOCK' } : {}),
    },
    ccc: daysFigure(cycle(dso, dio, dpo)),
    dsoT: daysFigure(dsoT),
    dpoT: daysFigure(dpoT),
    cccT: daysFigure(cycle(dsoT, dio, dpoT)),
    dailySales: money(over(salesF, fracOf(D))),
    cashFreed:
      N === undefined
        ? null
        : {
            label:
              'an illustration from the average day of the window, not a forecast',
            formula: `collecting ${N} days faster frees about ${N} × daily sales`,
            fasterCollectionDays: N,
            amount: money(times(over(salesF, fracOf(D)), BigInt(N))),
          },
  };
}
