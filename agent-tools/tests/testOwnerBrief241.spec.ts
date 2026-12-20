/**
 * Issue 241 round 1: get_owner_brief and its lines (research/advisory/
 * 06-spec-packs.md, revision 3; the lead's LEAD-OK-241.md). Checks 1, 2, 9,
 * 12 and 13 on the brief, as master stands.
 *
 * Company L (Singapore, SGD, calendar year), the spec's 6.1, by the core's
 * own documents. Capital and reserves are on the chart's Equity accounts
 * (Share Capital 100,000, Retained Earnings 189,515), not under
 * Liabilities > Capital Account (lead, Q1; the chart is #243). All names
 * and figures are made up (rule 9).
 *
 *   Opening Entry 2026-01-01: Bank 63,565; Debtors 220,000; Stock in Hand
 *     150,000; Prepayments 18,000; Plant and Machinery 800,000 less
 *     AccDep 200,000; Creditors 105,000; Accr-Sundry 7,000; Accr-CPF 9,250;
 *     GST-Output 28,800; Income Tax Payable 12,000; Secured Loans 120,000;
 *     Loans-Non Current 480,000; Share Capital 100,000; Retained Earnings
 *     189,515. The opening debtors and creditors name no party: they are
 *     settled by journal entry in the year and are in no open item.
 *   The year (journal entries unless named): payroll 25,000 a month (net
 *     20,000 on the 25th, CPF 9,250 to Accr-CPF, paid on the 14th next
 *     month); rent 8,000 on the 1st; Bank D's four repayments (30,000 +
 *     9,000 interest) on 15 Feb, May, Aug, Nov and the 120,000
 *     reclassification on 12-31; depreciation 100,000; income tax 13,515;
 *     JV-0590's 8,000 accrual; stock up 10,000; cash sales and purchases
 *     with GST each quarter (Q4: 560,000 and 210,000, so GST-Output is
 *     31,500 at the end), the quarter's net paid the month after, and
 *     150,088 of purchases without GST in November; other expenses 53,000
 *     (18,000 prepaid, 16,678 in May, 10,322 in November, 8,000 JV-0590).
 *   Invoices: C1, C2 and C3 each paid three invoices of 10,000 in the
 *     summer (C1 on the due date, C2 20 days late, C3 10 days late); open
 *     at 12-31: C1 40,000 due 12-09 (22 days overdue: group A), C2 25,000
 *     due 12-21 (10 days, within its 20: group B), C3 18,000 due 2027-01-05
 *     (its 10 days' delay: group C), O 34,100, 60,000, 40,000 and 22,900
 *     due 02-10, 02-26, 03-10, 04-09. Bills: 60,000 due 01-15, 50,000 due
 *     02-12, S9's two of 3,270 (one likely duplicate for #237; no GST line) and
 *     1,195 due 04-15. Three draft bills wait for approval.
 *   Recurring templates from 2027: rent on the 1st, CPF on the 14th, net
 *     wages on the 25th, Bank D's 37,000 every 3 months from 02-15, and
 *     the retainer to R, 32,700 on the 1st with 14 days' terms.
 *   So at 12-31: Bank 180,000 (150,000 at 09-30), the forecast's rows of
 *   6.1, and the balance sheet of 6.1 (the year was laid out first in
 *   python, with Decimal, and the first test checks it in the books).
 *
 * L2: the same books plus a dividend on 12-31, Dr Retained Earnings
 *   110,000, Cr Bank 110,000 (cash 70,000; every row 110,000 lower).
 * T (Vietnam, Circular 99): books from 2026-12-01, a December insurance
 *   accrual (3383) due 2027-01-31: D3 at asOf 2027-01-26, and the 3-month
 *   key figures refused TOO_FEW_MONTHS (a REFUSED line, the rest stands).
 */
import type { Fyo } from 'fyo';
import { companyTodaySync } from 'models/companyTimeZone';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { AgentToolError } from '../errors';
import { setCovenants } from '../covenants';
import { PackBuilder } from '../packs/lines';
import {
  AS_OF,
  companyL,
  counts,
  inZone,
  je,
  line,
  opened,
  read,
} from './companyL241';
import { checkEquality } from './packEquality';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const brief = (fyo: Fyo, input: Record<string, unknown> = { asOf: AS_OF }) =>
  read(fyo, 'get_owner_brief', input);

