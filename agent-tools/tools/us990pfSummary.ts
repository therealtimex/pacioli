/**
 * Pacioli (#105 piece 105-6, preview; plan-105 §6): a private foundation's
 * Form 990-PF summary, `get_form_990pf_summary` (and its view and CSV).
 * One year: Part I by account (columns (a), (b), (d)), Part II (book
 * values at the year's start and end, and the investments' fair value at
 * its end), Parts IV–V (the excise tax, 105-4), IX–XII (the minimum
 * distribution, 105-5), Part XIV's grants in total until the Grant record
 * lands, the due date, and what the summary doesn't cover. It reads the
 * trial balance and the other tools, never the ledger, and posts nothing.
 * The mapping and the words are regional/forms/us990pfSummary.ts.
 */
import { companyToday } from 'models/companyTimeZone';
import { grantsPartXIV, partXIV3bWords } from 'models/foundation/grants';
import { accountRows, chainOf } from 'models/foundation/valuations';
import { ModelNameEnum } from 'models/types';
import { fromCents, toCents } from 'regional/forms/us990';
import { FORM_990PF_PREVIEW_NOTE } from 'regional/forms/us990pf';
import { FORM_990PF_FIRST_YEAR } from 'regional/forms/us990pfDistribution';
import {
  balanceLine,
  ChartAccount,
  cashRowWords,
  checkWords,
  distributionLineTitles,
  NOT_ON_PART_I_LABEL,
  notOnPartIWords,
  UNPLACED_LABEL,
  COLUMN_C_PART_I,
  dueDate,
  dueWords,
  expenseLine,
  fairValueWords,
  incomeLine,
  NOT_IN_SUMMARY,
  PART_I_LINES,
  PART_II_LINES,
  partXIVWords,
  unlinkedGrantWords,
  partXIVTieWords,
  partXIVLabel,
  summaryHeadline,
  unplacedWords,
} from 'regional/forms/us990pfSummary';
import { AgentToolError } from '../errors';
import { moneyToString } from '../money';
import { InferShape, s } from '../spec';
import { ReadTool, ToolContext } from '../types';
import { investmentValuesOf } from './investmentValues';
import { getTrialBalance } from './trialBalance';
import { exciseTaxOf } from './us990pf';
import { distributionOf } from './us990pfDistribution';
import { csvLine } from './vnReports';
import { storedCalendarDate } from 'utils/dates';

interface TbRow {
  account: string;
  rootType: string;
  openingDebit: unknown;
  openingCredit: unknown;
  debit: unknown;
  credit: unknown;
  closingDebit: unknown;
  closingCredit: unknown;
}

const c = (v: unknown) =>
  toCents(typeof v === 'string' ? v : moneyToString(v as never));

const PART_I_ORDER = Object.keys(PART_I_LINES);
const PART_II_ORDER = Object.keys(PART_II_LINES);
const REVENUE = ['1', '3', '4', '6a', '11'];
const OPERATING = ['13', '14', '16c', '18', '19', '20', '23'];
const ASSETS = ['1', '2', '3', '4', '8', '9', '13', '14', '15'];
const LIABILITIES = ['17', '18', '19', '21', '22'];

interface Cell {
  a: bigint;
  b: bigint | null;
  d: bigint | null;
  accounts: {
    account: string;
    a: bigint;
    b: bigint | null;
    d: bigint | null;
  }[];
}

/**
 * 105-6 Part XIV (Product/UX words-105-2a Q3): the year's grant payments
 * that no Grant record holds. A voucher pays grants by its debits to 2500
 * and 5500 less its credits to 2500, 5500 and 4920, when that's above 0:
 * a commitment (Dr 5500 / Cr 2500) and a reduction (Dr 2500 / Cr 5500 or
 * 4920) net to 0, a payment from the bank (or any other account) doesn't.
 * The same reading as Part XI's grants paid. Linked: a Grant's payment entry.
 */
