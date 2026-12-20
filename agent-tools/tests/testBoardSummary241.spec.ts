/**
 * Issue 241 round 3: the month-end board summary (spec 06, 4.4; 9 checks
 * 1, 3, 12 and 13 for get_board_summary).
 *
 * Companies (synthetic, shared rule 9), from companyL241:
 * - L: 6.1, with Bank D's set as the owner saved it and the 2026 budget
 *   approved and in force (revenue 2,100,000);
 * - L2: L plus the dividend of 110,000 on 2026-12-31, so minimum cash is
 *   not met at the month end (headline rule 4).
 */
import type { Fyo } from 'fyo';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { setCovenants } from '../covenants';
import {
  AS_OF,
  BANK,
  companyL,
  counts,
  inZone,
  je,
  line,
  opened,
  read,
} from './companyL241';
import { readFileSync } from 'fs';
import { CASH_FLOW_LINES } from 'models/statements/classification';
import { STEP_WORDS_VI, stepWords } from '../packs/stepWords';
import { checkEquality } from './packEquality';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const MONTH = '2026-12';
const board = (fyo: Fyo, month = MONTH) =>
  read(fyo, 'get_board_summary', { month });
const owner = {
  approverId: 'Owner (synthetic)',
  approverKind: 'human' as const,
  reason: "Bank D's facility letter (synthetic)",
};
const BANK_D = {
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
  loanAccounts: ['Loans-Current', 'Loans-Non Current'],
  interestAccounts: ['Interest on Loan'],
  nextTwelveMonthsDebtService: { amount: '148000', statedOn: AS_OF },
};
const values = (r: Any, ids: string[]) =>
  ids.map((id) => {
    const l = line(r, id);
    return l.status === 'available' ? l.value : [l.reason, l.code ?? l.issue];
  });
const section = (r: Any, id: string) =>
  r.sections.find((s: Any) => s.id === id).lines as string[];

let l: Fyo;
let r: Any;

test('setup: L with Bank D and the 2026 budget; the summary for December', async (t) => {
  l = await companyL();
  await setCovenants(l, { ...BANK_D, ...owner } as Any);
  r = await board(l);
  t.deepEqual(
    [r.pack, r.month, r.fromDate, r.toDate, r.currency, r.country],
    ['boardSummary', MONTH, '2026-12-01', '2026-12-31', 'SGD', 'sg'],
    'the month, its dates and the company'
  );
  t.deepEqual(
    r.sections.map((s: Any) => s.id),
    [
      'results',
      'budget',
      'bridge',
      'changes',
      'figures',
      'balance',
      'covenants',
      'close',
      'ahead',
    ],
    "4.4's sections, in order (what we don't know is `unknowns`)"
  );
  const said = r.unknowns.map((u: Any) => u.sentence.en);
  t.deepEqual(
    [said.length > 10, new Set(said).size],
    [true, said.length],
    "each thing we don't know is said once (the forecast is read twice)"
  );
  t.end();
});

test('check 3: results and the budget, year to date (L, 2026-12)', async (t) => {
  t.deepEqual(
    values(r, section(r, 'results')),
    [
      '175000.00',
      '266500.00',
      '-91500.00',
      '2000000.00',
      '1849515.00',
      '150485.00',
    ],
    'December: income, expense, net profit; the year to date the same'
  );
  t.equal(
    line(r, 'results.ytd.netProfit').source.path,
    'netProfit.total',
    'net profit 150,485 is netProfit.total'
  );
  const bv = await read(l, 'get_budget_variance', {
    fromPeriod: MONTH,
    toPeriod: MONTH,
    ytd: true,
  });
  const income = bv.rows.find((x: Any) => x.account === 'Income').periods[0];
  t.deepEqual(
    values(r, [
      'budget.ytd[0].budget',
      'budget.ytd[0].actual',
      'budget.ytd[0].variance',
      'budget.ytd[0].percent',
    ]),
    [income.ytdBudget, income.ytdActual, income.ytdVariance, income.ytdPercent],
    "the year to date's revenue row is get_budget_variance's"
  );
  t.deepEqual(
    [
      values(r, [
        'budget.ytd[0].budget',
        'budget.ytd[0].actual',
        'budget.ytd[0].variance',
        'budget.ytd[0].percent',
      ]),
      line(r, 'budget.ytd[0].variance').sentence.en,
      line(r, 'budget.ytd[0].percent').detail,
    ],
    [
      ['2100000.00', '2000000.00', '-100000.00', '-4.8'],
      'Income, the year to date: 2,000,000 against a budget of 2,100,000: −100,000 (−4.8%, unfavourable)',
      { ytdFavourable: false },
    ],
    'revenue 2,000,000 against 2,100,000: −100,000, −4.8%, unfavourable'
  );
  t.deepEqual(
    [line(r, 'budget.version').value, line(r, 'budget.version').detail],
    ['Plan 2026', { status: 'official' }],
    'the budget in force, named'
  );
  t.end();
});