/* ------------------------------------------------------------------ */
/* Company L                                                           */
/* ------------------------------------------------------------------ */

let l: Fyo;
let lBrief: Any;

test('L: the books of 6.1 (balance sheet, profit and cash at 09-30)', async (t) => {
  l = await companyL();
  const bs = await read(l, 'get_balance_sheet', { date: AS_OF });
  t.deepEqual(
    [bs.totalAsset, bs.totalLiability, bs.totalEquity].map(String),
    ['1100000.00', '660000.00', '440000.00'],
    "assets 1,100,000 = liabilities 660,000 + equity 440,000 (Share Capital, Retained Earnings and the year's profit)"
  );
  const pl = await read(l, 'get_profit_and_loss', {
    fromDate: '2026-01-01',
    toDate: AS_OF,
    periodicity: 'none',
  });
  t.equal(String(pl.netProfit.total), '150485.00', 'net profit 150,485');
  const f = await read(l, 'get_cash_forecast', {
    asOf: '2026-09-30',
    horizon: '13weeks',
  });
  t.equal(f.openingCash, '150000.00', 'cash 150,000 at 09-30');
});

test("check 2: L's brief at 2026-12-31, the lines of 6.2 built on master", async (t) => {
  lBrief = await brief(l);
  t.equal(lBrief.asOf, AS_OF);
  t.equal(lBrief.currency, 'SGD');
  t.equal(
    line(lBrief, 'cash.now').value,
    '180000.00',
    "cash now 180,000: the forecast's openingCash"
  );
  t.deepEqual(line(lBrief, 'cash.now').source, {
    tool: 'get_cash_forecast',
    input: { asOf: AS_OF, horizon: '13weeks', timing: 'dueDate' },
    path: 'openingCash',
  });
  t.deepEqual(
    Array.from({ length: 13 }, (_, i) => line(lBrief, `cash.week[${i}]`).value),
    [
      '172000.00',
      '190000.00',
      '153450.00',
      '153450.00',
      '133450.00',
      '125450.00',
      '100300.00',
      '96000.00',
      '136000.00',
      '128000.00',
      '158750.00',
      '191450.00',
      '171450.00',
    ],
    'the 13 rows of 6.1'
  );
  const lowest = line(lBrief, 'cash.lowestWeek');
  t.deepEqual(
    [lowest.value, lowest.chosen, lowest.detail],
    [
      '96000.00',
      'cash.week[7]',
      { fromDate: '2027-02-15', toDate: '2027-02-21' },
    ],
    "the lowest week is row 8, 15–21 Feb 2027, at 96,000 (the forecast's own row)"
  );
  t.equal(
    lowest.sentence.en,
    'Lowest week ahead: 15 Feb–21 Feb 2027, closing cash 96,000 (tax payments are not included)'
  );
  t.deepEqual(
    [
      line(lBrief, 'cash.runway').value,
      line(lBrief, 'cash.runway').source.input,
    ],
    ['notBurning', { asOf: AS_OF, months: 3 }],
    'runway not burning (key figures over 3 months)'
  );
  t.deepEqual(
    [0, 1, 2].map((i) => {
      const x = line(lBrief, `chase.item[${i}]`);
      return [x.detail.party, x.value, x.detail.group, x.detail.daysOverdue];
    }),
    [
      ['Customer C1', '40000.00', 'A', 22],
      ['Customer C2', '25000.00', 'B', 10],
      ['Customer C3', '18000.00', 'C', 0],
    ],
    'chase C1 (A, 22 days, later than usual), C2 (B), C3 (C, due 5 Jan)'
  );
  t.equal(
    line(lBrief, 'chase.item[0]').sentence.en,
    'Customer C1 40,000 (' +
      line(lBrief, 'chase.item[0]').detail.invoice +
      ', group A, 22 days overdue, later than usual)'
  );
  t.equal(
    line(lBrief, 'chase.item[2]').sentence.en,
    'Customer C3 18,000 (' +
      line(lBrief, 'chase.item[2]').detail.invoice +
      ', group C, due Tue 5 Jan, usually paid late)'
  );
  t.equal(line(lBrief, 'chase.more').value, 0, '"more" = 0');
  t.equal(line(lBrief, 'chase.total').value, '83000.00', 'chase total 83,000');
  t.deepEqual(
    [
      line(lBrief, 'waiting.approvals').value,
      line(lBrief, 'waiting.batches').value,
      line(lBrief, 'waiting.total').value,
    ],
    [3, 0, '3'],
    '3 approvals and 0 batches wait'
  );
  const named = line(lBrief, 'waiting.approval[0]');
  t.deepEqual(
    named.sentence,
    {
      en: `bill ${named.value}, to post`,
      vi: `hoá đơn mua vào ${named.value}, chờ ghi sổ`,
    },
    "the first three named, in the owner's words"
  );
  t.deepEqual(
    lBrief.decisions.map((d: Any) => d.rule),
    ['D2', 'D4', 'D5'],
    "D2, D4 and D5, in that order (D1 waits for round 2's minimum cash; D3 does not fire)"
  );
  // Issue 237 round 2: the journal entries this company's books were written
  // with outside the tools (origin unknown, nothing attached) are read by
  // the manual-entry rules, so the count is the log's, added.
  const fLog = await read(l, 'get_control_findings', {
    fromDate: '2026-01-01',
    toDate: AS_OF,
    status: 'open',
  });
  const openTotal = Object.values(fLog.counts as Record<string, Any>).reduce(
    (n: number, c: Any) => n + c.open,
    0
  );
  t.ok(openTotal > 1, `${openTotal} open findings in the log`);
  t.deepEqual(
    lBrief.decisions.map((d: Any) => d.sentence.en),
    [
      'Chase Customer C1, Customer C2 and Customer C3 (total 83,000).',
      `Review ${openTotal} control findings.`,
      '3 items wait for your approval.',
    ]
  );
  t.deepEqual(
    lBrief.decisions.map((d: Any) => d.sentence.vi),
    [
      'Đòi nợ Customer C1, Customer C2 và Customer C3 (tổng 83.000).',
      `Xem lại ${openTotal} phát hiện kiểm soát.`,
      '3 mục đang chờ bạn duyệt.',
    ]
  );
  t.notOk(lBrief.nothingToDecide);
  // Findings: S9's two bills of 3,270, three days apart, are one likely
  // duplicate (#237 round 1); round 2's rules add the journal entries.
  const findingsIn = { fromDate: '2026-01-01', toDate: AS_OF, status: 'open' };
  t.deepEqual(
    line(lBrief, 'findings.open.DUPLICATE_BILL').source,
    {
      tool: 'get_control_findings',
      input: findingsIn,
      path: 'counts.DUPLICATE_BILL.open',
    },
    'findings over the 365 days ending asOf'
  );
  t.deepEqual(
    [
      'findings.open.DUPLICATE_BILL',
      'findings.open.DUPLICATE_PAYMENT',
      'findings.total',
    ].map((id) => line(lBrief, id).value),
    [1, 0, String(openTotal)],
    '1 duplicate bill, 0 duplicate payments; the total is every rule’s'
  );
  const dup = line(lBrief, 'findings.item[0]');
  const s9 = dup.detail.subject.map((x: Any) => x.name);
  t.deepEqual(
    [
      dup.detail.rule,
      dup.detail.strength,
      dup.detail.subject.map((x: Any) => [x.party, x.amount]),
    ],
    [
      'DUPLICATE_BILL',
      'likely',
      [
        ['Supplier S9', '3270.00'],
        ['Supplier S9', '3270.00'],
      ],
    ],
    "S9's two bills"
  );
  t.deepEqual(dup.sentence, {
    en: `Likely duplicate bills: ${s9[0]} and ${s9[1]} from Supplier S9, 3,270 each`,
    vi: `Nghi trùng hoá đơn mua vào: ${s9[0]} và ${s9[1]} của Supplier S9, mỗi chứng từ 3.270`,
  });
  // Verifier r1 S4: why a bill can't be checked exactly is said in words,
  // its code beside them.
  const cannot = lBrief.unknowns.filter((u: Any) =>
    u.source?.path?.startsWith('cannotCheck.')
  );
  t.ok(cannot.length >= 1, "findings' cannotCheck is in the unknowns");
  t.notOk(
    cannot.some((u: Any) => /\bno[A-Z]/.test(u.sentence.en + u.sentence.vi)),
    'no code in the words'
  );
  t.deepEqual(
    ['findings.item[2]', 'findings.item[3]'].map((id) =>
      lBrief.lines.some((x: Any) => x.id === id)
    ),
    [true, false],
    'the first three findings named'
  );
  const third = line(lBrief, 'findings.item[2]');
  t.notOk(
    /[A-Z]{3,}_/.test(third.sentence.en + third.sentence.vi),
    `a round 2 finding in words, no rule code: ${third.sentence.en}`
  );
  const f = await read(l, 'get_cash_forecast', {
    asOf: AS_OF,
    horizon: '13weeks',
  });
  const fromForecast = lBrief.unknowns.filter(
    (u: Any) => u.source?.tool === 'get_cash_forecast'
  );
  t.deepEqual(
    fromForecast.map((u: Any) => u.quote ?? u.sentence.en),
    f.cannotKnow,
    "the unknowns quote the forecast's cannotKnow, whole (its text beside the words)"
  );
  t.deepEqual(
    fromForecast
      .filter(
        (u: Any) =>
          u.sentence.en === u.sentence.vi ||
          /asOf|onAccount|in no row|the ties/.test(
            u.sentence.en + u.sentence.vi
          )
      )
      .map((u: Any) => u.sentence.en),
    [],
    "round 3 (Product/UX): in the owner's words, en and vi, no internal names"
  );
  // #241 follow-up: the tax calendar's notes too (a vi pack quoted English).
  const fromTax = lBrief.unknowns.filter(
    (u: Any) =>
      u.source?.tool === 'get_tax_calendar' &&
      String(u.source.path).startsWith('cannotKnow')
  );
  const tc = await read(l, 'get_tax_calendar', fromTax[0].source.input);
  t.deepEqual(
    [
      fromTax.map((u: Any) => u.quote ?? u.sentence.en),
      fromTax
        .filter(
          (u: Any) =>
            u.sentence.en === u.sentence.vi || /asOf/.test(u.sentence.en)
        )
        .map((u: Any) => u.sentence.en),
    ],
    [tc.cannotKnow, []],
    "Singapore's tax calendar notes: the source's text kept as quote, said in the owner's words, en and vi"
  );
});

