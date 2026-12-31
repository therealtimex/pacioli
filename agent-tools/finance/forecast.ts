/**
 * Issue 232, FP&A phase 1, round 2: a rolling cash forecast, read-only.
 *
 * `cashForecast(ctx, { asOf, horizon, overdue?, runRate? })` lays out the
 * cash Pacioli already knows will move after `asOf`, in 13 weeks (Monday
 * to Sunday, the first holding asOf) or 12 calendar months (the first
 * being asOf's month):
 * - open receivables and payables as at asOf (from the ledger, with the
 *   allocations dated on or before it: get_party_statement's ageing), each
 *   in the row holding its due date, for what is outstanding, in company
 *   currency at the booked rate; credit and debit notes as negatives;
 * - each future run of an enabled recurring template not run yet: a
 *   sales or purchase invoice for the grand total and at the due date of
 *   the draft it would make (built in memory as the draft tool builds it,
 *   pricing rules and the core's tax rounding included; never saved), a
 *   journal entry for its lines on cash accounts, on the run's date;
 * - non-cash amounts, shown and never in cash: prepaid and deferred
 *   allocations and depreciation, in the row holding each month's end;
 * - with `runRate`, the average cash moved each month over the last whole
 *   months (up to 3) by entries tied to no invoice: journal entries to
 *   cash and the unallocated part of payments; labelled as assumed.
 *
 * Overdue items (due before asOf) are a row of their own, out of the
 * running balance, unless `overdue: "firstPeriod"` puts them in the first
 * row (lead, L-3: the plan's recommendation). The run rate is off unless
 * asked for (L-5). Drafts are listed and counted nowhere. Every answer
 * says what Pacioli cannot know. Nothing is written.
 */
import type { Fyo } from 'fyo';
import type { Money } from 'pesa';
import { DateTime } from 'luxon';
import {
  allocatedTo,
  allocationSchedules,
} from 'models/allocations/allocations';
import { statedFiscalYear } from 'models/fiscalYear';
import {
  cumulativeDepreciation,
  fixedAssets,
  postedDisposals,
} from 'models/fixedAssets/fixedAssets';
import { ModelNameEnum } from 'models/types';
import { cashFlowData } from 'reports/statements/cashFlow';
import { booksStartDate, liveRowsUpTo } from 'reports/statements/ledger';
import { roundHalfAwayFromZero } from 'utils/currency';
import { fieldError } from '../errors';
import { companyCurrency } from '../helpers';
import { dateToISO, moneyToString } from '../money';
import { resolveAccountRef } from '../imports/accounts';
import { taxCalendar } from './taxCalendar';
import type { TaxCalendarArgs } from './taxCalendar';
import {
  invoiceRunPreview,
  lastRuns,
  listTemplates,
  loadTemplate,
  periodsLeftOut,
} from '../recurring/recurring';
import { periodsThrough } from '../recurring/schedule';
import { partyStatement, Side } from '../tools/partyStatement';
import { DelayUsed, OpenInvoice, paymentBehaviour } from './behaviour';
import { ToolContext } from '../types';
import { windowOf } from './kpis';

export type Horizon = '13weeks' | '12months';
export type OverdueMode = 'separate' | 'firstPeriod';

export interface ForecastArgs {
  asOf: string;
  horizon: Horizon;
  overdue?: OverdueMode;
  runRate?: boolean;
  /**
   * Issue 236 (4.10): "dueDate" (the default, today's output byte for
   * byte) or "behaviour": open sales invoices on their expected dates.
   */
  timing?: 'dueDate' | 'behaviour';
  /**
   * Issue 235 (4.6): tax payments from get_tax_calendar's engine at the
   * same asOf; off (the default) is today's output byte for byte.
   */
  tax?: boolean;
  /** The calendar's per-call facts, for that answer only (with tax). */
  taxFacts?: Omit<TaxCalendarArgs, 'asOf' | 'horizon'>;
}

type Source = 'openItems' | 'recurring' | 'runRate' | 'overdue' | 'tax';

/**
 * The fields of get_tax_calendar's answer the forecast reads (typed here:
 * taxCalendar's own answer type is inferred through this file's import
 * cycle).
 */
interface CalendarView {
  currency: string;
  coveredAccounts: string[];
  obligations: Record<string, unknown>[];
  credits: Record<string, unknown>[];
  unknown: Record<string, unknown>[];
  spendable: { notInLayers: { id: string }[] } & Record<string, unknown>;
  choices: unknown;
}
/** A tax line's obligation, as the calendar gives it (4.6). */
interface TaxRef {
  obligation: string;
  kind: string;
  period: unknown;
  basis: string;
  method: string | null;
  rule: string | null;
  /** Asked of the owner, as the amount depends on it. */
  ask?: string[];
}