async function unlinkedGrantPayments(
  ctx: ToolContext,
  rows: Awaited<ReturnType<typeof accountRows>>,
  range: { fromDate: string; toDate: string }
) {
  const { fyo } = ctx;
  const numberOf = (name: string) =>
    chainOf(rows, name).map((r) => r.accountNumber ?? '');
  const isOne = (name: string, ns: string[]) =>
    numberOf(name).some((n) => ns.includes(n));
  const ledger = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: [
      'account',
      'debit',
      'credit',
      'referenceType',
      'referenceName',
      'date',
    ],
    filters: { reverted: false },
  })) as Record<string, unknown>[];
  const linked = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.GrantEntry, {
        fields: ['journalEntry'],
        filters: { kind: 'payment' },
      })) as { journalEntry: string }[]
    ).map((e) => String(e.journalEntry))
  );
  const net = new Map<string, bigint>();
  for (const l of ledger) {
    const d =
      l.date instanceof Date
        ? storedCalendarDate(l.date) ?? ''
        : String(l.date ?? '').slice(0, 10);
    if (d < range.fromDate || d > range.toDate) continue;
    const account = String(l.account);
    const k = `${String(l.referenceType)}\u0000${String(l.referenceName)}`;
    let v = net.get(k) ?? 0n;
    if (isOne(account, ['2500', '5500'])) v += c(fyo.pesa(l.debit as number));
    if (isOne(account, ['2500', '5500', '4920']))
      v -= c(fyo.pesa(l.credit as number));
    net.set(k, v);
  }
  let count = 0;
  let total = 0n;
  for (const [k, paid] of net) {
    const [type, name] = k.split('\u0000');
    if (paid <= 0n) continue;
    if (type === ModelNameEnum.JournalEntry && linked.has(name)) continue;
    count += 1;
    total += paid;
  }
  return { count, total };
}