test('check 3: the bridge sentence is get_cash_bridge’s; the changes are explain_change’s', async (t) => {
  const br = await read(l, 'get_cash_bridge', {
    fromDate: '2026-12-01',
    toDate: '2026-12-31',
  });
  t.deepEqual(
    line(r, 'bridge.netChange').sentence,
    { en: br.sentence.en, vi: br.sentence.vi },
    'the same words'
  );
  t.equal(line(r, 'bridge.netChange').value, br.end.amount, 'and its end');
  const changes = section(r, 'changes').filter((id) => id.endsWith('.change'));
  const subjects = changes.map(
    (id) => line(r, id).source.input.subject as string
  );
  t.deepEqual(
    subjects,
    ['Direct Income', 'Expenses-Direct', 'Expenses-Other'],
    'each P&L group below the roots that explain_change flags, largest first; Depreciation and Tax Expenses are inside Expenses-Other, so explained there'
  );
  for (const id of changes) {
    const input = line(r, id).source.input;
    const ec = await read(l, 'explain_change', input);
    t.deepEqual(
      [ec.worthExplaining.value, line(r, id).sentence.en],
      [true, ec.sentence.en],
      `${input.subject}: worth explaining, in its own words`
    );
  }
  t.equal(
    section(r, 'changes').filter((id) => id.startsWith('changes[2].driver'))
      .length,
    2,
    'its drivers, at most 3'
  );
  t.end();
});

test('check 3: the headline, at most 5 sentences by 4.4’s rule', async (t) => {
  t.deepEqual(
    r.headline.map((h: Any) => [h.rule, h.sentence.en]),
    [
      [
        1,
        'December 2026: a loss of 91,500; the year to date: a profit of 150,485.',
      ],
      [2, line(r, 'bridge.netChange').sentence.en],
      [
        3,
        'Direct Income fell 450,000 (72.0%, unfavourable) on November: Sales Income −450,000.',
      ],
      [
        4,
        'Bank D: Minimum cash breached ahead, first in week 8 (15 Feb–21 Feb 2027), at 96,000: short by 4,000.',
      ],
      [5, 'The month is not closed: 3 drafts.'],
    ],
    'profit, cash, the largest change, the covenant ahead, the close'
  );
  t.deepEqual(
    r.headline[0].sentence.vi,
    'Tháng 12/2026: lỗ 91.500; lũy kế từ đầu năm: lãi 150.485.',
    'in Vietnamese'
  );
  t.end();
});