interface Line {
  source: Source;
  referenceType: string | null;
  referenceName: string | null;
  party: string | null;
  date: string;
  /** The date the cash is expected: the due date, the run's date. */
  expected: string;
  amount: Money;
  note?: string;
  /** Behaviour timing: the invoice's due date and the delay used. */
  behaviour?: { dueDate: string; delay: DelayUsed };
  /** Issue 235: a tax payment's obligation. */
  tax?: TaxRef;
}

interface NonCashLine {
  kind: 'allocation' | 'depreciation';
  referenceType: string;
  referenceName: string;
  monthEnd: string;
  amount: Money;
  account: string;
}

interface Row {
  fromDate: string;
  toDate: string;
  receipts: Line[];
  payments: Line[];
  nonCash: NonCashLine[];
}

const iso = (d: DateTime) => d.toISODate()!;
const parse = (s: string) => DateTime.fromISO(s, { zone: 'utc' });

/** The rows: weeks Monday to Sunday, or calendar months. */
export function rowsOf(
  asOf: string,
  horizon: Horizon
): { fromDate: string; toDate: string }[] {
  const d = parse(asOf);
  if (horizon === '13weeks') {
    const monday = d.minus({ days: d.weekday - 1 });
    return Array.from({ length: 13 }, (_, i) => ({
      fromDate: iso(monday.plus({ weeks: i })),
      toDate: iso(monday.plus({ weeks: i, days: 6 })),
    }));
  }
  const first = d.startOf('month');
  return Array.from({ length: 12 }, (_, i) => ({
    fromDate: iso(first.plus({ months: i })),
    toDate: iso(first.plus({ months: i }).endOf('month')),
  }));
}

/** The month ends after `asOf` up to `to`, oldest first. */
function monthEndsAfter(asOf: string, to: string): string[] {
  const out: string[] = [];
  let m = parse(asOf).endOf('month');
  while (iso(m) <= to) {
    if (iso(m) > asOf) out.push(iso(m));
    m = m.plus({ months: 1 }).endOf('month');
  }
  return out;
}

const previousMonthEnd = (monthEnd: string) =>
  iso(parse(monthEnd).startOf('month').minus({ days: 1 }));

/** The leaf accounts of the side's control type. */
async function controlAccounts(fyo: Fyo, side: Side): Promise<string[]> {
  return (
    (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name'],
      filters: {
        accountType: side === 'receivable' ? 'Receivable' : 'Payable',
        isGroup: false,
      },
    })) as { name: string }[]
  ).map((r) => r.name);
}

interface OpenItems {
  side: Side;
  items: {
    party: string;
    schemaName: string;
    name: string;
    date: string;
    dueDate: string;
    outstanding: Money;
  }[];
  onAccount: Money;
  /** The control accounts' balance as at asOf, on the side's sign. */
  controlBalance: Money;
  /** Control-account amounts with no party. */
  withoutParty: Money;
}

/** Open items on a side as at asOf, and what they tie to. */
async function openItems(
  fyo: Fyo,
  side: Side,
  asOf: string,
  rows: Awaited<ReturnType<typeof liveRowsUpTo>>
): Promise<OpenItems> {
  const zero = fyo.pesa(0);
  const accounts = new Set(await controlAccounts(fyo, side));
  const sign = (debit: Money, credit: Money) =>
    side === 'receivable' ? debit.sub(credit) : credit.sub(debit);
  let controlBalance = zero;
  for (const r of rows)
    if (accounts.has(r.account))
      controlBalance = controlBalance.add(sign(r.debit, r.credit));

  const ledger = accounts.size
    ? ((await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
        fields: ['party', 'debit', 'credit', 'date'],
        filters: { reverted: false, account: ['in', [...accounts]] },
      })) as {
        party: string | null;
        debit: string;
        credit: string;
        date: string;
      }[])
    : [];
  let withoutParty = zero;
  const parties = new Set<string>();
  for (const r of ledger) {
    if (String(r.date).slice(0, 10) > asOf) continue;
    if (r.party) parties.add(r.party);
    else
      withoutParty = withoutParty.add(
        sign(fyo.pesa(r.debit || 0), fyo.pesa(r.credit || 0))
      );
  }

  const items: OpenItems['items'] = [];
  let onAccount = zero;
  for (const party of [...parties].sort()) {
    const st = await partyStatement(fyo, {
      party,
      fromDate: asOf,
      toDate: asOf,
      side,
    });
    onAccount = onAccount.add(st.ageing.onAccount);
    for (const i of st.ageing.items) {
      if (i.bucket === 'onAccount' || i.outstanding.isZero()) continue;
      items.push({
        party,
        schemaName: i.schemaName,
        name: i.name,
        date: i.date,
        dueDate: i.dueDate,
        outstanding: i.outstanding,
      });
    }
  }
  return { side, items, onAccount, controlBalance, withoutParty };
}