export async function form990pfSummaryOf(
  ctx: ToolContext,
  fiscalYear: string,
  opts: { today?: string } = {}
) {
  const { fyo } = ctx;
  // Product/UX on 105-6 as built, S4-4: the year refusal in this
  // summary's words; the others (not a foundation, a part year) are the
  // minimum distribution's.
  const first = Number(FORM_990PF_FIRST_YEAR.effectiveFrom.slice(0, 4));
  if (Number(fiscalYear) < first)
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `Pacioli's Form 990-PF figures start with ${first}, so there's no Form 990-PF summary for ${fiscalYear}. Choose ${first} or later.`,
      { field: 'fiscalYear', reason: 'FORM_990PF_YEAR_BEFORE_THE_FORM' }
    );
  const today = opts.today ?? (await companyToday(fyo));
  const dist = await distributionOf(ctx, fiscalYear, { today });
  const range = { fromDate: dist.fromDate, toDate: dist.toDate };
  const excise = await exciseTaxOf(ctx, fiscalYear, range);
  const rows = await accountRows(fyo);
  const chart = (name: string): ChartAccount => {
    const chain = chainOf(rows, name);
    return {
      name,
      numbers: chain.map((r) => r.accountNumber ?? '').filter(Boolean),
      rootType: chain[0]?.rootType ?? '',
    };
  };
  const leaf = (name: string) =>
    rows.find((r) => r.name === name && !r.isGroup) ?? null;
  const tb = (
    (await getTrialBalance.run(ctx, {
      ...range,
      excludeClosingEntries: true,
    })) as { accounts: TbRow[] }
  ).accounts.filter((r) => leaf(r.account));

  // Part I.
  const cells = new Map<string, Cell>();
  const cell = (line: string) => {
    let x = cells.get(line);
    if (!x) {
      x = { a: 0n, b: null, d: null, accounts: [] };
      cells.set(line, x);
    }
    return x;
  };
  const counted = new Map(
    excise.investmentExpenses.shared.map((x) => [x.account, toCents(x.counted)])
  );
  const charitable = new Map(
    dist.partXI.expenses.map((x) => [x.account, toCents(x.amount)])
  );
  let revenueBooks = 0n;
  let expensesBooks = 0n;
  const unplaced: { account: string; amount: string; words: string }[] = [];
  const notOnPartI: {
    account: string;
    amount: string;
    why: string;
    words: string;
  }[] = [];
  let unplacedIncome = 0n;
  let unrealized = 0n;
  let unplacedExpenses = 0n;
  for (const r of tb) {
    const acc = chart(r.account);
    if (acc.rootType === 'Income') {
      const amount = c(r.credit) - c(r.debit);
      if (amount === 0n) continue;
      revenueBooks += amount;
      const line = incomeLine(acc);
      if (line === 'unrealized') {
        notOnPartI.push({
          account: r.account,
          amount: fromCents(amount),
          why: 'unrealized',
          words: notOnPartIWords(r.account, amount),
        });
        unrealized += amount;
        continue;
      }
      if (line === 'unplaced') {
        unplaced.push({
          account: r.account,
          amount: fromCents(amount),
          words: unplacedWords(r.account, amount),
        });
        unplacedIncome += amount;
        continue;
      }
      const x = cell(line);
      const b = line === '3' || line === '4' ? amount : null;
      x.a += amount;
      if (b !== null) x.b = (x.b ?? 0n) + b;
      x.accounts.push({ account: r.account, a: amount, b, d: null });
    } else if (acc.rootType === 'Expense') {
      const amount = c(r.debit) - c(r.credit);
      if (amount === 0n) continue;
      expensesBooks += amount;
      const line = expenseLine(acc);
      if (line === 'unplaced') {
        unplaced.push({
          account: r.account,
          amount: fromCents(amount),
          words: unplacedWords(r.account, amount),
        });
        unplacedExpenses += amount;
        continue;
      }
      const under = (code: string) => acc.numbers.includes(code);
      const b = under('6500')
        ? amount
        : under('6600')
        ? null
        : under('6000')
        ? counted.get(r.account) ?? 0n
        : null;
      const d = line === '25' ? null : charitable.get(r.account) ?? null;
      const x = cell(line);
      x.a += amount;
      if (b !== null) x.b = (x.b ?? 0n) + b;
      if (d !== null) x.d = (x.d ?? 0n) + d;
      x.accounts.push({ account: r.account, a: amount, b, d });
    }
  }
  // Column (d): grants paid on line 25; the cash adjustment on line 23.
  const grantsPaid = toCents(dist.partXI.grantsPaid);
  if (cells.has('25') || grantsPaid !== 0n) cell('25').d = grantsPaid;
  const cashAdjustment = toCents(dist.partXI.cashAdjustment);
  if (cashAdjustment !== 0n) {
    const x = cell('23');
    x.d = (x.d ?? 0n) + cashAdjustment;
    x.accounts.push({
      account: cashRowWords(cashAdjustment),
      a: 0n,
      b: null,
      d: cashAdjustment,
    });
  }
  const capitalGain = toCents(excise.capitalGain.counted);
  if (capitalGain !== 0n || cells.has('6a')) cell('7').b = capitalGain;
  const sum = (lines: string[], k: 'a' | 'b' | 'd') =>
    lines.reduce((x, l) => x + (cells.get(l)?.[k] ?? 0n), 0n);
  const t12 = { a: sum(REVENUE, 'a'), b: sum([...REVENUE, '7'], 'b') };
  const t24 = {
    a: sum(OPERATING, 'a'),
    b: sum(OPERATING, 'b'),
    d: sum(OPERATING, 'd'),
  };
  const l25 = cells.get('25');
  const t26 = {
    a: t24.a + (l25?.a ?? 0n),
    b: t24.b,
    d: t24.d + (l25?.d ?? 0n),
  };
  const t27b = t12.b - t26.b < 0n ? 0n : t12.b - t26.b;
  const difference =
    revenueBooks -
    (t12.a + unplacedIncome + unrealized) +
    (expensesBooks - (t26.a + unplacedExpenses));
  const s_ = (v: bigint | null | undefined) =>
    v === null || v === undefined ? null : fromCents(v);
  const partI = PART_I_ORDER.map((line) => {
    const x = cells.get(line);
    const total =
      line === '12'
        ? { a: t12.a, b: t12.b, d: null }
        : line === '24'
        ? t24
        : line === '26'
        ? t26
        : line === '27a'
        ? { a: t12.a - t26.a, b: null, d: null }
        : line === '27b'
        ? { a: null, b: t27b, d: null }
        : line === '27c'
        ? { a: null, b: null, d: null }
        : null;
    return {
      line,
      label: PART_I_LINES[line],
      a: s_(total ? total.a : x ? (line === '7' ? null : x.a) : null),
      b: s_(total ? total.b : x?.b ?? null),
      d: s_(total ? total.d : x?.d ?? null),
      accounts: (x?.accounts ?? []).map((y) => ({
        account: y.account,
        a: fromCents(y.a),
        b: s_(y.b),
        d: s_(y.d),
      })),
    };
  }).filter(
    (l) =>
      l.accounts.length ||
      ['7', '12', '24', '25', '26', '27a', '27b', '27c'].includes(l.line)
  );

  // Part II.
  const bal = new Map<
    string,
    {
      start: bigint;
      end: bigint;
      accounts: { account: string; start: string; end: string }[];
    }
  >();
  for (const r of tb) {
    const acc = chart(r.account);
    if (!['Asset', 'Liability', 'Equity'].includes(acc.rootType)) continue;
    const sign = acc.rootType === 'Asset' ? 1n : -1n;
    const start = sign * (c(r.openingDebit) - c(r.openingCredit));
    const end = sign * (c(r.closingDebit) - c(r.closingCredit));
    if (start === 0n && end === 0n) continue;
    if (acc.rootType === 'Equity') continue; // net assets: 29 = 16 − 23
    const line = balanceLine(acc);
    const x = bal.get(line) ?? { start: 0n, end: 0n, accounts: [] };
    x.start += start;
    x.end += end;
    x.accounts.push({
      account: r.account,
      start: fromCents(start),
      end: fromCents(end),
    });
    bal.set(line, x);
  }
  const total = (lines: string[], k: 'start' | 'end') =>
    lines.reduce((x, l) => x + (bal.get(l)?.[k] ?? 0n), 0n);
  const l16 = { start: total(ASSETS, 'start'), end: total(ASSETS, 'end') };
  const l23 = {
    start: total(LIABILITIES, 'start'),
    end: total(LIABILITIES, 'end'),
  };
  // Net assets: what the books hold beyond liabilities (the year's result
  // included); with donor restrictions from 3200's own balance.
  const restricted = tb
    .filter((r) => chart(r.account).numbers.includes('3200'))
    .reduce(
      (x, r) => ({
        start: x.start + c(r.openingCredit) - c(r.openingDebit),
        end: x.end + c(r.closingCredit) - c(r.closingDebit),
      }),
      { start: 0n, end: 0n }
    );
  const l29 = { start: l16.start - l23.start, end: l16.end - l23.end };
  const l25b = restricted;
  const l24 = { start: l29.start - l25b.start, end: l29.end - l25b.end };
  // Column (c): cash at book; investments at the recorded year-end value.
  const values = await investmentValuesOf(ctx, fiscalYear, {
    range,
    today: opts.today,
  });
  const yearEnd = values.months.find((m) => m.asOf === range.toDate) ?? null;
  const investmentsFmv =
    yearEnd && yearEnd.valued
      ? yearEnd.total === null
        ? 0n
        : toCents(yearEnd.total)
      : null;
  const fmvOf = (line: string): bigint | null => {
    const x = bal.get(line);
    if (line === '1' || line === '2') return x?.end ?? 0n;
    if (line === '13') return x ? investmentsFmv : 0n;
    return x && x.end !== 0n ? null : 0n;
  };
  const assetFmv = ASSETS.map(fmvOf);
  const l16c = assetFmv.some((v) => v === null)
    ? null
    : assetFmv.reduce<bigint>((x, v) => x + (v as bigint), 0n);
  const partII = PART_II_ORDER.map((line) => {
    const x = bal.get(line);
    const totals: Record<string, { start: bigint; end: bigint }> = {
      '16': l16,
      '23': l23,
      '24': l24,
      '25': l25b,
      '29': l29,
      '30': { start: l23.start + l29.start, end: l23.end + l29.end },
    };
    const t = totals[line] ?? (x ? { start: x.start, end: x.end } : null);
    const isAsset = ASSETS.includes(line) || line === '16';
    return {
      line,
      label: PART_II_LINES[line],
      start: s_(t?.start ?? null),
      end: s_(t?.end ?? null),
      fairValue: isAsset ? s_(line === '16' ? l16c : fmvOf(line)) : null,
      accounts: x?.accounts ?? [],
    };
  }).filter(
    (l) =>
      l.accounts.length || ['16', '23', '24', '25', '29', '30'].includes(l.line)
  );

  const approvedUnpaid = bal.get('18')?.end ?? 0n;
  const xiv = await grantsPartXIV(fyo, range.fromDate, range.toDate);
  const xivRow = (r: typeof xiv.paid[number]) => ({
    grant: r.grant,
    recipient: r.recipient,
    relationship: r.relationship,
    recipientStatus: r.recipientStatus,
    purpose: r.purpose,
    amount: fromCents(toCents(r.amount.round(2).toString())),
  });
  const unlinked = await unlinkedGrantPayments(ctx, rows, range);
  const due = dueDate(range.toDate);
  const toDistribute =
    dist.partXII.line6f === null ? 0n : toCents(dist.partXII.line6f);
  const nextEnd = (() => {
    const m = /To distribute by (\d{4}-\d{2}-\d{2})/.exec(dist.headline);
    if (m) return m[1];
    const n = /nothing more to distribute by (\d{4}-\d{2}-\d{2})/.exec(
      dist.headline
    );
    return n ? n[1] : '';
  })();
  return {
    status: 'preview' as const,
    statusNote: FORM_990PF_PREVIEW_NOTE,
    fiscalYear,
    fromDate: range.fromDate,
    toDate: range.toDate,
    headline: summaryHeadline(
      fiscalYear,
      toCents(excise.tax),
      { decided: dist.decided, toDistribute, by: nextEnd },
      today
    ),
    dueDate: due,
    dueWords: dueWords(due, today),
    partI: {
      lines: partI,
      columnC: COLUMN_C_PART_I,
      unplaced,
      notOnPartI,
      check: {
        revenue: fromCents(revenueBooks),
        expenses: fromCents(expensesBooks),
        difference: fromCents(difference),
        words: checkWords(fiscalYear, revenueBooks, expensesBooks, difference, {
          revenueOnPartI: t12.a,
          revenueToPlace: unplacedIncome,
          unrealized,
          expensesOnPartI: t26.a,
          expensesToPlace: unplacedExpenses,
        }),
      },
      netInvestmentIncomeMatches:
        fromCents(t27b) === excise.netInvestmentIncome,
    },
    partII: {
      lines: partII,
      fairValueWords: fairValueWords(
        range.toDate,
        investmentsFmv,
        bal.has('13')
      ),
    },
    partsIVandV: {
      capitalGain: excise.capitalGain,
      netInvestmentIncome: excise.netInvestmentIncome,
      tax: excise.tax,
      rate: excise.rate,
      headline: excise.headline,
    },
    partsIXtoXII: {
      decided: dist.decided,
      headline: dist.headline,
      reason: dist.reason,
      partIX: dist.partIX,
      partX: dist.partX,
      partXI: dist.partXI,
      partXII: dist.partXII,
      warnings: dist.warnings,
      recordAt: dist.recordAt,
    },
    partXIV: {
      paid: fromCents(grantsPaid),
      approvedNotPaid: fromCents(approvedUnpaid),
      words: partXIVWords(grantsPaid, approvedUnpaid),
      // 105-2a's Grant record: lines 3a and 3b, each grant with its
      // recipient, relationship, status and purpose.
      line3a: xiv.paid.map(xivRow),
      line3b: xiv.approvedNotPaid.map(xivRow),
      line3bWords: partXIV3bWords(fiscalYear),
      tieWords: partXIVTieWords(
        xiv.paid.reduce(
          (t, g) => t + toCents(g.amount.round(2).toString()),
          0n
        ),
        unlinked.total,
        grantsPaid
      ),
      unlinked: unlinked.count
        ? {
            count: unlinked.count,
            total: fromCents(unlinked.total),
            words: unlinkedGrantWords(
              unlinked.count,
              fiscalYear,
              unlinked.total
            ),
          }
        : null,
    },
    notInSummary: NOT_IN_SUMMARY,
  };
}