test("check 9: spendable is read (#235 round 3); Singapore's tax is read (#235 round 2); with no saved set, no covenant line; nothing stands in", async (t) => {
  const sp = line(lBrief, 'cash.spendable');
  t.deepEqual(
    [sp.status, sp.source.tool, sp.source.path, Object.keys(sp.detail)],
    [
      'available',
      'get_tax_calendar',
      'spendable.spendable',
      ['cash', 'total', 'dueWithin30', 'unknown'],
    ],
    'spendable: the calendar’s block (#235 round 3)'
  );
  const n = sp.detail.unknown.length;
  t.ok(
    n === 0
      ? !/can't be sized/.test(sp.sentence.en)
      : sp.sentence.en.includes(
          `; ${n} tax ${
            n === 1 ? 'item' : 'items'
          } can't be sized yet, so it may be lower by ${
            n === 1 ? 'it' : 'them'
          }`
        ) && sp.sentence.vi.includes(`; ${n} khoản thuế chưa xác định`),
    `lead r3 S4 (b): read without facts, it says how many items can't be sized (${n})`
  );
  t.deepEqual(
    [
      lBrief.lines.filter((x: Any) => x.id.startsWith('covenants.')).length,
      lBrief.covenants,
      lBrief.sections.find((x: Any) => x.id === 'covenants').lines,
      lBrief.decisions.some((d: Any) => d.rule === 'D6'),
    ],
    [0, [], [], false],
    'no saved set: no covenant line, no test, no D6 (round 2b)'
  );
  t.notOk(
    lBrief.lines.some((x: Any) => x.id === 'tax.obligations'),
    "Singapore's tax: read from get_tax_calendar (#235 round 2), not NOT_BUILT"
  );
  t.ok(
    lBrief.unknowns.some(
      (u: Any) =>
        u.source?.tool === 'get_tax_calendar' &&
        /^GST: not known \(the GST accounting period/.test(u.sentence.en)
    ),
    "the calendar's unknown GST period is in what we don't know"
  );
  t.deepEqual(
    lBrief.unknowns
      .filter((u: Any) => u.from === 'line')
      .map((u: Any) => u.line),
    [],
    "each unavailable line is in what we don't know"
  );
  t.deepEqual(
    lBrief.sections.map((s: Any) => s.id),
    ['cash', 'chase', 'tax', 'findings', 'waiting', 'covenants'],
    'the sections of 4.3'
  );
});

test("check 1: L's brief, every line equal to its source or its formula", async (t) => {
  const n = await checkEquality(t, l, lBrief, 'L');
  t.ok(n >= 25, `${n} lines`);
});

test('check 12: the brief writes nothing', async (t) => {
  const before = await counts(l);
  await brief(l);
  await brief(l, {});
  t.deepEqual(await counts(l), before, "every table's row count unchanged");
});

test('check 13: the same brief in Ho Chi Minh City and Los Angeles', async (t) => {
  const a = await inZone('Asia/Ho_Chi_Minh', () => brief(l));
  const b = await inZone('America/Los_Angeles', () => brief(l));
  t.equal(JSON.stringify(a), JSON.stringify(b), 'byte for byte');
  t.equal(JSON.stringify(a), JSON.stringify(lBrief), 'and as read first');
});

test("asOf defaults to the company's today", async (t) => {
  const r = await brief(l, {});
  t.equal(r.asOf, companyTodaySync(l));
});

/* ------------------------------------------------------------------ */
/* Company L2: the dividend                                            */
/* ------------------------------------------------------------------ */

test('L2: D1 fires below 0, in the week of 15 February', async (t) => {
  const l2 = await companyL({ dividend: true });
  const r = await brief(l2);
  t.equal(line(r, 'cash.now').value, '70000.00', 'cash 70,000');
  t.equal(line(r, 'cash.week[0]').value, '62000.00', 'row 1 62,000');
  t.deepEqual(
    [line(r, 'cash.lowestWeek').value, line(r, 'cash.lowestWeek').chosen],
    ['-14000.00', 'cash.week[7]'],
    'row 8 at −14,000, the lowest'
  );
  t.deepEqual(
    r.decisions.map((d: Any) => d.rule),
    ['D1', 'D2', 'D4', 'D5']
  );
  t.deepEqual(r.decisions[0], {
    rule: 'D1',
    lines: ['cash.lowestWeek'],
    sentence: {
      en: 'Cash falls to −14,000 in the week of 15 Feb, below 0: plan now.',
      vi: 'Tiền giảm còn −14.000 trong tuần từ 15/02, dưới 0: cần lên kế hoạch ngay.',
    },
  });
  await checkEquality(t, l2, r, 'L2');
});

/* ------------------------------------------------------------------ */
/* Company T: Vietnam                                                  */
/* ------------------------------------------------------------------ */

let tv: Fyo;

/** The first leaf numbered under `prefix` ("411" → 41111 …); the bank by type. */
async function leaf(fyo: Fyo, prefix: string) {
  const rows = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber', 'accountType'],
    filters: { isGroup: false },
    orderBy: 'accountNumber',
    order: 'asc',
  })) as { name: string; accountNumber?: string; accountType?: string }[];
  const hit =
    prefix === 'bank'
      ? rows.find((r) => r.accountType === 'Bank')
      : rows.find((r) => String(r.accountNumber ?? '').startsWith(prefix));
  if (!hit) throw new Error(`no leaf under ${prefix}`);
  return hit.name;
}