/** The forecast. */
export async function cashForecast(ctx: ToolContext, args: ForecastArgs) {
  const { fyo } = ctx;
  const { asOf, horizon } = args;
  const overdueMode: OverdueMode = args.overdue ?? 'separate';
  const zero = fyo.pesa(0);
  if (!(await statedFiscalYear(fyo))) {
    throw fieldError(
      'asOf',
      'the company has no fiscal year set, so its books have no year to be read in; set it in the company settings first',
      'BUSINESS_RULE_VIOLATION',
      { sourceCode: 'NO_FISCAL_YEAR' }
    );
  }
  const spans = rowsOf(asOf, horizon);
  const end = spans[spans.length - 1].toDate;
  const rows: Row[] = spans.map((s) => ({
    ...s,
    receipts: [],
    payments: [],
    nonCash: [],
  }));
  const rowOf = (date: string) =>
    rows.find((r) => r.fromDate <= date && date <= r.toDate) ?? null;
  const currency = companyCurrency(fyo);

  // Cash at asOf: the cash flow statement's closing cash.
  const cash = await cashFlowData(fyo, [{ fromDate: asOf, toDate: asOf }]);
  const openingCash = cash.closingCash[0];
  const cashAccounts = new Set(cash.cashAccounts);

  // Open items.
  const ledgerRows = await liveRowsUpTo(fyo, asOf);
  const overdue: Line[] = [];
  const beyond: Line[] = [];
  const ties = [];
  // Behaviour timing (4.10): each open sales invoice candidate on its
  // expected date (4.5), or with the overdue items when it is later than
  // usual. Credit notes, till sales and payables keep their due dates.
  const behaviourTiming = args.timing === 'behaviour';
  const expected = new Map<string, OpenInvoice>();
  if (behaviourTiming)
    for (const c of (await paymentBehaviour(fyo, { asOf })).customers)
      for (const o of c.open) expected.set(o.name, o);
  for (const side of ['receivable', 'payable'] as Side[]) {
    const open = await openItems(fyo, side, asOf, ledgerRows);
    let listed = zero;
    for (const i of open.items) {
      listed = listed.add(i.outstanding);
      const line: Line = {
        source: 'openItems',
        referenceType: i.schemaName,
        referenceName: i.name,
        party: i.party,
        date: i.date,
        expected: i.dueDate,
        amount: i.outstanding,
      };
      const into = side === 'receivable' ? 'receipts' : 'payments';
      const o =
        side === 'receivable' && i.schemaName === ModelNameEnum.SalesInvoice
          ? expected.get(i.name)
          : undefined;
      if (o) {
        line.behaviour = { dueDate: o.dueDate, delay: o.delay };
        if (o.laterThanUsual || o.expected === null) {
          overdue.push({ ...line, source: 'overdue', note: side });
          continue;
        }
        line.expected = o.expected;
        const row = rowOf(o.expected);
        if (row) row[into].push(line);
        else beyond.push({ ...line, note: side });
        continue;
      }
      if (i.dueDate < asOf) {
        overdue.push({ ...line, source: 'overdue', note: side });
        continue;
      }
      const row = rowOf(i.dueDate);
      if (row) row[into].push(line);
      else beyond.push({ ...line, note: side });
    }
    const accounted = listed.add(open.onAccount).add(open.withoutParty);
    ties.push({
      side,
      openItems: moneyToString(listed),
      onAccount: moneyToString(open.onAccount),
      withoutParty: moneyToString(open.withoutParty),
      controlAccountsBalance: moneyToString(open.controlBalance),
      difference: moneyToString(open.controlBalance.sub(accounted)),
      ties: open.controlBalance.eq(accounted),
    });
  }

  // Issue 235 (4.6): the tax calendar, read once at the same asOf.
  let cal: CalendarView | null = null;
  const covered = new Set<string>();
  if (args.tax) {
    cal = (await taxCalendar(ctx, {
      ...(args.taxFacts ?? {}),
      asOf,
      horizon,
    })) as unknown as CalendarView;
    for (const a of cal.coveredAccounts) covered.add(a);
  }
  const replacedByTaxCalendar: {
    template: string;
    period: string;
    removed: string;
    kept: string;
    whole: boolean;
  }[] = [];

  // Recurring templates.
  const recurring = {
    counted: 0,
    behind: [] as { template: string; period: string }[],
    disabled: [] as string[],
    wouldNotDraft: [] as {
      template: string;
      period: string;
      code: string;
      message: string;
    }[],
    noCash: [] as string[],
  };
  for (const name of await listTemplates(fyo)) {
    const t = await loadTemplate(fyo, name);
    if (!t) continue;
    if (t.disabled) {
      recurring.disabled.push(name);
      continue;
    }
    const done = lastRuns(t);
    const due = periodsThrough(t, end);
    // Issue 308: a person said that these need no document.
    const leftOut = new Set(await periodsLeftOut(fyo, name, due));
    for (const period of due) {
      if (done.has(period) || leftOut.has(period)) continue;
      if (period < asOf) {
        recurring.behind.push({ template: name, period });
        continue;
      }
      if (t.documentType === 'JournalEntry') {
        const lines = (t.body.lines ?? []) as Record<string, unknown>[];
        let net = zero;
        let touches = false;
        for (const l of lines) {
          if (!cashAccounts.has(String(l.account))) continue;
          touches = true;
          net = net
            .add(fyo.pesa(String(l.debit || 0)))
            .sub(fyo.pesa(String(l.credit || 0)));
        }
        if (!touches || net.isZero()) {
          if (!recurring.noCash.includes(name)) recurring.noCash.push(name);
          continue;
        }
        // 4.6: the cash a template pays to accounts the calendar covers
        // is the calendar's: only that cash comes out of recurring.
        if (cal && net.isNegative()) {
          const { coveredDebit, allCovered } = await coveredPart(
            fyo,
            lines,
            cashAccounts,
            covered
          );
          if (coveredDebit.isPositive()) {
            const paid = net.abs();
            const removed = allCovered
              ? paid
              : paid.lt(coveredDebit)
              ? paid
              : coveredDebit;
            const kept = paid.sub(removed);
            replacedByTaxCalendar.push({
              template: name,
              period,
              removed: moneyToString(removed),
              kept: moneyToString(kept),
              whole: kept.isZero(),
            });
            if (kept.isZero()) continue;
            net = kept.neg();
          }
        }
        const row = rowOf(period);
        if (!row) continue;
        const line: Line = {
          source: 'recurring',
          referenceType: 'RecurringTemplate',
          referenceName: name,
          party: null,
          date: period,
          expected: period,
          amount: net.abs(),
        };
        (net.isPositive() ? row.receipts : row.payments).push(line);
        recurring.counted++;
        continue;
      }
      // Verifier (232b S3): priced as its draft will be: the invoice is
      // built in memory as the draft tool builds it, through the core's
      // pricing rules and tax rounding, and never saved.
      let doc;
      try {
        doc = await invoiceRunPreview(fyo, t.documentType, t.body, period);
      } catch (err) {
        const e = err as { code?: string; message?: string };
        recurring.wouldNotDraft.push({
          template: name,
          period,
          code: e.code ?? 'VALIDATION_ERROR',
          message: String(e.message ?? err),
        });
        continue;
      }
      const total = fyo.pesa(String(doc.baseGrandTotal ?? 0));
      const party = (t.body.party as string) ?? null;
      const due = dateToISO(doc.dueDate) ?? period;
      const line: Line = {
        source: 'recurring',
        referenceType: 'RecurringTemplate',
        referenceName: name,
        party,
        date: period,
        expected: due,
        amount: total,
      };
      const row = rowOf(due);
      const into =
        t.documentType === ModelNameEnum.SalesInvoice ? 'receipts' : 'payments';
      if (row) {
        row[into].push(line);
        recurring.counted++;
      } else
        beyond.push({
          ...line,
          note: into === 'receipts' ? 'receivable' : 'payable',
        });
    }
  }

  // Non-cash: allocations and depreciation, by month end.
  const monthEnds = monthEndsAfter(asOf, end);
  for (const s of await allocationSchedules(fyo)) {
    // Issues 282, 283: nothing left to spread.
    if (s.sourceCancelled || s.returns?.stopped) continue;
    for (const me of monthEnds) {
      const amount = allocatedTo(fyo, s, me).sub(
        allocatedTo(fyo, s, previousMonthEnd(me))
      );
      if (amount.isZero()) continue;
      rowOf(me)?.nonCash.push({
        kind: 'allocation',
        referenceType: 'AllocationSchedule',
        referenceName: s.name,
        monthEnd: me,
        amount,
        account: s.targetAccount,
      });
    }
  }
  const disposedOn = new Map(
    (await postedDisposals(fyo, end)).map((d) => [d.asset, d.date])
  );
  for (const a of await fixedAssets(fyo)) {
    const disposed = disposedOn.get(a.name);
    for (const me of monthEnds) {
      if (disposed && disposed <= me) break;
      const amount = cumulativeDepreciation(fyo, a, me).sub(
        cumulativeDepreciation(fyo, a, previousMonthEnd(me))
      );
      if (amount.isZero()) continue;
      rowOf(me)?.nonCash.push({
        kind: 'depreciation',
        referenceType: 'FixedAsset',
        referenceName: a.name,
        monthEnd: me,
        amount,
        account: a.depreciationExpenseAccount,
      });
    }
  }

  // L-5: the run rate, when asked for.
  let runRate = null as null | RunRate;
  if (args.runRate) runRate = await runRateOf(fyo, asOf, horizon, cashAccounts);
  if (runRate && runRate.months.length)
    for (const row of rows) {
      const add = (into: Line[], amount: Money) =>
        !amount.isZero() &&
        into.push({
          source: 'runRate',
          referenceType: null,
          referenceName: null,
          party: null,
          date: row.fromDate,
          expected: row.fromDate,
          amount,
          note: runRate!.label,
        });
      add(row.receipts, runRate.perRow.receipts);
      add(row.payments, runRate.perRow.payments);
    }

  // Issue 235 (4.6): each dated, unpaid tax obligation is a payment in
  // the row holding its date; overdue ones go with the overdue payments,
  // later ones beyond the horizon.
  const undatedTax: {
    obligation: string;
    label: string;
    unpaid: string;
    ask?: string[];
  }[] = [];
  // Issue 391: what the owner has to say about the amount goes with it.
  const askOf = (o: { ask?: unknown }) =>
    o.ask ? { ask: o.ask as string[] } : {};
  // Issue 393: tax in đồng, on books in another currency, is in no row.
  const taxInVnd: {
    obligation: string;
    label: string;
    date: string | null;
    unpaid: string;
    ask?: string[];
  }[] = [];
  // Issue 482: a VAT return to check with nothing to pay on it, in no row.
  const taxToReview = [...(cal?.obligations ?? []), ...(cal?.credits ?? [])]
    .filter((o) => o.toReview && !fyo.pesa(String(o.unpaid)).isPositive())
    .map((o) => ({
      obligation: String(o.id),
      label: String(o.label),
      amount: String(o.amount),
      ...askOf(o),
    }));
  // Issue 410: what stands in two items counts in the one due first.
  const countedIn = (o: Record<string, unknown>) =>
    fyo.pesa(String(o.unpaid)).sub(fyo.pesa(String(o.countedElsewhere ?? '0')));
  if (cal)
    for (const o of cal.obligations) {
      const unpaid = countedIn(o);
      if (!unpaid.isPositive()) continue;
      if (o.currency !== cal.currency) {
        taxInVnd.push({
          obligation: String(o.id),
          label: String(o.label),
          date: (o.date as { used: string | null }).used,
          unpaid: String(o.unpaid),
          ...askOf(o),
        });
        continue;
      }
      const date = o.date as { used: string | null; source?: string };
      if (!date.used) {
        undatedTax.push({
          obligation: String(o.id),
          label: String(o.label),
          unpaid: moneyToString(unpaid),
          ...askOf(o),
        });
        continue;
      }
      const line: Line = {
        source: 'tax',
        referenceType: 'TaxObligation',
        referenceName: String(o.id),
        party: null,
        date: date.used,
        expected: date.used,
        amount: unpaid,
        tax: {
          obligation: String(o.id),
          kind: String(o.kind),
          period: o.period ?? null,
          basis: String(o.basis),
          method: (o.method as string | null) ?? null,
          rule: date.source ?? null,
          ...askOf(o),
        },
      };
      if (date.used < asOf) {
        overdue.push({ ...line, source: 'overdue', note: 'payable' });
        continue;
      }
      const row = rowOf(date.used);
      if (row) row.payments.push(line);
      else beyond.push({ ...line, note: 'payable' });
    }

  // Overdue: own row, or in the first.
  const overdueReceipts = overdue.filter((l) => l.note === 'receivable');
  const overduePayments = overdue.filter((l) => l.note === 'payable');
  const sum = (ls: Line[]) => ls.reduce((a, l) => a.add(l.amount), zero);
  if (overdueMode === 'firstPeriod') {
    rows[0].receipts.push(...overdueReceipts);
    rows[0].payments.push(...overduePayments);
  }

  // Drafts: listed, counted nowhere.
  const drafts = [];
  for (const [schema, amountField] of [
    [ModelNameEnum.SalesInvoice, 'baseGrandTotal'],
    [ModelNameEnum.PurchaseInvoice, 'baseGrandTotal'],
    [ModelNameEnum.Payment, 'amount'],
    [ModelNameEnum.JournalEntry, null],
  ] as const) {
    const fields = ['name', 'date', ...(amountField ? [amountField] : [])];
    for (const d of (await fyo.db.getAllRaw(schema, {
      fields,
      filters: { submitted: false, cancelled: false },
      orderBy: 'name',
      order: 'asc',
    })) as Record<string, unknown>[])
      drafts.push({
        referenceType: schema,
        referenceName: String(d.name),
        date: String(d.date ?? '').slice(0, 10),
        amount: amountField
          ? moneyToString(fyo.pesa(String(d[amountField] || 0)))
          : null,
      });
  }

  // The rows, running.
  let running = openingCash;
  const lineOut = (l: Line) => ({
    source: l.source,
    referenceType: l.referenceType,
    referenceName: l.referenceName,
    party: l.party,
    date: l.date,
    expected: l.expected,
    amount: moneyToString(l.amount),
    ...(l.note && l.source === 'runRate' ? { label: l.note } : {}),
    ...(l.behaviour
      ? { dueDate: l.behaviour.dueDate, delay: l.behaviour.delay }
      : {}),
    ...(l.tax ? { tax: true, ...l.tax } : {}),
  });
  const bySource = (ls: Line[]) => {
    const out: Partial<Record<Source, string>> = {
      openItems: '0',
      recurring: '0',
      runRate: '0',
      overdue: '0',
      // Issue 235: a fifth key only with the tax option.
      ...(cal ? { tax: '0' } : {}),
    };
    for (const s of Object.keys(out) as Source[])
      out[s] = moneyToString(sum(ls.filter((l) => l.source === s)));
    return out;
  };
  const rowsOut = rows.map((r) => {
    const receipts = sum(r.receipts);
    const payments = sum(r.payments);
    const opening = running;
    running = running.add(receipts).sub(payments);
    return {
      fromDate: r.fromDate,
      toDate: r.toDate,
      openingCash: moneyToString(opening),
      receipts: {
        total: moneyToString(receipts),
        bySource: bySource(r.receipts),
        items: r.receipts.map(lineOut),
      },
      payments: {
        total: moneyToString(payments),
        bySource: bySource(r.payments),
        items: r.payments.map(lineOut),
      },
      closingCash: moneyToString(running),
      nonCash: {
        total: moneyToString(r.nonCash.reduce((a, n) => a.add(n.amount), zero)),
        items: r.nonCash.map((n) => ({
          ...n,
          amount: moneyToString(n.amount),
        })),
      },
    };
  });
  const overdueNet = sum(overdueReceipts).sub(sum(overduePayments));
  const closingCash = running;

  // 4.6's consistency check: the tax in the rows, the overdue and beyond
  // the horizon is every dated obligation's unpaid amount.
  const taxBlock = (cal: CalendarView) => {
    const of = (ls: Line[]) =>
      sum(
        ls.filter(
          (l) => !!l.tax && (l.source === 'tax' || l.source === 'overdue')
        )
      );
    // Verifier r3 S2-1: with overdue "firstPeriod" the overdue lines are
    // also in row 1's payments; they count once, as overdue.
    const inRows = rows.reduce(
      (a, r) => a.add(of(r.payments.filter((l) => l.source === 'tax'))),
      zero
    );
    const inOverdue = of(overdue);
    const inBeyond = of(beyond);
    const inBooks = cal.obligations.filter((o) => o.currency === cal.currency);
    const dated = inBooks
      .filter((o) => (o.date as { used: string | null }).used)
      .reduce((a, o) => a.add(countedIn(o)), zero);
    const notInLayers = new Set(cal.spendable.notInLayers.map((x) => x.id));
    const datedOutOfLayers = inBooks
      .filter(
        (o) =>
          (o.date as { used: string | null }).used &&
          notInLayers.has(String(o.id))
      )
      .reduce((a, o) => a.add(countedIn(o)), zero);
    const total = inRows.add(inOverdue).add(inBeyond);
    return {
      source: 'get_tax_calendar, the same asOf',
      check: {
        rows: moneyToString(inRows),
        overdue: moneyToString(inOverdue),
        beyondHorizon: moneyToString(inBeyond),
        total: moneyToString(total),
        datedObligations: moneyToString(dated),
        ofWhichInLayers: moneyToString(dated.sub(datedOutOfLayers)),
        ofWhichNotInLayers: moneyToString(datedOutOfLayers),
        ties: total.eq(dated),
      },
      undated: undatedTax,
      ...(taxToReview.length ? { toReview: taxToReview } : {}),
      ...(taxInVnd.length
        ? {
            inVnd: {
              obligations: taxInVnd,
              note: `This tax is in đồng and the forecast in ${cal.currency}: it is in no row, and the cash shown is before it.`,
            },
          }
        : {}),
      unknown: cal.unknown.map((o) => ({
        obligation: o.id,
        label: o.label,
        fact: o.fact ?? null,
        reason: o.reason ?? null,
      })),
      spendable: cal.spendable,
      choices: cal.choices,
    };
  };

  const booksStart = await booksStartDate(fyo);
  return {
    asOf,
    horizon,
    ...(behaviourTiming ? { timing: 'behaviour' as const } : {}),
    currency,
    window: { fromDate: spans[0].fromDate, toDate: end, booksStart },
    openingCash: moneyToString(openingCash),
    cashAccounts: [...cashAccounts].sort(),
    rows: rowsOut,
    closingCash: moneyToString(closingCash),
    overdue: {
      mode: overdueMode,
      inRunningBalance: overdueMode === 'firstPeriod',
      label:
        overdueMode === 'separate'
          ? 'overdue: date not known (not in the running balance)'
          : 'overdue: assumed settled in the first period',
      receipts: moneyToString(sum(overdueReceipts)),
      payments: moneyToString(sum(overduePayments)),
      items: overdue.map(lineOut),
    },
    closingCashIfOverdueSettledNow: moneyToString(
      overdueMode === 'separate' ? closingCash.add(overdueNet) : closingCash
    ),
    beyondHorizon: {
      receipts: moneyToString(
        sum(beyond.filter((l) => l.note === 'receivable'))
      ),
      payments: moneyToString(sum(beyond.filter((l) => l.note === 'payable'))),
      items: beyond.map(lineOut),
    },
    tiesToOpenItems: ties.every((t) => t.ties),
    ties,
    recurring: cal ? { ...recurring, replacedByTaxCalendar } : recurring,
    ...(cal ? { tax: taxBlock(cal) } : {}),
    runRate: runRate && {
      months: runRate.months,
      receiptsPerMonth: moneyToString(runRate.receiptsPerMonth),
      paymentsPerMonth: moneyToString(runRate.paymentsPerMonth),
      perRow: {
        receipts: moneyToString(runRate.perRow.receipts),
        payments: moneyToString(runRate.perRow.payments),
      },
      parts: {
        journalEntries: {
          receipts: moneyToString(runRate.parts.journalEntries.receipts),
          payments: moneyToString(runRate.parts.journalEntries.payments),
        },
        advances: {
          receipts: moneyToString(runRate.parts.advances.receipts),
          payments: moneyToString(runRate.parts.advances.payments),
        },
      },
      entries: runRate.entries.map((x) => ({
        ...x,
        amount: moneyToString(x.amount),
      })),
      ...(runRate.reason ? { reason: runRate.reason } : {}),
      label: runRate.label,
    },
    drafts,
    cannotKnow: [
      'sales and purchases not yet invoiced or set up as a recurring template',
      cal
        ? "net wages and loan repayments with no recurring template; tax obligations the calendar can't size or date (see tax.unknown and tax.undated)"
        : 'payroll, tax payments and loan repayments with no recurring template',
      ...(cal ? ['tax on sales, purchases and payroll after asOf'] : []),
      'when an overdue customer actually pays, or an overdue supplier is paid',
      'exchange rates after asOf: foreign items are at their booked rate',
      'capital spending not yet invoiced',
      'documents drafted but not posted (listed under drafts, in no row)',
      'payments on account and advances: in the ties, in no row (no due date)',
      'the rest of a credit or debit note with no open invoice to net it against: in the ties (onAccount), in no row (no due date)',
    ],
    assumptions: [
      "opening cash = the cash accounts' balance at the end of asOf (get_cash_flow_statement's)",
      behaviourTiming
        ? "an open sales invoice is received on its expected date: its due date + the customer's usual delay (get_payment_behaviour: the customer's own from 3 invoices with cash, else the company's, else none), never before asOf; one already later than usual goes with the overdue items; credit notes, till sales and every payable are on their due dates; for what is outstanding as at asOf, in company currency at its booked rate"
        : 'an open invoice is paid on its due date, for what is outstanding as at asOf, in company currency at its booked rate',
      'a recurring invoice: the grand total and due date of the draft it would make on its run date (built in memory as the draft tool builds it, pricing rules and tax rounding included, never saved); a run the draft tool would refuse is listed under recurring.wouldNotDraft and counted nowhere; a recurring journal entry: its lines on cash accounts, on its run date',
      'a recurring template behind schedule (a past run not drafted) is listed under recurring.behind and counted nowhere; a disabled one gives none',
      'allocations and depreciation move no cash: shown under nonCash in the row holding each month end',
      overdueMode === 'separate'
        ? 'overdue items (due before asOf) are a row of their own, out of the running balance; closingCashIfOverdueSettledNow counts them'
        : 'overdue items (due before asOf) are assumed settled in the first period',
      runRate
        ? "the run rate: the average cash a month, over the whole months given, of journal entries whose every line besides cash is on an income or expense account and of advances (payments' unallocated part), never capital, loans, transfers between cash accounts or revaluations; the same in every row (weeks: × 12 ÷ 52); runRate.parts and runRate.entries name what it holds"
        : 'no run rate: only what Pacioli holds (ask with runRate: true for the labelled average)',
    ],
  };
}