export type Form990pfSummary = Awaited<ReturnType<typeof form990pfSummaryOf>>;

/** #94's shape: the preview line, key/value rows, then the parts' rows. */
export function form990pfCsv(r: Form990pfSummary): string {
  const keys: [string, string | null][] = [
    ['fiscalYear', r.fiscalYear],
    ['dueDate', r.dueDate],
    ['exciseTax', r.partsIVandV.tax],
    ['distributableAmount', r.partsIXtoXII.partX.line7],
    ['toDistributeByEndOfNextYear', r.partsIXtoXII.partXII.line6f],
    ['decided', String(r.partsIXtoXII.decided)],
  ];
  return [
    csvLine([r.statusNote]),
    csvLine(['key', 'value']),
    ...keys.map((k) => csvLine(k)),
    csvLine(['part', 'line', 'label', 'column', 'amount', 'accounts']),
    ...r.partI.lines.flatMap((l) =>
      (['a', 'b', 'd'] as const)
        .filter((k) => l[k] !== null)
        .map((k) =>
          csvLine([
            'I',
            l.line,
            l.label,
            k,
            l[k],
            l.accounts.map((x) => x.account).join('; '),
          ])
        )
    ),
    ...r.partI.unplaced.map((u) =>
      csvLine(['I', 'unplaced', UNPLACED_LABEL, 'a', u.amount, u.account])
    ),
    ...r.partI.notOnPartI.map((u) =>
      csvLine([
        'I',
        'not on Part I',
        NOT_ON_PART_I_LABEL,
        'a',
        u.amount,
        u.account,
      ])
    ),
    ...r.partII.lines.flatMap((l) =>
      [
        ['a', l.start],
        ['b', l.end],
        ['c', l.fairValue],
      ]
        .filter(([, v]) => v !== null)
        .map(([k, v]) =>
          csvLine([
            'II',
            l.line,
            l.label,
            k,
            v,
            l.accounts.map((x) => x.account).join('; '),
          ])
        )
    ),
    ...(['line3a', 'line3b'] as const).flatMap((k) =>
      r.partXIV[k].map((g) =>
        csvLine([
          'XIV',
          k === 'line3a' ? '3a' : '3b',
          partXIVLabel(g),
          '',
          g.amount,
          g.grant,
        ])
      )
    ),
    ...(r.partXIV.unlinked
      ? [
          csvLine([
            'XIV',
            'not linked',
            "Grant payments with no grant record: your preparer's",
            '',
            r.partXIV.unlinked.total,
            '',
          ]),
        ]
      : []),
    ...(
      [
        ['IX', '1a', r.partsIXtoXII.partIX.line1a],
        ['IX', '1b', r.partsIXtoXII.partIX.line1b],
        ['IX', '6', r.partsIXtoXII.partIX.line6],
        ['X', '7', r.partsIXtoXII.partX.line7],
        ['XI', '4', r.partsIXtoXII.partXI.line4],
        ['XII', '6e', r.partsIXtoXII.partXII.line6e],
        ['XII', '6f', r.partsIXtoXII.partXII.line6f],
      ] as [string, string, string | null][]
    ).map(([p, l, v]) =>
      csvLine([
        p,
        l,
        distributionLineTitles(r.fiscalYear)[`${p} ${l}`],
        '',
        v,
        '',
      ])
    ),
    '',
  ].join('\n');
}