test('T (Vietnam): the tax lines come from #235 r1, D3 within 7 days; a refused source stands alone', async (t) => {
  tv = getTestFyo();
  opened.push(tv);
  const options = await resolveSetupWizardOptions(tv, {
    companyName: 'Công ty Mẫu Sen Hồng',
    bankName: 'Ngân hàng Mẫu',
    country: 'Vietnam',
    currency: 'VND',
    organizationType: 'tt99',
    fiscalYearStart: '2026-01-01',
  } as Any);
  await setupInstance(':memory:', options, tv);
  const a = (n: string) => leaf(tv, n);
  await je(
    tv,
    '2026-12-01',
    [
      [await a('bank'), 500_000_000, 0],
      [await a('411'), 0, 500_000_000],
    ],
    'Opening Entry'
  );
  await je(tv, '2026-12-31', [
    [await a('6427'), 20_000_000, 0],
    [await a('3383'), 0, 3_500_000],
    [await a('3341'), 0, 16_500_000],
  ]);
  const asOf = '2027-01-26';
  const r = await brief(tv, { asOf });
  t.notOk(
    r.lines.some((x: Any) => x.id === 'tax.obligations'),
    'Vietnam: not NOT_BUILT'
  );
  const due = r.lines.filter((x: Any) => x.id.startsWith('tax.due'));
  t.ok(due.length >= 1, `${due.length} obligation(s) due within 30 days`);
  const bhxh = due.find(
    (x: Any) => x.detail.kind === 'insurance' && x.value === '3500000.00'
  );
  t.ok(bhxh, "December's insurance, 3,500,000");
  t.equal(
    bhxh?.detail.date.used,
    '2027-01-31',
    'due 2027-01-31, as the calendar dates it'
  );
  const d3 = r.decisions.filter((d: Any) => d.rule === 'D3');
  t.ok(
    d3.some((d: Any) => d.lines[0] === bhxh?.id),
    'D3 fires on it'
  );
  t.deepEqual(
    bhxh?.sentence,
    {
      en: 'social, health and unemployment insurance for Dec 2026: 3,500,000, due Sun 31 Jan 2027',
      vi: 'BHXH, BHYT, BHTN tháng 12/2026: 3.500.000, hạn Chủ nhật 31/01/2027',
    },
    'its words, from its kind and period'
  );
  t.deepEqual(
    d3.find((d: Any) => d.lines[0] === bhxh?.id)?.sentence,
    {
      en: 'Pay social, health and unemployment insurance for Dec 2026 3,500,000 by Sun 31 Jan 2027.',
      vi: 'Nộp BHXH, BHYT, BHTN tháng 12/2026 3.500.000 trước Chủ nhật 31/01/2027.',
    },
    'D3, with its weekday date'
  );
  const runway = line(r, 'cash.runway');
  t.deepEqual(
    [runway.status, runway.reason, runway.code],
    ['unavailable', 'REFUSED', 'TOO_FEW_MONTHS'],
    'the key figures refuse TOO_FEW_MONTHS: the runway line is REFUSED with the code'
  );
  t.equal(
    runway.sentence.en,
    'Runway: not available, the source refused (TOO_FEW_MONTHS)',
    'and says why'
  );
  t.equal(
    line(r, 'chase.more').sentence.en,
    'Nothing to chase this week',
    'an empty chase list says so'
  );
  t.equal(
    line(r, 'cash.now').status,
    'available',
    'and the rest of the brief stands'
  );
  t.ok(
    r.unknowns.some((u: Any) => u.line === 'cash.runway'),
    "in what we don't know"
  );
  t.ok(
    r.unknowns.some((u: Any) => u.source?.tool === 'get_tax_calendar'),
    "with the tax calendar's own cannotKnow quoted"
  );
  t.deepEqual(
    r.unknowns
      .filter(
        (u: Any) =>
          u.source?.tool === 'get_tax_calendar' &&
          String(u.source.path).startsWith('cannotKnow') &&
          (u.sentence.en === u.sentence.vi || !u.quote)
      )
      .map((u: Any) => u.sentence.en),
    [],
    "Vietnam's tax calendar notes in the owner's words, en and vi (#241 follow-up)"
  );
  await checkEquality(t, tv, r, 'T');

  // Verifier r1 S3: past its due date the obligation is late, not due "by".
  const late = await brief(tv, { asOf: '2027-02-03' });
  const lateBhxh = late.lines.find(
    (x: Any) =>
      x.id.startsWith('tax.due') &&
      x.detail.kind === 'insurance' &&
      x.value === '3500000.00'
  );
  t.equal(lateBhxh?.detail.status, 'overdue', 'at 2027-02-03 it is overdue');
  t.deepEqual(
    late.decisions.find((d: Any) => d.lines[0] === lateBhxh?.id)?.sentence,
    {
      en: 'Pay social, health and unemployment insurance for Dec 2026 3,500,000, overdue since Sun 31 Jan 2027.',
      vi: 'Nộp BHXH, BHYT, BHTN tháng 12/2026 3.500.000, quá hạn từ Chủ nhật 31/01/2027.',
    },
    'D3 on an overdue obligation says since when, as its line does'
  );
  await checkEquality(t, tv, late, 'T late');
});

