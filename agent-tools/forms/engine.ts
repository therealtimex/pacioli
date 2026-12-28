/**
 * Pacioli (#32): the statutory form engine.
 *
 * Evaluates a form definition (regional/forms/types.ts) for its columns.
 * It never reads the ledger its own way: account lines take their figures
 * from get_trial_balance (live rows only, company currency, dates both ends
 * inclusive; by party where a term asks; without closing entries for a
 * period form that says so), statement lines from the statement tools'
 * results, formula lines from other lines. Every line shows the accounts
 * (and parties) or the statement figure it was built from.
 *
 * Columns:
 * - position form (asOf): `current` = at asOf; `opening` = at the day
 *   before the fiscal year that contains asOf starts (the previous year's
 *   closing, "Số đầu năm"), with the opening entries that start the books
 *   on the year's first day (core2 r124: a company brought onto Pacioli
 *   opens on that day); `comparative` = the same date a year earlier;
 * - period form (fromDate..toDate): `current` = the period; `comparative` =
 *   the same dates a year earlier ("Năm trước");
 * - #110 (core2 r135), an interim form (Circular 99's B01a/B02a/B03a-DN):
 *   fromDate..toDate is a quarter of the fiscal year or its first half
 *   (agent-tools/forms/interim.ts), whatever the kind; a position form is
 *   at toDate. `ytd` = the fiscal year's first day to toDate,
 *   `ytdComparative` = the same dates a year earlier.
 */
import { Money } from 'pesa';
import {
  LOANS_MADE_CODE,
  LOANS_MADE_HOW,
  MOVEMENT_COLUMNS,
} from 'regional/forms/types';
import type {
  AccountTerm,
  CashFlowTerm,
  FormCheck,
  FormColumn,
  FormDefinition,
  FormLine,
  StatementName,
} from 'regional/forms/types';
import { AgentToolError, fieldError } from '../errors';
import { companyCurrency } from '../helpers';
import { addDays, moneyToString } from '../money';
import {
  CashFlowBody,
  CashFlowLine,
  getCashFlowStatementTool,
  getChangesInEquityTool,
} from '../tools/cashFlowEquity';
import {
  comparisonRange,
  getBalanceSheetTool,
  getProfitAndLossTool,
} from '../tools/statements';
import { getGstr3bFigures } from 'reports/in/gstReturns';
import { getTrialBalance } from '../tools/trialBalance';
import {
  booksStartDate,
  bookStartOpeningRowsOn,
  moveBookStartOpening,
} from 'reports/statements/ledger';
import { accountLabels, labelOf } from 'models/baseModels/Account/accountLabel';
import { microStatementsFiling } from '../micro';
import { ToolContext } from '../types';
import {
  interestCodes,
  NO_INTEREST,
  ownDifferences,
  withInterest,
  withoutTick,
} from './interest';
import { cashLines, INSIDE_A_TOTAL, UNPLACED_WORDS } from './cashLines';
import type { CashLineMove, CashPart } from './cashLines';
import { fiscalYearOf, previousFiscalYear } from './fiscalYear';
import {
  CASH_TRANSLATION_LABEL,
  TRANSLATION_DIFFERENCE_LABEL,
  TRANSLATION_DIFFERENCE_LINE,
} from './translate';
import type { Translator } from './translate';
import { readsByNumber, withoutNumber } from './withoutNumber';
import {
  INDETERMINATE_WORDS,
  INTERIM_READINGS,
} from 'regional/forms/vnTT99Interim';
import {
  InterimPeriod,
  interimPeriodOf,
  notAnInterimPeriod,
  periodLabel,
  companyFill,
  readingsFor,
} from './interim';
import {
  ChartAccount,
  Coverage,
  coverageOf,
  accountLineages,
  formAccountNumbers,
  loansMadeAccounts,
  missedUnderRead,
  parseFormula,
  termReads,
  termTakes,
  validateDefinition,
} from './validate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

export interface ColumnSpan {
  key: FormColumn;
  /** The trial balance's dates: a position column has fromDate = toDate. */
  fromDate: string;
  toDate: string;
}

export type FormArgs = { asOf: string } | { fromDate: string; toDate: string };