const summaryInput = s.object({
  fiscalYear: s.string({
    pattern: /^\d{4}$/,
    patternHint: 'the calendar year the fiscal year begins in, e.g. 2026',
    description: 'The fiscal year, by the calendar year it begins in.',
  }),
  format: s.optional(
    s.enum(
      ['json', 'csv'] as const,
      '"json" (default). "csv": the summary for a preparer in `csv`, the preview line first, then key/value rows and the parts\' rows.'
    )
  ),
});

export const getForm990pfSummary: ReadTool = {
  name: 'get_form_990pf_summary',
  kind: 'read',
  description:
    '#105 (US private foundations, preview): the Form 990-PF summary for a fiscal year. Part I by account: column (a) revenue and expenses (income by number: 41xx on 1, 4910 on 3, 4911 on 4, 4941 on 6a, 42xx/43xx/4920/4930 on 11; 4950 unrealized not on Part I; expenses: salaries 5100/6100/7100 on 14, 6200/6500 on 16c, 6600 on 18, 6400 on 19, 5300/6300 on 20, other 5xxx–8xxx on 23, 5500 on 25), column (b) investment income and expenses (get_form_990pf_excise_tax), column (d) the charitable disbursements on the cash basis (get_form_990pf_distribution\'s Part XI), `unplaced` accounts listed for the preparer, and `check` against the trial balance. Part II: book values at the year\'s start and end by line, column (c) for cash and for investments at the recorded year-end value (else empty, with where to record it). Parts IV–V (the excise tax), IX–XII (the minimum distribution), Part XIV: the totals from the books, `line3a` (each Grant record\'s payments in the year) and `line3b` (each grant approved in the year with what\'s left at its end), each with the recipient, relationship, status and purpose, and `unlinked` (grant payments no Grant record holds, for the preparer to list), `dueDate` and `dueWords`, `notInSummary`. Read only. Refused as get_form_990pf_distribution. "Preview: review with a US preparer. Not a filing." format "csv": the summary in `csv`.',
  input: summaryInput,
  async run(ctx, input) {
    const args = input as InferShape<typeof summaryInput.shape>;
    const r = await form990pfSummaryOf(ctx, args.fiscalYear);
    if (args.format !== 'csv') return r;
    return { status: r.status, statusNote: r.statusNote, csv: form990pfCsv(r) };
  },
};