test("6.2 D1: below Bank D's saved minimum cash of 100,000 (round 2a)", async (t) => {
  const saved = await setCovenants(l, {
    lender: 'Bank D',
    covenants: [
      {
        measure: 'currentRatio',
        comparator: '>=',
        threshold: '1.50',
        testFrequency: 'quarterly',
      },
      {
        measure: 'debtToEquity',
        comparator: '<=',
        threshold: '2.00',
        testFrequency: 'quarterly',
      },
      {
        measure: 'dscr',
        comparator: '>=',
        threshold: '1.25',
        testFrequency: 'quarterly',
      },
      {
        measure: 'minimumCash',
        comparator: '>=',
        threshold: '100000',
        testFrequency: 'monthly',
      },
    ],
    loanAccounts: ['Secured Loans', 'Loans-Non Current'],
    interestAccounts: ['Interest on Loan'],
    approverId: 'Owner (synthetic)',
    approverKind: 'human',
    reason: "Bank D's facility letter (synthetic)",
  });
  t.ok(
    saved.changed && /^APA-\d+$/.test(String(saved.actionId)),
    'saved by the owner'
  );
  const r = await brief(l);
  const min = line(r, 'covenants.minimumCash[0]');
  t.deepEqual(
    [min.value, min.source.path, min.detail.lender, min.detail.actionId],
    ['100000', 'sets[0].covenants[3].threshold', 'Bank D', saved.actionId],
    "the minimum, from the owner's saved set, with its version"
  );
  t.deepEqual(min.sentence, {
    en: "Bank D's minimum cash: 100,000",
    vi: 'Mức tiền tối thiểu của Bank D: 100.000',
  });
  const d1 = r.decisions.find((d: Any) => d.rule === 'D1');
  t.deepEqual(
    d1?.lines,
    ['cash.lowestWeek', 'covenants.minimumCash[0]'],
    'D1 rests on both'
  );
  t.deepEqual(
    d1?.sentence,
    {
      en: "Cash falls to 96,000 in the week of 15 Feb, below your bank's minimum of 100,000: plan now.",
      vi: 'Tiền giảm còn 96.000 trong tuần từ 15/02, dưới mức tối thiểu ngân hàng yêu cầu là 100.000: cần lên kế hoạch ngay.',
    },
    "6.2's D1"
  );
  t.deepEqual(
    r.decisions.map((d: Any) => d.rule),
    ['D1', 'D2', 'D4', 'D5'],
    'D1 first'
  );
  t.ok(
    r.sections
      .find((x: Any) => x.id === 'covenants')
      .lines.includes('covenants.minimumCash[0]'),
    'in the covenants section'
  );
  await checkEquality(t, l, r, 'L with Bank D');
  // Round 2b: each covenant at its last test, and minimum cash ahead (6.2).
  t.deepEqual(
    r.covenants.map((c: Any) => [c.measure, c.lastTest, c.status]),
    [
      ['currentRatio', '2026-12-31', 'met'],
      ['debtToEquity', '2026-12-31', 'met'],
      ['dscr', '2026-12-31', 'met'],
      ['minimumCash', '2026-12-31', 'met'],
    ],
    'every covenant at its last test, 2026-12-31: met'
  );
  t.deepEqual(
    line(r, 'covenants.breached').sentence,
    {
      en: 'No covenant is breached at its last test.',
      vi: 'Không cam kết nào bị vi phạm ở lần kiểm tra gần nhất.',
    },
    '6.2: none breached at the last test'
  );
  const ahead = line(r, 'covenants.ahead[0]');
  t.deepEqual(
    [ahead.value, ahead.source.path, ahead.detail],
    [
      '96000.00',
      'rows[7].closingCash',
      { fromDate: '2027-02-15', toDate: '2027-02-21' },
    ],
    "minimum cash breached ahead: the brief's own forecast, row 8"
  );
  t.deepEqual(line(r, 'covenants.ahead[0].shortfall').sentence, {
    en: 'Minimum cash breached ahead, first in week 8 (15 Feb–21 Feb 2027), at 96,000: short by 4,000',
    vi: 'Tiền dưới mức tối thiểu sắp tới, lần đầu ở tuần 8 (15/02–21/02/2027), còn 96.000: thiếu 4.000',
  });
  t.deepEqual(
    r.sections.find((x: Any) => x.id === 'covenants').lines,
    [
      'covenants.minimumCash[0]',
      'covenants.breached',
      'covenants.ahead[0]',
      'covenants.ahead[0].shortfall',
    ],
    'the section: the minimum, none breached, and ahead'
  );
  // A lower minimum than the lowest week: no D1 (cash stays at or above it).
  await setCovenants(l, {
    lender: 'Bank D',
    covenants: [
      {
        measure: 'minimumCash',
        comparator: '>=',
        threshold: '96000',
        testFrequency: 'monthly',
      },
    ],
    approverId: 'Owner (synthetic)',
    approverKind: 'human',
    reason: 'the minimum, lowered (synthetic)',
  });
  const r2 = await brief(l);
  t.notOk(
    r2.decisions.some((d: Any) => d.rule === 'D1'),
    'equal to the minimum is not below it'
  );
  t.end();
});