test('the other sections: key figures, balance sheet, covenants, close, ahead', async (t) => {
  t.deepEqual(
    values(r, section(r, 'figures')),
    [
      '11.64',
      'notBurning',
      '92.0',
      '92.0',
      ['REFUSED', 'NO_COST_OF_SALES'],
      ['REFUSED', 'NO_COST_OF_SALES'],
    ],
    'margin, runway, DSO, DPO; DIO and CCC refused with their reason'
  );
  t.equal(
    line(r, 'figures.dio').source.path,
    'dio.reason',
    'the reason where the source gives it'
  );
  t.deepEqual(
    values(r, section(r, 'balance')),
    ['1100000.00', '660000.00', '440000.00', true],
    '6.1: 1,100,000 = 660,000 + 440,000'
  );
  t.deepEqual(
    r.covenants.map((x: Any) => [
      x.lender,
      x.covenants.map((c: Any) => [c.measure, c.status]),
    ]),
    [
      [
        'Bank D',
        [
          ['currentRatio', 'met'],
          ['debtToEquity', 'met'],
          ['dscr', 'met'],
          ['minimumCash', 'met'],
        ],
      ],
    ],
    'each covenant tested at the month end'
  );
  const ahead = r.covenants[0].breachAhead as string[];
  t.deepEqual(
    [
      ahead.length,
      ahead.every((id) => section(r, 'covenants').includes(id)),
      line(r, ahead[1]).value,
    ],
    [2, true, '4000.00'],
    'minimum cash breached ahead, row 8, short 4,000, in the section'
  );
  t.deepEqual(
    values(r, section(r, 'close')),
    [false, 3, null, 17, ['NOT_BUILT', '#237']],
    "not ready, 3 drafts, no lock, 17 open findings (#237 round 2's rules on L's December); the sign-off not built"
  );
  t.deepEqual(
    [
      section(r, 'ahead'),
      values(r, section(r, 'ahead')),
      line(r, 'tax.due[0]').source.tool,
    ],
    [
      ['tax.due[0]', 'tax.laterCount', 'cash.lowestWeek'],
      ['9250.00', '1', '96000.00'],
      'get_tax_calendar',
    ],
    "Singapore's tax from the calendar (#235 round 2): 9,250 due within 30 days, 1 later; the lowest week 96,000"
  );
  t.deepEqual(
    r.basis.sentence.en,
    'December 2026 (1 Dec–31 Dec 2026); the year to date from 1 Jan 2026; balances at 31 Dec 2026. The month is not closed: figures may still change. Unaudited.',
    'the basis says the month is not closed (7.12)'
  );
  t.end();
});

test("check 1: L's board summary, every line equal to its source or its formula", async (t) => {
  const n = await checkEquality(t, l, r, 'L board');
  t.ok(n >= 80, `${n} lines`);
});

test('check 12: the summary writes nothing, and a second read is the same', async (t) => {
  const before = await counts(l);
  const again = await board(l);
  t.deepEqual(await counts(l), before, 'no row written');
  t.deepEqual(again, r, 'the same summary');
  t.end();
});

test('check 13: the same answer in both time zones', async (t) => {
  const a = await inZone('Asia/Ho_Chi_Minh', () => board(l));
  const b = await inZone('America/Los_Angeles', () => board(l));
  t.deepEqual(a, b, 'Ho Chi Minh City and Los Angeles agree');
  t.end();
});

test('L2: minimum cash not met at the month end leads rule 4, in D6’s words', async (t) => {
  const l2 = await companyL({ dividend: true });
  await setCovenants(l2, { ...BANK_D, ...owner } as Any);
  const s = await board(l2);
  const four = s.headline.find((h: Any) => h.rule === 4);
  t.deepEqual(
    four?.sentence,
    {
      en: 'Bank D: Minimum cash is not met at 31 Dec 2026 (actual 70,000, required at least 100,000).',
      vi: 'Bank D: Tiền tối thiểu không đạt tại ngày 31/12/2026 (thực tế 70.000, yêu cầu ít nhất 100.000).',
    },
    'the breach at the month end, not the breach ahead'
  );
  t.ok(s.headline.length <= 5, 'still at most 5');
  await checkEquality(t, l2, s, 'L2 board');
  t.end();
});