const yearEarlier = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  const target = new Date(Date.UTC(y - 1, m - 1, 1));
  const last = new Date(Date.UTC(y - 1, m, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  // Keep a month end a month end (29 Feb → 28 Feb).
  if (d === new Date(Date.UTC(y, m, 0)).getUTCDate()) target.setUTCDate(last);
  return target.toISOString().slice(0, 10);
};

/**
 * #110 (core2 r135): an interim form's period, or null for any other form;
 * any other period is refused.
 */
export async function interimOf(
  ctx: ToolContext,
  def: FormDefinition,
  args: FormArgs
): Promise<InterimPeriod | null> {
  if (!def.interim) return null;
  if (!('fromDate' in args)) {
    throw fieldError(
      'fromDate',
      `${def.id} is an interim statement, for a quarter or the first half of the fiscal year: give fromDate and toDate`
    );
  }
  const p = await interimPeriodOf(ctx.fyo, args.fromDate, args.toDate);
  if (p) return p;
  const no = await notAnInterimPeriod(ctx.fyo, def, args.fromDate, args.toDate);
  throw new AgentToolError('BUSINESS_RULE_VIOLATION', no.message, {
    field: 'fromDate',
    reason: 'NOT_AN_INTERIM_PERIOD',
    form: def.id,
    periods: no.periods,
  });
}

export async function columnSpans(
  ctx: ToolContext,
  def: FormDefinition,
  args: FormArgs,
  interim: InterimPeriod | null = null
): Promise<ColumnSpan[]> {
  // #110 (core2 r135): an interim position form is at the period's end.
  if (interim && def.kind === 'position') args = { asOf: interim.toDate };
  if (def.kind === 'position') {
    if (!('asOf' in args)) {
      throw fieldError('asOf', `${def.id} is a statement at a date: give asOf`);
    }
    const at = (key: FormColumn, date: string): ColumnSpan => ({
      key,
      fromDate: date,
      toDate: date,
    });
    const out: ColumnSpan[] = [];
    for (const c of def.columns) {
      if (c === 'current') out.push(at(c, args.asOf));
      if (c === 'opening') {
        out.push(
          // core2 r137: the stated year's start, whatever its length.
          at(c, addDays((await fiscalYearOf(ctx.fyo, args.asOf)).start, -1))
        );
      }
      if (c === 'comparative') out.push(at(c, yearEarlier(args.asOf)));
    }
    return out;
  }

  if (!('fromDate' in args)) {
    throw fieldError(
      'fromDate',
      `${def.id} is for a period: give fromDate and toDate`
    );
  }
  if (args.toDate < args.fromDate) {
    throw fieldError(
      'toDate',
      `must be on or after fromDate (${args.fromDate})`
    );
  }
  const out: ColumnSpan[] = [];
  // #110 (core2 r135): the first half's statement, one pair of columns or
  // both (Q-110-5, INTERIM_READINGS), when the form has both.
  const onePair =
    interim?.kind === 'half' &&
    INTERIM_READINGS.halfYearColumns === 'one' &&
    def.columns.includes('current');
  const ytdFrom = interim?.fiscalYearStart ?? args.fromDate;
  // core2 r137 (Q-110-11): an interim period's columns a year earlier stop
  // before this fiscal year starts (a first year over 12 months would
  // otherwise compare with itself); a column with no days left is dropped.
  const yearEarlierSpan = (
    key: FormColumn,
    fromDate: string,
    toDate: string
  ): ColumnSpan | null => {
    const cmp = comparisonRange(fromDate, toDate, 'previousYear');
    if (!interim) return { key, ...cmp };
    const last = addDays(interim.fiscalYearStart, -1);
    if (cmp.fromDate > last) return null;
    return {
      key,
      fromDate: cmp.fromDate,
      toDate: cmp.toDate < last ? cmp.toDate : last,
    };
  };
  for (const c of def.columns) {
    if (c === 'ytd' && !onePair) {
      out.push({ key: c, fromDate: ytdFrom, toDate: args.toDate });
    }
    if (c === 'ytdComparative' && !onePair) {
      const span = yearEarlierSpan(c, ytdFrom, args.toDate);
      if (span) out.push(span);
    }
    if (c === 'current') out.push({ key: c, ...args });
    // #108: a movement table's columns are all the period.
    if (MOVEMENT_COLUMNS.includes(c)) out.push({ key: c, ...args });
    if (c === 'comparative') {
      // core2 r137: a whole fiscal year compares with the one before,
      // whatever their lengths (a 15-month first year, or the year after).
      const fy = await fiscalYearOf(ctx.fyo, args.fromDate);
      if (!interim && args.fromDate === fy.start && args.toDate === fy.end) {
        const before = await previousFiscalYear(ctx.fyo, fy);
        out.push({ key: c, fromDate: before.start, toDate: before.end });
        continue;
      }
      if (interim) {
        const span = yearEarlierSpan(c, args.fromDate, args.toDate);
        if (span) out.push(span);
        continue;
      }
      const cmp = comparisonRange(args.fromDate, args.toDate, 'previousYear');
      if (cmp.toDate >= args.fromDate) {
        throw fieldError(
          'toDate',
          `${def.id} compares with the same dates a year earlier: the period can be at most a year`
        );
      }
      out.push({ key: c, ...cmp });
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */

export interface TbRow {
  account: string;
  /** #48: the account's label, else its name. */
  label?: string;
  party?: string | null;
  accountNumber: string | null;
  rootType: string;
  openingDebit: string;
  openingCredit: string;
  debit: string;
  credit: string;
  closingDebit: string;
  closingCredit: string;
}

function rowValue(
  ctx: ToolContext,
  row: TbRow,
  term: AccountTerm,
  column: FormColumn
): Money {
  const p = (v: string) => ctx.fyo.pesa(v);
  let v: Money;
  if (term.measure === 'byColumn') {
    // #108: the column says which figure; the nature makes it positive.
    const credit = term.nature === 'credit';
    if (column === 'increase') return p(credit ? row.credit : row.debit);
    if (column === 'decrease') return p(credit ? row.debit : row.credit);
    const balance =
      column === 'periodOpening' || column === 'opening'
        ? p(row.openingDebit).sub(row.openingCredit)
        : p(row.closingDebit).sub(row.closingCredit);
    return credit ? balance.neg() : balance;
  }
  switch (term.measure) {
    case 'balance':
      v = p(row.closingDebit).sub(row.closingCredit);
      break;
    case 'openingBalance':
      v = p(row.openingDebit).sub(row.openingCredit);
      break;
    case 'movement':
      v = p(row.debit).sub(row.credit);
      break;
    case 'debitMovement':
      return p(row.debit);
    case 'creditMovement':
      return p(row.credit);
  }
  if (term.side === 'debit') return v.isPositive() ? v : ctx.fyo.pesa(0);
  if (term.side === 'credit') return v.isNegative() ? v.neg() : ctx.fyo.pesa(0);
  return v;
}

/** A dotted path with [key=value] selectors into a tool result. */
export function pick(value: Any, path: string): Any {
  let cur = value;
  for (const part of path.match(/[^.[\]]+|\[[^\]]+\]/g) ?? []) {
    if (cur === undefined || cur === null) return undefined;
    const sel = /^\[([^=\]]+)=([^\]]*)\]$/.exec(part);
    if (sel) {
      cur = Array.isArray(cur)
        ? cur.find((x) => String(x?.[sel[1]]) === sel[2])
        : undefined;
    } else {
      cur = cur[part];
    }
  }
  return cur;
}

/**
 * #108: a `cashFlow` term's figure from a get_cash_flow_statement result
 * (its totals over the column's period), with the parts it took: per line
 * and account (the account's code from `codeOf`), or the figure.
 */
export function cashFlowTermValue(
  cf: CashFlowBody,
  term: CashFlowTerm,
  codeOf: (account: string) => string | null,
  pesa: (v: string) => Money
): {
  value: Money;
  parts: { line: string; account: string | null; amount: string }[];
} {
  const FIGURES: Partial<Record<CashFlowTerm['from'], { total: string }>> = {
    netProfit: cf.operating.netProfit,
    exchangeEffect: cf.exchangeEffect,
    openingCash: cf.openingCash,
    openingBalances: cf.openingBalances,
    closingCash: cf.closingCash,
    netCashFromActivities: cf.netCashFromActivities,
  };
  const figure = FIGURES[term.from];
  if (figure) {
    const value = pesa(figure.total);
    return {
      value,
      parts: [{ line: term.from, account: null, amount: moneyToString(value) }],
    };
  }
  const lines: Pick<CashFlowLine, 'line' | 'accounts' | 'total'>[] =
    term.from === 'adjustments'
      ? cf.operating.adjustments
      : term.from === 'workingCapital'
      ? cf.operating.workingCapital
      : term.from === 'investing'
      ? cf.investing.lines
      : term.from === 'financing'
      ? cf.financing.lines
      : [
          {
            line: 'unclassified',
            // The section's total is its figures ({amounts, total}).
            total: cf.unclassified.total.total,
            accounts: cf.unclassified.accounts,
          },
        ];
  let value = pesa('0');
  const parts: { line: string; account: string | null; amount: string }[] = [];
  for (const l of lines) {
    if (term.lines && !term.lines.includes(l.line)) continue;
    if (term.excludeLines?.includes(l.line)) continue;
    const own: ({ account: string | null; total: string } & CashPart)[] = l
      .accounts.length
      ? l.accounts.map((a) => ({
          account: a.account,
          total: a.total,
          side: (a as CashPart).side,
        }))
      : [{ account: null, total: l.total }];
    for (const p of own) {
      const code = p.account ? codeOf(p.account) : null;
      if (
        term.prefixes &&
        !(code && term.prefixes.some((x) => code.startsWith(x)))
      )
        continue;
      if (code && term.exclude?.some((x) => code.startsWith(x))) continue;
      const v = pesa(p.total);
      if (v.isZero()) continue;
      const side = p.side ?? (v.isPositive() ? 'in' : 'out');
      if (term.side && term.side !== side) continue;
      value = value.add(v);
      parts.push({
        line: l.line,
        account: p.account,
        amount: moneyToString(v),
      });
    }
  }
  return { value, parts };
}

export interface EvaluatedLine {
  code: string;
  label: { local: string; en: string };
  level: number;
  note: string | null;
  source: FormLine['source'];
  amounts: Record<string, string | null>;
  /** What the figure was built from, per column. */
  trace: Any[];
  /** #108: read by a check only; not printed (CSV, PDF). */
  checkOnly?: true;
  /** #108: filled in these columns only; blank (CSV, PDF) in the others. */
  onlyColumns?: FormColumn[];
  /** core2 r127: who fills a line Pacioli leaves empty, in words. */
  fill?: { local: string; en: string };
  /** #116 (116-4): the books the form reads the line from (B01-DNSN). */
  books?: string[];
  /** #111 P1: shown for information ("of which"); no total reads it. */
  memo?: true;
  /**
   * v121 (#121): the columns this line's figure can't be told in (its
   * amount there is null): an interim period the books start inside, with
   * an opening that brings in the year's income and expense as one sum.
   */
  indeterminate?: FormColumn[];
}

/**
 * v121 (#121): why an interim column's figures on some accounts can't be
 * told: the Opening Entry that starts the books inside the period, after
 * its first day, brings in income and expense from before the period.
 */
export interface IndeterminateColumn {
  column: FormColumn;
  fromDate: string;
  toDate: string;
  openingDate: string;
  openingEntries: string[];
  accounts: {
    account: string;
    label: string;
    accountNumber: string | null;
    amount: string;
  }[];
  words: { local: string; en: string };
}

export async function evaluateForm(
  ctx: ToolContext,
  asDefined: FormDefinition,
  args: FormArgs,
  /** #111 P1: the form in VND from books in another currency. */
  translator: Translator | null = null
) {
  // Issue 205: the accounts the owner says hold loan interest. Not on a form
  // presented in VND from other books: what Pacioli posted itself for the
  // exchange is not translated apart.
  const interest = translator
    ? NO_INTEREST
    : await interestCodes(ctx.fyo, asDefined);
  const def = translator
    ? withoutTick(asDefined)
    : withInterest(asDefined, interest.expense);
  const problems = validateDefinition(def);
  if (problems.length) {
    throw new AgentToolError(
      'EXECUTION_ERROR',
      `The form definition ${def.id} is not valid: ${problems
        .map((p) => `${p.code ? `${p.code}: ` : ''}${p.problem}`)
        .join('; ')}`
    );
  }
  const interim = await interimOf(ctx, def, args);
  const spans = await columnSpans(ctx, def, args, interim);
  const zero = () => ctx.fyo.pesa(0);

  // Trial balances, by column and by party or not.
  const tbCache = new Map<string, TbRow[]>();
  /**
   * core2 r124: the balances at the end of `date`, as a position form's
   * opening reads them: with the rows of the opening entries that start
   * the books the next day (the year's first day), and no other row of
   * that day.
   */
  const openingAt = async (date: string, byParty: boolean) => {
    const key = `opening|${date}|${byParty ? 1 : 0}`;
    if (tbCache.has(key)) return tbCache.get(key)!;
    const base = await trialBalance(
      { key: 'opening', fromDate: date, toDate: date },
      byParty
    );
    // Task vn10: with no such entry too, the day's own movements are in the
    // balance (the `base` row's opening is the day before's).
    const openers = await bookStartOpeningRowsOn(ctx.fyo, addDays(date, 1));
    const p = (v: string) => ctx.fyo.pesa(v);
    const keyOf = (account: string, party?: string | null) =>
      byParty ? `${account}\u0000${party ?? ''}` : account;
    const net = new Map<string, Money>();
    const rowOf = new Map<string, TbRow>();
    for (const r of base) {
      const k = keyOf(r.account, r.party);
      rowOf.set(k, r);
      net.set(k, p(r.closingDebit).sub(r.closingCredit));
    }
    const info = new Map(
      (openers.length
        ? ((await ctx.fyo.db.getAllRaw('Account', {
            fields: ['name', 'accountNumber', 'rootType'],
            filters: {
              name: ['in', [...new Set(openers.map((o) => o.account))]],
            },
          })) as {
            name: string;
            accountNumber: string | null;
            rootType: string;
          }[])
        : []
      ).map((a) => [a.name, a])
    );
    const labels = await accountLabels(ctx.fyo);
    for (const o of openers) {
      const k = keyOf(o.account, o.party);
      if (!rowOf.has(k)) {
        const a = info.get(o.account);
        rowOf.set(k, {
          account: o.account,
          label: labelOf(labels, o.account),
          ...(byParty ? { party: o.party } : {}),
          accountNumber: a?.accountNumber ?? null,
          rootType: a?.rootType ?? 'Unknown',
          openingDebit: '0',
          openingCredit: '0',
          debit: '0',
          credit: '0',
          closingDebit: '0',
          closingCredit: '0',
        });
      }
      net.set(k, (net.get(k) ?? ctx.fyo.pesa(0)).add(o.debit).sub(o.credit));
    }
    // A balance at a date: opening, closing and no movement.
    const rows = [...rowOf.entries()].map(([k, r]) => {
      const n = net.get(k)!;
      const dr = moneyToString(n.isPositive() ? n : ctx.fyo.pesa(0));
      const cr = moneyToString(n.isNegative() ? n.neg() : ctx.fyo.pesa(0));
      return {
        ...r,
        openingDebit: dr,
        openingCredit: cr,
        debit: '0.00',
        credit: '0.00',
        closingDebit: dr,
        closingCredit: cr,
      };
    });
    tbCache.set(key, rows);
    return rows;
  };
  /**
   * The rows a column reads: a position form's opening column with the
   * book-start opening entries (openingAt).
   */
  /**
   * core2 r127 (the lead's one book-start rule): a period form follows B01.
   * The rows of the opening entries that start the books on the span's
   * first day are its opening, never a movement (moveBookStartOpening):
   * a movement table's opening column, not an increase (B09); no CIT paid
   * out of an opening 3334 balance (B03's 16, the bookkeeper's v0.4.8
   * finding); no profit out of an opening on income or expense; not left
   * out by the coverage. Closing is unchanged. A position form's balances
   * are left as they are.
   */
  const untranslated = (span: ColumnSpan, byParty: boolean) =>
    def.kind === 'position' && span.key === 'opening'
      ? openingAt(span.toDate, byParty)
      : trialBalance(span, byParty, def.kind === 'period');
  // #111 P1: each account in VND at its rate (translate.ts), cached per
  // column, as the trial balances are.
  const translated = new Map<string, TbRow[]>();
  const columnRows = async (span: ColumnSpan, byParty: boolean) => {
    const rows = await untranslated(span, byParty);
    if (!translator) return rows;
    const key = `${span.key}|${byParty ? 1 : 0}`;
    if (!translated.has(key))
      translated.set(key, translator.translate(span, rows, byParty));
    return translated.get(key)!;
  };
  /**
   * v121 (#121, lead 12-12): an interim read over fromDate..toDate that the
   * books start inside, after its first day, in a fiscal year that started
   * before it, with an Opening Entry carrying income or expense: those
   * rows are the year's to the books' start, partly before the period, so
   * the period's share of them can't be told. Null when it reads right.
   */
  const straddles = new Map<
    string,
    Promise<Omit<IndeterminateColumn, 'column' | 'words'> | null>
  >();
  const straddle = (fromDate: string, toDate: string) => {
    const key = `${fromDate}|${toDate}`;
    if (!straddles.has(key)) {
      straddles.set(
        key,
        (async () => {
          if (!interim) return null;
          const start = await booksStartDate(ctx.fyo);
          if (!start || !(start > fromDate && start <= toDate)) return null;
          if ((await fiscalYearOf(ctx.fyo, start)).start >= fromDate)
            return null;
          const rows = await bookStartOpeningRowsOn(ctx.fyo, start);
          const kinds = new Map(
            chart.map((a) => [String(a.name), String(a.rootType)])
          );
          const net = new Map<string, Money>();
          for (const r of rows) {
            const kind = kinds.get(r.account);
            if (kind !== 'Income' && kind !== 'Expense') continue;
            net.set(
              r.account,
              (net.get(r.account) ?? zero()).add(r.debit).sub(r.credit)
            );
          }
          const labels = await accountLabels(ctx.fyo);
          const accounts = [...net.entries()]
            .filter(([, v]) => !v.isZero())
            .map(([account, v]) => ({
              account,
              label: labelOf(labels, account),
              accountNumber: ownNumber.get(account) ?? null,
              amount: moneyToString(v),
            }))
            .sort((a, b) =>
              (a.accountNumber ?? a.account).localeCompare(
                b.accountNumber ?? b.account
              )
            );
          if (!accounts.length) return null;
          return {
            fromDate,
            toDate,
            openingDate: start,
            openingEntries: [...new Set(rows.map((r) => r.referenceName))],
            accounts,
          };
        })()
      );
    }
    return straddles.get(key)!;
  };
  /** v121: per line, the columns it can't be told in, and why. */
  const unknownIn = new Map<string, Set<FormColumn>>();
  const unknownWhy = new Map<
    FormColumn,
    Omit<IndeterminateColumn, 'column' | 'words'>
  >();
  const markUnknown = (code: string, column: FormColumn) => {
    if (!unknownIn.has(code)) unknownIn.set(code, new Set());
    unknownIn.get(code)!.add(column);
  };
  const MOVED = ['movement', 'debitMovement', 'creditMovement'];

  const trialBalance = async (
    span: ColumnSpan,
    byParty: boolean,
    bookStart = false,
    /**
     * #110 (core2 r135): the opening entries that start the books inside
     * the span are brought in too (a cash flow form's openingBroughtIn;
     * an interim B01a-DN's reporting period).
     */
    insideStart = !!def.openingBroughtIn,
    /**
     * Without the year-end closing entries (and the entries on
     * def.closingAccounts): a period form that says so; an interim
     * B01a-DN's reporting period (its profit, not its close).
     */
    excludeClosing = def.kind === 'period' && !!def.excludeClosingEntries
  ) => {
    // By dates: a movement table's four columns read one trial balance.
    const key = `${span.fromDate}|${span.toDate}|${byParty ? 1 : 0}|${
      bookStart ? 1 : 0
    }|${bookStart && insideStart ? 1 : 0}|${excludeClosing ? 1 : 0}`;
    if (!tbCache.has(key)) {
      const out = (await getTrialBalance.run(ctx, {
        bookStartOpening: false,
        fromDate: span.fromDate,
        toDate: span.toDate,
        ...(byParty ? { byParty: true } : {}),
        ...(excludeClosing
          ? {
              excludeClosingEntries: true,
              ...(def.closingAccounts?.length
                ? { closingAccounts: def.closingAccounts }
                : {}),
            }
          : {}),
      })) as { accounts: TbRow[] };
      if (bookStart) {
        await moveBookStartOpening(
          ctx.fyo,
          span.fromDate,
          out.accounts,
          byParty
        );
        // core2 116-3 (verifier-2 r127 S3 1): a cash flow form over a span
        // the books start inside (after its first day): the opening entry
        // is brought in (60), so its rows are no movement of the span (01's
        // profit, 16's tax paid), as the cash flow statement reads them.
        const start = insideStart ? await booksStartDate(ctx.fyo) : null;
        if (start && start > span.fromDate && start <= span.toDate)
          await moveBookStartOpening(ctx.fyo, start, out.accounts, byParty);
      }
      tbCache.set(key, out.accounts);
    }
    return tbCache.get(key)!;
  };

  // Statement results, by column and statement. A statement's `warnings`
  // (GSTR-3B's: journal entries on the GST accounts, the register's
  // issues) become the form's, with the column.
  const stCache = new Map<string, Any>();
  const warnings: Record<string, unknown>[] = [];
  // Task vn10: what cashLines moved between lines, per column.
  const cashMoves = new Map<FormColumn, CashLineMove[]>();
  const cashFlow = async (
    span: ColumnSpan,
    range: { fromDate: string; toDate: string; periodicity: string }
  ): Promise<CashFlowBody> => {
    const result = (await getCashFlowStatementTool.run(
      ctx,
      range
    )) as CashFlowBody;
    if (!def.cashLines) return result;
    const { body, moves, unplaced } = await cashLines(
      ctx.fyo,
      result,
      range,
      (name) => formNumber(name, ownNumber.get(name) ?? null),
      interest
    );
    cashMoves.set(span.key, moves);
    for (const reason of [...new Set(unplaced.map((u) => u.reason))]) {
      if (def.fullForm && INSIDE_A_TOTAL.includes(reason)) continue;
      warnings.push({
        column: span.key,
        statement: 'cashFlow',
        code: `CASH_LINES_${reason}`,
        message: def.fullForm
          ? `${UNPLACED_WORDS[reason]} The line numbers are those of ${def.fullForm}, the full form.`
          : UNPLACED_WORDS[reason],
        ...(def.fullForm ? { fullForm: def.fullForm } : {}),
        entries: unplaced
          .filter((u) => u.reason === reason)
          .map(({ referenceType, referenceName, date, bill, amount }) => ({
            ...{ referenceType, referenceName, date },
            ...(bill ? { bill } : {}),
            // With its bill, what the bill moved; else (issue 211) what is
            // still owed for a sale on credit.
            ...(amount ? { amount } : {}),
          })),
      });
    }
    return { ...result, ...body };
  };
  const statement = async (span: ColumnSpan, name: StatementName) => {
    const key = `${span.key}|${name}`;
    if (stCache.has(key)) return stCache.get(key);
    const from =
      def.kind === 'position'
        ? (await fiscalYearOf(ctx.fyo, span.toDate)).start
        : span.fromDate;
    const range = {
      fromDate: from,
      toDate: span.toDate,
      periodicity: 'yearly',
    };
    const result =
      name === 'gstr3b'
        ? await getGstr3bFigures(ctx.fyo, from, span.toDate)
        : name === 'balanceSheet'
        ? await getBalanceSheetTool.run(ctx, { date: span.toDate })
        : name === 'profitAndLoss'
        ? await getProfitAndLossTool.run(ctx, range)
        : name === 'cashFlow'
        ? await cashFlow(span, range)
        : await getChangesInEquityTool.run(ctx, {
            fromDate: from,
            toDate: span.toDate,
          });
    stCache.set(key, result);
    const ws = (result as { warnings?: unknown }).warnings;
    if (Array.isArray(ws)) {
      for (const w of ws as Record<string, unknown>[]) {
        warnings.push({ column: span.key, statement: name, ...w });
      }
    }
    return result;
  };

  // The chart, and the code each account is matched by: its own, or its
  // nearest numbered ancestor's (an unnumbered sub-account, e.g. a bank
  // account under 112).
  const chart = (await ctx.fyo.db.getAllRaw('Account', {
    fields: [
      'name',
      'label',
      'accountNumber',
      'parentAccount',
      'rootType',
      'isGroup',
    ],
  })) as {
    name: string;
    label: string | null;
    accountNumber: string | null;
    parentAccount: string | null;
    rootType: string;
    isGroup: unknown;
  }[];
  const formNumbers = formAccountNumbers(
    chart.map((a) => ({
      name: String(a.name),
      accountNumber: (a.accountNumber as string) || null,
      parentAccount: (a.parentAccount as string) || null,
    }))
  );
  const loans = loansMadeAccounts(def, chart);
  const formNumber = (name: string, own: string | null) =>
    loans.read.has(name)
      ? LOANS_MADE_CODE
      : own || formNumbers.get(name) || null;
  const ownNumber = new Map(
    chart.map((a) => [String(a.name), (a.accountNumber as string) || null])
  );
  const lineages = accountLineages(
    chart.map((a) => ({
      name: String(a.name),
      parentAccount: (a.parentAccount as string) || null,
    }))
  );

  const interestAccounts = new Set(
    chart
      .filter((a) => {
        const n = formNumber(String(a.name), ownNumber.get(a.name) ?? null);
        return !!n && interest.expense.some((code) => n.startsWith(code));
      })
      .map((a) => String(a.name))
  );
  const values = new Map<string, Map<FormColumn, Money>>();
  const traces = new Map<string, Any[]>();
  const byCode = new Map(def.lines.map((l) => [l.code, l]));

  const chartAccounts: ChartAccount[] = chart.map((a) => ({
    name: String(a.name),
    accountNumber: formNumber(
      String(a.name),
      (a.accountNumber as string) || null
    ),
    rootType: String(a.rootType),
    isGroup: Boolean(a.isGroup),
    lineage: lineages.get(String(a.name)),
  }));
  // Task vn10 (#108): what a note's lines miss, its checks take, so they fail.
  const chartByName = new Map(chartAccounts.map((a) => [a.name, a]));
  const missed = new Map(
    missedUnderRead(def, chartAccounts).map((a) => [a.name, a])
  );
  const checkTakes = (line: FormLine, term: AccountTerm, account: string) =>
    !!line.checkOnly &&
    missed.has(account) &&
    termReads(term, missed.get(account)!, chartByName);

  const evaluate = async (code: string): Promise<Map<FormColumn, Money>> => {
    if (values.has(code)) return values.get(code)!;
    const line = byCode.get(code)!;
    const src = line.source;
    const out = new Map<FormColumn, Money>();
    const trace: Any[] = [];
    for (const span of spans) {
      let total = zero();
      if (line.onlyColumns && !line.onlyColumns.includes(span.key)) {
        // #108: blank in this column (e.g. net book value's movements).
        trace.push({ column: span.key, none: 'not on this column' });
      } else if (src.kind === 'accounts') {
        const terms = [];
        for (const term of src.terms) {
          // #110 (core2 r135): a term read in some columns only.
          if (term.columns && !term.columns.includes(span.key)) continue;
          // core2 r124: openingBalance is the balance at the period's
          // start as a position form's opening column reads it.
          // core2 r135: an interim position form's reportingPeriod term
          // reads the period's movements. v121 (#121): an opening that
          // starts the books inside the period is its movement, as B02a
          // reads it (420b = B02a's 60), unless it straddles (below).
          const rows =
            term.reportingPeriod && interim
              ? await trialBalance(
                  {
                    key: span.key,
                    fromDate: interim.fromDate,
                    toDate: interim.toDate,
                  },
                  !!term.byParty,
                  true,
                  false,
                  true
                )
              : term.measure === 'openingBalance'
              ? await openingAt(addDays(span.fromDate, -1), !!term.byParty)
              : await columnRows(span, !!term.byParty);
          const taken = rows.filter(
            (r) =>
              termTakes(term, {
                name: r.account,
                accountNumber: formNumber(r.account, r.accountNumber),
                rootType: r.rootType,
                isGroup: false,
                lineage: lineages.get(r.account),
              }) || checkTakes(line, term, r.account)
          );
          // v121 (#121): a movement read over an interim period the books
          // start inside, on an account the opening brings in income or
          // expense on: the period's share can't be told.
          const readSpan =
            term.reportingPeriod && interim
              ? { fromDate: interim.fromDate, toDate: interim.toDate }
              : def.kind === 'period'
              ? span
              : null;
          const moved =
            MOVED.includes(term.measure) ||
            (term.measure === 'byColumn' &&
              (span.key === 'increase' || span.key === 'decrease'));
          if (interim && readSpan && moved) {
            const st = await straddle(readSpan.fromDate, readSpan.toDate);
            if (
              st &&
              taken.some((r) =>
                st.accounts.some((a) => a.account === r.account)
              )
            ) {
              markUnknown(code, span.key);
              unknownWhy.set(span.key, st);
            }
          }
          const sign = term.sign ?? 1;
          const parts = [];
          // #108: groupNet nets the accounts' movements first, then the net
          // is an increase or a decrease.
          const grouped =
            term.measure === 'byColumn' &&
            term.groupNet &&
            (span.key === 'increase' || span.key === 'decrease');
          let groupNet = zero();
          for (const r of taken) {
            const v = grouped
              ? rowValue(ctx, r, term, 'increase').sub(
                  rowValue(ctx, r, term, 'decrease')
                )
              : rowValue(ctx, r, term, span.key);
            if (v.isZero()) continue;
            if (grouped) groupNet = groupNet.add(v);
            else total = sign === 1 ? total.add(v) : total.sub(v);
            const mappedAs =
              r.accountNumber || formNumbers.get(r.account) || null;
            parts.push({
              account: r.account,
              accountNumber: r.accountNumber,
              // #48: the label describes; the number stays the form's key.
              label: r.label ?? r.account,
              ...(mappedAs !== r.accountNumber ? { mappedAs } : {}),
              ...(term.byParty ? { party: r.party ?? null } : {}),
              amount: moneyToString(v),
            });
          }
          if (grouped) {
            const v =
              span.key === 'increase'
                ? groupNet.isPositive()
                  ? groupNet
                  : zero()
                : groupNet.isNegative()
                ? groupNet.neg()
                : zero();
            total = sign === 1 ? total.add(v) : total.sub(v);
            terms.push({
              term,
              accounts: parts,
              groupNet: moneyToString(groupNet),
              value: moneyToString(v),
            });
          } else terms.push({ term, accounts: parts });
        }
        if (line.interest && interestAccounts.size) {
          const own = await ownDifferences(
            ctx.fyo,
            interestAccounts,
            span.fromDate,
            span.toDate
          );
          const apart = [...own.values()]
            .flatMap((m) => [...m.values()])
            .reduce((a, v) => a.add(v), zero());
          total = total.sub(apart);
          trace.push({
            column: span.key,
            terms,
            ...(apart.isZero()
              ? {}
              : { exchangeDifferences: moneyToString(apart) }),
          });
        } else trace.push({ column: span.key, terms });
      } else if (src.kind === 'formula') {
        for (const t of parseFormula(src.expression)) {
          const v = (await evaluate(t.code)).get(span.key) ?? zero();
          total = t.sign === 1 ? total.add(v) : total.sub(v);
          // v121: a total over a figure that can't be told can't be either.
          if (unknownIn.get(t.code)?.has(span.key)) markUnknown(code, span.key);
        }
        trace.push({ column: span.key, formula: src.expression });
      } else if (src.kind === 'cashFlow') {
        const cf = (await statement(span, 'cashFlow')) as CashFlowBody;
        const terms = [];
        for (const term of src.terms) {
          const { value, parts } = cashFlowTermValue(
            cf,
            term,
            (name) => formNumber(name, ownNumber.get(name) ?? null),
            (v) => ctx.fyo.pesa(v)
          );
          total = (term.sign ?? 1) === 1 ? total.add(value) : total.sub(value);
          const moved = (cashMoves.get(span.key) ?? []).filter((m) =>
            parts.some((p) => p.account === m.account)
          );
          terms.push({
            term,
            value: moneyToString(value),
            parts,
            ...(moved.length ? { moved } : {}),
          });
        }
        // As a statement line's trace (a page shows statement, path and
        // value), with the terms and the parts each took.
        trace.push({
          column: span.key,
          statement: 'cashFlow',
          path: src.terms
            .map(
              (t) =>
                `${(t.sign ?? 1) === -1 ? '−' : ''}${t.from}${
                  t.lines ? `[${t.lines.join(',')}]` : ''
                }${t.excludeLines ? `[not ${t.excludeLines.join(',')}]` : ''}${
                  t.prefixes ? ` ${t.prefixes.join(',')}` : ''
                }${t.exclude ? ` not ${t.exclude.join(',')}` : ''}${
                  t.side ? ` (${t.side})` : ''
                }`
            )
            .join(' + '),
          value: moneyToString(total),
          cashFlowTerms: terms,
        });
      } else if (src.kind === 'statement') {
        const raw = pick(await statement(span, src.statement), src.path);
        if (raw === undefined || raw === null || raw === '') {
          throw new AgentToolError(
            'EXECUTION_ERROR',
            `${def.id} line ${code}: ${src.statement} has no figure at "${src.path}"`
          );
        }
        const v = ctx.fyo.pesa(String(raw));
        total = (src.sign ?? 1) === 1 ? v : v.neg();
        trace.push({
          column: span.key,
          statement: src.statement,
          path: src.path,
          value: moneyToString(v),
        });
      } else {
        trace.push({ column: span.key, none: src.reason });
      }
      // core2 r177 (#111 P1): B03-DN in VND, line by line (translate.ts).
      if (
        translator?.values &&
        src.kind !== 'formula' &&
        src.kind !== 'none' &&
        !(line.onlyColumns && !line.onlyColumns.includes(span.key))
      ) {
        const t = await translator.values.line(
          code,
          span,
          total,
          async (c) => (await evaluate(c)).get(span.key) ?? zero()
        );
        trace.push({
          column: span.key,
          translated: { from: moneyToString(total), ...t.trace },
        });
        total = t.value;
      }
      out.set(span.key, total);
    }
    values.set(code, out);
    traces.set(code, trace);
    return out;
  };

  for (const line of def.lines) await evaluate(line.code);

  // Coverage of the chart, and the accounts with figures that no line took.
  const coverage: Coverage = coverageOf(def, chartAccounts);
  // #48: each account listed with its label (the number stays the key).
  const labels = await accountLabels(ctx.fyo);
  for (const list of [
    coverage.unmapped,
    coverage.overlapping,
    coverage.oneSided,
  ] as { account: string; label?: string }[][]) {
    for (const a of list) a.label = labelOf(labels, a.account);
  }
  const unmappedNames = new Set(coverage.unmapped.map((u) => u.account));
  /**
   * Task vn10 (#108): a note that reads one side of the accounts above a
   * missed one (338's debit balances) leaves out that side's balance only.
   */
  const balanceRead = (account: string, net: Money) =>
    !missed.has(account) ||
    def.lines.some(
      (l) =>
        l.source.kind === 'accounts' &&
        l.source.terms.some(
          (term) =>
            (term.byParty ||
              (term.side !== 'debit' && term.side !== 'credit') ||
              term.measure !== 'balance' ||
              net.isPositive() === (term.side === 'debit')) &&
            termReads(term, missed.get(account)!, chartByName)
        )
    );
  const leftOut: {
    account: string;
    label: string;
    column: FormColumn;
    balance: string;
  }[] = [];
  /**
   * Task vn10 (#108): a missed account in a note of movements, whose columns
   * share one period: its balance at either end, and what the period added
   * and took, each with the sign the note's own rows have.
   */
  const movedInNote = (r: TbRow, column: FormColumn): Money | undefined => {
    const a = missed.get(r.account);
    const term = a
      ? def.lines
          .flatMap((l) => (l.source.kind === 'accounts' ? l.source.terms : []))
          .find((x) => x.measure === 'byColumn' && termReads(x, a, chartByName))
      : undefined;
    return term && rowValue(ctx, r, term, column);
  };
  const ends: TbRow[] = [];
  for (const span of spans) {
    for (const r of await columnRows(span, false)) {
      ends.push(r);
      if (!unmappedNames.has(r.account)) continue;
      const net =
        movedInNote(r, span.key) ??
        (def.kind === 'position'
          ? ctx.fyo.pesa(r.closingDebit).sub(r.closingCredit)
          : ctx.fyo.pesa(r.debit).sub(r.credit));
      if (!net.isZero() && balanceRead(r.account, net)) {
        leftOut.push({
          account: r.account,
          label: r.label ?? r.account,
          column: span.key,
          balance: moneyToString(net),
        });
      }
    }
  }

  const noNumber = readsByNumber(def.id) ? withoutNumber(ctx, ends) : [];

  // The form's own ties (e.g. B01a 200 = 500), per column: a page shows
  // them without a rule of its own.
  // core2 r125: when the books start inside a column's period, after its
  // first day, a check can say so (booksStartLateNote).
  const booksStart = (def.checks ?? []).some((c) => c.booksStartLateNote)
    ? await booksStartDate(ctx.fyo)
    : null;
  const lateNote = (c: FormCheck, s: ColumnSpan) =>
    c.booksStartLateNote &&
    booksStart &&
    booksStart > s.fromDate &&
    booksStart <= s.toDate
      ? {
          local: c.booksStartLateNote.local.split('{date}').join(booksStart),
          en: c.booksStartLateNote.en.split('{date}').join(booksStart),
        }
      : undefined;
  /** Task vn10 (#108): the missed accounts a check's own lines read. */
  const missedBy = (c: FormCheck) =>
    c.lines.flatMap((code) => {
      const line = byCode.get(code)!;
      return line.source.kind === 'accounts'
        ? line.source.terms.flatMap((term) =>
            [...missed.keys()].filter((n) => checkTakes(line, term, n))
          )
        : [];
    });
  const checks = (def.checks ?? []).map((c) => {
    const [a, b] = c.lines;
    const missing = missedBy(c);
    const byColumn = spans.map((s) => {
      const difference = (values.get(a)?.get(s.key) ?? zero()).sub(
        values.get(b)?.get(s.key) ?? zero()
      );
      const note = lateNote(c, s);
      // Why it fails: the accounts no line of the note takes. Two that
      // cancel out fail it too.
      const left = leftOut
        .filter((x) => x.column === s.key && missing.includes(x.account))
        .map(({ account, label, balance }) => ({ account, label, balance }));
      return {
        column: s.key,
        ties: difference.isZero() && !left.length,
        difference: moneyToString(difference),
        ...(note ? { note } : {}),
        ...(left.length ? { leftOut: left } : {}),
      };
    });
    return {
      id: c.id,
      label: c.label,
      lines: [a, b],
      /** Every column ties. */
      ties: byColumn.every((x) => x.ties),
      /** lines[0] − lines[1] in the current (else the first) column. */
      difference:
        (byColumn.find((x) => x.column === 'current') ?? byColumn[0])
          ?.difference ?? moneyToString(zero()),
      byColumn,
    };
  });

  const allLines: EvaluatedLine[] = def.lines.map((l) => ({
    code: l.code,
    label: l.label,
    level: l.level ?? 0,
    note: l.note ?? null,
    source: l.source,
    // v121 (#121): null where the figure can't be told (indeterminate).
    amounts: Object.fromEntries(
      spans.map((s) => [
        s.key,
        unknownIn.get(l.code)?.has(s.key)
          ? null
          : moneyToString(values.get(l.code)!.get(s.key)),
      ])
    ) as Record<string, string | null>,
    ...(unknownIn.has(l.code)
      ? {
          indeterminate: spans
            .map((s) => s.key)
            .filter((k) => unknownIn.get(l.code)!.has(k)),
        }
      : {}),
    trace: traces.get(l.code) ?? [],
    ...(l.checkOnly ? { checkOnly: true as const } : {}),
    ...(l.onlyColumns ? { onlyColumns: l.onlyColumns } : {}),
    ...(l.fill && l.source.kind === 'none'
      ? { fill: companyFill(l.fill, interim, companyCurrency(ctx.fyo)) }
      : {}),
    ...(l.books ? { books: l.books } : {}),
  }));
  // #111 P1: Art. 6.3(b)'s translation difference, under 417, "of which".
  // core2 r177: B03-DN's under 61 (the effect of exchange rate changes).
  const memoUnder = translator?.values ? '61' : '417';
  const at417 = allLines.findIndex((l) => l.code === memoUnder);
  if (translator && at417 >= 0) {
    const at = at417;
    allLines.splice(at + 1, 0, {
      code: translator.values ? '61a' : TRANSLATION_DIFFERENCE_LINE,
      label: translator.values
        ? CASH_TRANSLATION_LABEL
        : TRANSLATION_DIFFERENCE_LABEL,
      level: 3,
      note: null,
      source: {
        kind: 'none',
        reason: translator.values
          ? "Circular 99 Art. 6.3(b): the part of 61 that is the translation (cash at the end at the closing rate, less the flows at the average and the start at its rate), not the books' own exchange effect."
          : "Circular 99 Art. 6.3(b): what's left after translating each account at its rate, part of 417.",
      },
      amounts: Object.fromEntries(
        spans.map((s) => [
          s.key,
          moneyToString(translator.differences.get(s.key) ?? zero()),
        ])
      ),
      trace: [],
      memo: true,
    });
  }
  // #110 (core2 r136): a condensed form gives its own lines, in its order,
  // and the lines only a check reads.
  // Task vn10: a line shown only with a balance, with none in any column.
  const empty = new Set(
    def.lines
      .filter(
        (l) =>
          l.onlyWithBalance &&
          !unknownIn.has(l.code) &&
          spans.every((s) => values.get(l.code)!.get(s.key)!.isZero())
      )
      .map((l) => l.code)
  );
  const every: EvaluatedLine[] = def.shownLines
    ? [
        ...def.shownLines.map((c) => allLines.find((l) => l.code === c)!),
        ...allLines.filter(
          (l) => l.checkOnly && !def.shownLines!.includes(l.code)
        ),
      ]
    : allLines;
  const lines = every.filter((l) => !empty.has(l.code));
  // #116 (116-4): when B01/B02-DNSN are due, for the micro tax group at
  // the period's end.
  const filing = def.microStatements
    ? await microStatementsFiling(
        ctx.fyo,
        def.id,
        (spans.find((s) => s.key === 'current') ?? spans[0]).toDate
      )
    : null;

  return {
    form: {
      id: def.id,
      country: def.country,
      name: def.name,
      basis: def.basis,
      status: def.status,
      // Issue 198: how to open the loans' account, until the company has it.
      statusNote:
        (loans.read.size
          ? def.statusNote?.replace(` ${LOANS_MADE_HOW}`, '')
          : def.statusNote) ?? null,
      kind: def.kind,
    },
    currency: translator ? 'VND' : companyCurrency(ctx.fyo),
    ...(translator ? { translation: translator.summary() } : {}),
    columns: spans.map((s) => ({
      key: s.key,
      // #110 (core2 r135): an interim form's labels name its period.
      label: periodLabel(def.columnLabels[s.key]!, interim),
      ...(def.kind === 'position'
        ? { date: s.toDate }
        : { fromDate: s.fromDate, toDate: s.toDate }),
    })),
    lines,
    /** The form's ties (FormCheck), per column; empty when it has none. */
    checks,
    coverage,
    /** Accounts in the coverage that no line takes but that have figures. */
    leftOut,
    /** Issue 419: accounts with a balance that no line can have. */
    ...(noNumber.length ? { withoutNumber: noNumber } : {}),
    /**
     * What the statements the form reads flag for the preparer, per column
     * (GSTR-3B: journal entries on the GST accounts, the register's issues);
     * empty for the other forms.
     */
    warnings,
    ...(filing ? { filing } : {}),
    /** Issue 205: the accounts counted as loan interest, as ticked. */
    ...(interest.expense.length
      ? {
          interest: {
            accounts: interest.expense.map((code) => {
              const a = chart.find((x) => x.accountNumber === code);
              return { code, account: a ? a.label ?? a.name : code };
            }),
          },
        }
      : {}),
    /** Issue 198: the account for loans made, and whether it counts as one. */
    ...(def.loansMade && loans.own.length
      ? {
          loansMade: loans.own.map((a) => ({
            ...a,
            line: a.counted ? def.loansMade!.right : def.loansMade!.now,
            receivables: def.loansMade!.right,
          })),
        }
      : {}),
    // #110 (core2 r135): the interim period read, and the readings shown
    // where the text is unclear (words for the owner; `question` is the
    // team's id, never shown).
    ...(interim
      ? {
          interim: {
            key: interim.key,
            kind: interim.kind,
            fromDate: interim.fromDate,
            toDate: interim.toDate,
            fiscalYearStart: interim.fiscalYearStart,
            name: interim.name,
            readings: readingsFor(def, interim).map((r) => ({
              question: r.question,
              words: r.words,
            })),
            // v121 (#121): the columns whose figures on some accounts
            // can't be told, and why, in owner words.
            ...(unknownWhy.size
              ? {
                  indeterminate: spans
                    .filter((s) => unknownWhy.has(s.key))
                    .map(
                      (s): IndeterminateColumn => ({
                        column: s.key,
                        ...unknownWhy.get(s.key)!,
                        words: indeterminateWords(
                          interim,
                          unknownWhy.get(s.key)!.openingDate,
                          unknownWhy.get(s.key)!.openingEntries
                        ),
                      })
                    ),
                }
              : {}),
          },
        }
      : {}),
  };
}

export type EvaluatedForm = Awaited<ReturnType<typeof evaluateForm>>;

/** v121 (#121): the words, with the period's name and dates in them. */
function indeterminateWords(
  p: InterimPeriod,
  openingDate: string,
  openingEntries: string[]
) {
  const vn = (iso: string) => iso.split('-').reverse().join('/');
  const fill = (text: string, lang: 'local' | 'en') => {
    const date = lang === 'local' ? vn : (x: string) => x;
    return (
      text
        .split('{date}')
        .join(date(openingDate))
        .split('{from}')
        .join(date(p.fromDate))
        .split('{period}')
        .join(p.name[lang])
        // Product/UX v121 S2-1: the opening named, so the owner changes it.
        .split('{entries}')
        .join(openingEntries.join(', '))
    );
  };
  return {
    local: fill(INDETERMINATE_WORDS.local, 'local'),
    en: fill(INDETERMINATE_WORDS.en, 'en'),
  };
}