/** Lead (232b): the run rate's label says what it holds. */
export const RUN_RATE_LABEL =
  "run rate (assumed), of journal entries whose every line besides cash is on an income or expense account and of advances (payments' unallocated part); never capital, loans, transfers between cash accounts or revaluations";

interface RunRate {
  months: { fromDate: string; toDate: string }[];
  receiptsPerMonth: Money;
  paymentsPerMonth: Money;
  perRow: { receipts: Money; payments: Money };
  /** Over the whole months, by part. */
  parts: Record<
    'journalEntries' | 'advances',
    { receipts: Money; payments: Money }
  >;
  /** Every entry counted, by name. */
  entries: {
    referenceType: string;
    referenceName: string;
    date: string;
    part: 'journalEntries' | 'advances';
    side: 'receipts' | 'payments';
    amount: Money;
  }[];
  label: string;
  reason?: string;
}

/** L-5: the average monthly cash moved by entries tied to no invoice. */
async function runRateOf(
  fyo: Fyo,
  asOf: string,
  horizon: Horizon,
  cashAccounts: Set<string>
) {
  const zero = fyo.pesa(0);
  const start = await booksStartDate(fyo);
  let months = windowOf(asOf, 3);
  months = months.filter((m) => !!start && m.fromDate >= start);
  const result: RunRate = {
    months,
    receiptsPerMonth: zero,
    paymentsPerMonth: zero,
    perRow: { receipts: zero, payments: zero },
    parts: {
      journalEntries: { receipts: zero, payments: zero },
      advances: { receipts: zero, payments: zero },
    },
    entries: [],
    label: RUN_RATE_LABEL,
  };
  if (!months.length) {
    result.reason = 'no whole month in the books before asOf';
    return result;
  }
  const from = months[0].fromDate;
  const to = months[months.length - 1].toDate;
  const rows = (await liveRowsUpTo(fyo, to)).filter((r) => r.date >= from);
  // Per entry: its cash rows' net, and whether every other row is on an
  // income or expense account (a transfer, a loan, the owners' money or a
  // revaluation is no run rate); a payment counts for its unallocated part.
  const rootTypes = new Map(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name', 'rootType'],
      })) as { name: string; rootType: string }[]
    ).map((a) => [a.name, a.rootType])
  );
  const byEntry = new Map<
    string,
    {
      type: string;
      name: string;
      date: string;
      cash: Money;
      operating: boolean;
      other: boolean;
    }
  >();
  for (const r of rows) {
    const key = `${r.referenceType}\u0000${r.referenceName}`;
    let e = byEntry.get(key);
    if (!e) {
      e = {
        type: r.referenceType,
        name: r.referenceName,
        date: r.date,
        cash: zero,
        operating: true,
        other: false,
      };
      byEntry.set(key, e);
    }
    if (cashAccounts.has(r.account)) e.cash = e.cash.add(r.debit).sub(r.credit);
    else {
      e.other = true;
      const root = rootTypes.get(r.account);
      if (root !== 'Income' && root !== 'Expense') e.operating = false;
    }
  }
  let receipts = zero;
  let payments = zero;
  const count = (
    e: { type: string; name: string; date: string },
    part: 'journalEntries' | 'advances',
    net: Money
  ) => {
    const side = net.isPositive() ? 'receipts' : 'payments';
    const amount = net.abs();
    if (side === 'receipts') receipts = receipts.add(amount);
    else payments = payments.add(amount);
    result.parts[part][side] = result.parts[part][side].add(amount);
    result.entries.push({
      referenceType: e.type,
      referenceName: e.name,
      date: e.date,
      part,
      side,
      amount,
    });
  };
  for (const e of byEntry.values()) {
    if (e.cash.isZero()) continue;
    if (e.type === ModelNameEnum.JournalEntry) {
      if (e.other && e.operating) count(e, 'journalEntries', e.cash);
    } else if (e.type === ModelNameEnum.Payment) {
      const p = (await fyo.db.get(ModelNameEnum.Payment, e.name)) as Record<
        string,
        unknown
      >;
      const amount = fyo.pesa(String(p.amount || 0));
      const allocated = ((p.for ?? []) as Record<string, unknown>[]).reduce(
        (a, f) => a.add(fyo.pesa(String(f.amount || 0))),
        zero
      );
      const rest = amount
        .sub(fyo.pesa(String(p.roundOff || 0)))
        .sub(allocated);
      if (!rest.isPositive()) continue;
      count(e, 'advances', e.cash.isPositive() ? rest : rest.neg());
    }
  }
  result.entries.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.referenceName.localeCompare(b.referenceName)
  );
  result.label = `${RUN_RATE_LABEL}: the average a month over ${from}..${to}`;
  const n = String(months.length);
  result.receiptsPerMonth = roundHalfAwayFromZero(receipts.div(n), 2);
  result.paymentsPerMonth = roundHalfAwayFromZero(payments.div(n), 2);
  result.perRow =
    horizon === '12months'
      ? { receipts: result.receiptsPerMonth, payments: result.paymentsPerMonth }
      : {
          receipts: roundHalfAwayFromZero(receipts.div(n).mul(12).div(52), 2),
          payments: roundHalfAwayFromZero(payments.div(n).mul(12).div(52), 2),
        };
  return result;
}

/**
 * Issue 235 (4.6): a recurring journal template's debits to accounts the
 * tax calendar covers (resolved as the draft tool resolves them), and
 * whether every line besides cash is one.
 */
async function coveredPart(
  fyo: Fyo,
  lines: Record<string, unknown>[],
  cashAccounts: Set<string>,
  covered: Set<string>
): Promise<{ coveredDebit: Money; allCovered: boolean }> {
  let coveredDebit = fyo.pesa(0);
  let allCovered = true;
  for (const l of lines) {
    if (cashAccounts.has(String(l.account))) continue;
    const r = await resolveAccountRef(fyo, String(l.account ?? ''), undefined, {
      allowDisabled: true,
    });
    const name = r.ok ? r.name : String(l.account);
    if (!covered.has(name)) {
      allCovered = false;
      continue;
    }
    coveredDebit = coveredDebit
      .add(fyo.pesa(String(l.debit || 0)))
      .sub(fyo.pesa(String(l.credit || 0)));
  }
  return { coveredDebit, allCovered };
}