test('section 4 shows the largest 5 changes; the rest are counted in one line (the lead, r3)', async (t) => {
  const fyo = getTestFyo();
  opened.push(fyo);
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Sample Busy Lantern Pte. Ltd.',
    bankName: BANK,
    country: 'Singapore',
    fiscalYearStart: '2026-01-01',
  } as Any);
  await setupInstance(':memory:', options, fyo);
  await je(
    fyo,
    '2026-01-01',
    [
      [BANK, 100000, 0],
      ['Share Capital', 0, 100000],
    ] as Any,
    'Opening Entry'
  );
  await fyo.doc
    .getNewDoc('Account', {
      name: 'Income Tax',
      parentAccount: 'Tax Expenses',
      rootType: 'Expense',
      accountType: 'Tax',
      isGroup: false,
    })
    .sync();
  // December only, so every group is new against November. Depreciation
  // and a tax refund nearly cancel in Expenses-Other, so its two children
  // are the larger changes and are explained, not it (Product/UX r3: each
  // change once, at one level of the tree).
  for (const [account, debit, credit] of [
    ['Rental-Premises', 1000, 0],
    ['General Expenses', 2000, 0],
    ['Salary-Non Executive-Full Time', 4000, 0],
    ['Dep-Plant & Machinery', 5000, 0],
    ['Income Tax', 0, 4500],
    ['Cost of Sales', 6000, 0],
    ['Sales Income', 0, 7000],
  ] as const)
    await je(fyo, '2026-12-15', [
      [account, debit, credit],
      [BANK, credit, debit],
    ] as Any);
  const s = await board(fyo);
  const shown = section(s, 'changes').filter((id) => id.endsWith('.change'));
  t.deepEqual(
    shown.map((id) => [line(s, id).source.input.subject, line(s, id).value]),
    [
      ['Direct Income', '7000.00'],
      ['Expenses-Direct', '6000.00'],
      ['Depreciation', '5000.00'],
      ['Tax Expenses', '-4500.00'],
      ['Expenses-Staff', '4000.00'],
    ],
    '5 shown, largest first; a group inside one shown (Salaries) or holding one (Expenses-Other) is not explained again'
  );
  t.deepEqual(
    [
      line(s, 'changes.more').value,
      line(s, 'changes.more').inputs.map(
        (id: string) => line(s, id).source.input.subject
      ),
      line(s, 'changes.more').sentence.en,
      section(s, 'changes').slice(-1),
    ],
    [
      '1',
      ['Expenses-Operating'],
      '1 more change worth explaining, smaller than these',
      ['changes.more'],
    ],
    'the other is a line, counted in the section; Rental Costs is inside it'
  );
  t.equal(
    s.headline.find((h: Any) => h.rule === 3).lines[0],
    'changes[0].change',
    'the headline takes the largest'
  );
  await checkEquality(t, fyo, s, 'busy board');
  t.end();
});

test('follow-up: each bridge step in Vietnamese, the cash flow page’s words', async (t) => {
  const steps = section(r, 'bridge')
    .filter((id) => id.startsWith('bridge.step'))
    .map((id) => line(r, id));
  t.ok(steps.length > 3, `L's December has ${steps.length} steps`);
  t.deepEqual(
    steps
      .filter(
        (s: Any) =>
          s.label.vi !== STEP_WORDS_VI[s.detail.line] ||
          !s.sentence.vi.startsWith(`${s.label.vi}: `) ||
          !s.sentence.en.startsWith(`${s.detail.label}: `)
      )
      .map((s: Any) => s.detail.line),
    [],
    "every step's label and sentence: the line's Vietnamese words, its own English label"
  );
  // The words are the page's: ui/src/locales/vi.ts, read as text.
  const page = readFileSync('ui/src/locales/vi.ts', 'utf8');
  const pageWord = (key: string) =>
    new RegExp(`'${key.replace(/\./g, '\\.')}':\\s*'([^']*)'`).exec(page)?.[1];
  const keyOf = (k: string) =>
    k === 'operating'
      ? 'cf.operatingTotal'
      : k === 'unclassified' || k === 'exchangeEffect'
      ? `cf.${k}`
      : `cf.line.${k}`;
  t.deepEqual(
    Object.entries(STEP_WORDS_VI)
      .filter(([k, vi]) => pageWord(keyOf(k)) !== vi)
      .map(([k]) => k),
    [],
    "each Vietnamese word is the cash flow page's"
  );
  t.deepEqual(
    CASH_FLOW_LINES.map((x) => x.key).filter((k) => !STEP_WORDS_VI[k]),
    [],
    'every cash flow line has its word'
  );
  t.deepEqual(
    [
      stepWords('receivables', 'Trade receivables'),
      stepWords('receivables', 'Customers (our pack)'),
      stepWords('operating', 'Net cash from operating activities'),
    ],
    [
      { en: 'Trade receivables', vi: 'Phải thu khách hàng' },
      { en: 'Customers (our pack)', vi: 'Customers (our pack)' },
      {
        en: 'Net cash from operating activities',
        vi: 'Lưu chuyển tiền thuần từ hoạt động kinh doanh',
      },
    ],
    'a label a setting gives its line is that label in both languages'
  );
  t.end();
});

test('refused: a month that is not YYYY-MM', async (t) => {
  let code: string | null = null;
  try {
    await board(l, '2026-13');
  } catch (e) {
    code = (e as { code: string }).code;
  }
  t.equal(code, 'VALIDATION_ERROR', 'month 2026-13');
  t.end();
});

test('close', async () => {
  for (const f of opened.splice(0)) await f.close();
});