test('S4-2: a source that fails is said to have failed, not to have refused', async (t) => {
  const b = new PackBuilder({ fyo: l } as Any);
  const broken = {
    kind: 'read',
    name: 'broken_source',
    input: { parse: (x: unknown) => x },
    run: () => Promise.reject(new Error('disk on fire')),
  } as Any;
  const refusing = {
    ...broken,
    name: 'refusing_source',
    run: () =>
      Promise.reject(
        new AgentToolError('BUSINESS_RULE_VIOLATION', 'no', {
          sourceCode: 'NO_FISCAL_YEAR',
        })
      ),
  };
  const label = { en: 'Cash now', vi: 'Tiền hiện có' };
  const said = async (tool: Any) => {
    const a = await b.read(tool, {});
    return b.source(
      `x.${String(tool.name)}`,
      label,
      tool,
      {},
      a,
      'v',
      () => label
    ).sentence;
  };
  t.deepEqual(
    [await said(broken), await said(refusing)],
    [
      {
        en: 'Cash now: not available, the source failed (EXECUTION_ERROR)',
        vi: 'Tiền hiện có: không có số liệu, nguồn bị lỗi (EXECUTION_ERROR)',
      },
      {
        en: 'Cash now: not available, the source refused (NO_FISCAL_YEAR)',
        vi: 'Tiền hiện có: không có số liệu, nguồn từ chối (NO_FISCAL_YEAR)',
      },
    ],
    'a fault (EXECUTION_ERROR) failed; a refusal refused'
  );
  t.end();
});

test('no fiscal year: the whole brief is refused NO_FISCAL_YEAR', async (t) => {
  const [row] = (await tv.db.getAllRaw('SingleValue', {
    fields: ['name'],
    filters: { parent: 'AccountingSettings', fieldname: 'fiscalYearStart' },
  })) as { name: string }[];
  await tv.db.delete('SingleValue', row.name);
  try {
    await brief(tv, { asOf: AS_OF });
    t.fail('answered');
  } catch (e) {
    t.ok(e instanceof AgentToolError);
    t.deepEqual(
      [(e as AgentToolError).code, (e as AgentToolError).details?.sourceCode],
      ['BUSINESS_RULE_VIOLATION', 'NO_FISCAL_YEAR']
    );
  }
});

test('close', async () => {
  for (const f of opened.splice(0)) await f.close();
});
