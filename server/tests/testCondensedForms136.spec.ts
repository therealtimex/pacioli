/**
 * core2 r136 (#110 part 2, the lead's core2-task r136): Circular 99's
 * condensed interim set (B01b-DN, B02b-DN, B03b-DN) and the selected notes
 * (B09a-DN), on the form engine (plan: team/core-dev-2/plan-110-interim.md
 * §3, §7).
 *
 * Companies (millions; synthetic, rule 9):
 * - E, tt99, calendar year. Books start 2025-01-01 (Opening Entry: cash
 *   1000, capital 1000). 2025: sale 10 (Q1), financial income 2 (Q2),
 *   other income 5 (Q3), other expense 1 and sale 30 (Q4). 2026: sale 7
 *   and financial income 1 (Q1); sale 11, other income 4, other expense 1,
 *   financial expense 2 (Q2); sale 13 and financial income 6 (Q3); sale 17
 *   and other income 3 (Q4).
 * - F, tt99, fiscal year 2026-04-01..2027-03-31 (B09a's year dates).
 * - G, Circular 133: not offered them.
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { invokeAgentTool } from 'agent-tools/invoke';
import {
  closeCore,
  NewCompanyOptions,
  resolveSetupWizardOptions,
} from 'server/core';
import { parseCalendarDate } from 'utils/dates';
import { VN_B01B_DN, VN_TT99_INTERIM } from 'regional/forms/vnTT99Interim';
import { validateDefinition } from 'agent-tools/forms/validate';
import { renderForm } from 'agent-tools/print/formPdf';

/** The printed B01b-DN's codes (expertis PDF, Phụ lục IV), in its order. */
const B01B_LINES = [
  '100',
  '110',
  '120',
  '130',
  '140',
  '150',
  '160',
  '200',
  '210',
  '220',
  '230',
  '240',
  '250',
  '260',
  '270',
  '280',
  '300',
  '310',
  '330',
  '400',
  '440',
];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const opened: Fyo[] = [];

async function company(input: Record<string, unknown>): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Công ty CP Mẫu Tóm Lược',
    bankName: 'Ngân hàng Mẫu',
    country: 'Vietnam',
    fiscalYearStart: '2025-01-01',
    fiscalYearEnd: '2025-12-31',
    organizationType: 'tt99',
    ...input,
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  return fyo;
}

const M = (n: number) => `${(n * 1000000).toFixed(2)}`;

async function journal(
  fyo: Fyo,
  date: string,
  lines: [string, number][],
  entryType = 'Journal Entry'
) {
  const accounts = [];
  for (const [code, v] of lines) {
    const row = await getAccountByCode(fyo, code);
    if (!row) throw new Error(`no account ${code}`);
    accounts.push({
      account: row.name,
      debit: fyo.pesa(v > 0 ? v * 1000000 : 0),
      credit: fyo.pesa(v < 0 ? -v * 1000000 : 0),
    });
  }
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType,
    date: parseCalendarDate(date),
    userRemark: `synthetic ${entryType} ${date}`,
    accounts,
  });
  await je.sync();
  await je.submit();
}
/** Cash in from an income account. */
const income = (fyo: Fyo, date: string, code: string, v: number) =>
  journal(fyo, date, [
    ['1111', v],
    [code, -v],
  ]);
/** Cash out to an expense account. */
const spend = (fyo: Fyo, date: string, code: string, v: number) =>
  journal(fyo, date, [
    [code, v],
    ['1111', -v],
  ]);

const read = async (fyo: Fyo, form: string, dates: Record<string, string>) =>
  (await invokeAgentTool(fyo, 'get_statutory_form', { form, ...dates }))
    .result as Any;
const amounts = (out: Any, code: string) =>
  out.lines.find((l: Any) => l.code === code)?.amounts;
const shown = (out: Any) =>
  out.lines.filter((l: Any) => !l.checkOnly).map((l: Any) => l.code);
const add = (...xs: string[]) =>
  (xs.reduce((s, x) => s + Math.round(Number(x) * 100), 0) / 100).toFixed(2);

const Q = {
  Q1: { fromDate: '2026-01-01', toDate: '2026-03-31' },
  Q2: { fromDate: '2026-04-01', toDate: '2026-06-30' },
  Q3: { fromDate: '2026-07-01', toDate: '2026-09-30' },
  Q4: { fromDate: '2026-10-01', toDate: '2026-12-31' },
  H1: { fromDate: '2026-01-01', toDate: '2026-06-30' },
};
const QUARTERS = ['Q1', 'Q2', 'Q3', 'Q4'] as const;
const CONDENSED = ['VN-B01b-DN', 'VN-B02b-DN', 'VN-B03b-DN', 'VN-B09a-DN'];

let E: Fyo;
let F: Fyo;
let G: Fyo;

test('setup: E and F (tt99), G (Circular 133)', async (t) => {
  E = await company({});
  await journal(
    E,
    '2025-01-01',
    [
      ['1111', 1000],
      ['41111', -1000],
    ],
    'Opening Entry'
  );
  await income(E, '2025-02-10', '5111', 10);
  await income(E, '2025-05-10', '515', 2);
  await income(E, '2025-08-20', '711', 5);
  await spend(E, '2025-11-05', '811', 1);
  await income(E, '2025-11-20', '5111', 30);
  await income(E, '2026-02-10', '5111', 7);
  await income(E, '2026-03-10', '515', 1);
  await income(E, '2026-05-10', '5111', 11);
  await income(E, '2026-05-20', '711', 4);
  await spend(E, '2026-06-05', '811', 1);
  await spend(E, '2026-06-10', '635', 2);
  await income(E, '2026-08-15', '5111', 13);
  await income(E, '2026-09-01', '515', 6);
  await income(E, '2026-11-20', '5111', 17);
  await income(E, '2026-12-01', '711', 3);
  F = await company({
    companyName: 'Công ty CP Mẫu Năm Tài Chính Tháng Tư',
    fiscalYearStart: '2026-04-01',
    fiscalYearEnd: '2027-03-31',
  });
  G = await company({
    companyName: 'Công ty TNHH Mẫu Thông Tư 133',
    organizationType: undefined,
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  });
  t.pass('companies set up');
});

test('r136: list_statutory_forms offers the condensed set and B09a-DN as the full set: a quarter or the first half, tt99 only', async (t) => {
  const pick = async (fyo: Fyo, dates: Record<string, string>) => {
    const out = (await invokeAgentTool(fyo, 'list_statutory_forms', dates))
      .result as Any;
    return [...CONDENSED, 'VN-B02a-DN'].map((id) => {
      const f = out.forms.find((x: Any) => x.id === id);
      return [
        id,
        f?.applies ?? null,
        f?.interim ?? null,
        f?.status ?? null,
        f?.interimSet ?? null,
      ];
    });
  };
  t.deepEqual(
    [
      await pick(E, Q.Q2),
      await pick(E, { fromDate: '2026-01-01', toDate: '2026-12-31' }),
      await pick(G, Q.Q2),
    ],
    [true, false, false].map((applies) => [
      // r136b: the set each belongs to; B09a-DN goes with both.
      ['VN-B01b-DN', applies, true, 'preview', 'condensed'],
      ['VN-B02b-DN', applies, true, 'preview', 'condensed'],
      ['VN-B03b-DN', applies, true, 'preview', 'condensed'],
      ['VN-B09a-DN', applies, true, 'preview', null],
      ['VN-B02a-DN', applies, true, 'preview', 'full'],
    ]),
    'Q2: offered, previews; the year: not this period; Circular 133: not offered'
  );
  t.end();
});

test('r136: B01b-DN, the 21 section lines, each B01a-DN’s at the same date; its checks tie', async (t) => {
  for (const [name, fyo, dates] of [
    ['E 2026 Q2', E, Q.Q2],
    ['E 2026 H1', E, Q.H1],
    ['E 2025 Q4', E, { fromDate: '2025-10-01', toDate: '2025-12-31' }],
  ] as [string, Fyo, Record<string, string>][]) {
    const b = await read(fyo, 'VN-B01b-DN', dates);
    const a = await read(fyo, 'VN-B01a-DN', dates);
    t.deepEqual(
      [
        shown(b),
        b.columns.map((c: Any) => [c.key, c.label.local]),
        b.checks.map((c: Any) => [c.lines, c.ties]),
      ],
      [
        B01B_LINES,
        a.columns.map((c: Any) => [c.key, c.label.local]),
        [[['280', '440'], true]],
      ],
      `${name}: the printed 21 lines, B01a-DN’s columns, the check ties`
    );
    t.deepEqual(
      [b.interim.readings, a.interim.readings.map((r: Any) => r.question)],
      [[], ['Q-110-8']],
      `${name}: B01b includes 160 by its own words: B01a’s question isn’t one here (r136b)`
    );
    t.deepEqual(
      B01B_LINES.map((c) => [c, amounts(b, c)]),
      B01B_LINES.map((c) => [c, amounts(a, c)]),
      `${name}: every line is B01a-DN’s, both columns`
    );
  }
  const q2 = await read(E, 'VN-B01b-DN', Q.Q2);
  t.deepEqual(
    [amounts(q2, '110'), amounts(q2, '280'), amounts(q2, '400')],
    [
      { current: M(1046 + 7 + 1 + 11 + 4 - 1 - 2), opening: M(1046) },
      { current: M(1046 + 7 + 1 + 11 + 4 - 1 - 2), opening: M(1046) },
      { current: M(1046 + 7 + 1 + 11 + 4 - 1 - 2), opening: M(1046) },
    ],
    'Q2: the cash, the assets and the equity at 06-30 and 01-01'
  );
  t.end();
});

test('r136: B02b-DN: 01, 31, 50 and 60; 31 is B02-DN’s 22 + 31 (Q-110-6, a question for the accountant); the year to date is the sum of the quarters', async (t) => {
  const cols = ['current', 'comparative', 'ytd', 'ytdComparative'];
  const reads: Record<string, Any> = {};
  for (const q of QUARTERS) {
    const b = await read(E, 'VN-B02b-DN', Q[q]);
    const a = await read(E, 'VN-B02a-DN', Q[q]);
    reads[q] = b;
    t.deepEqual(
      [
        shown(b),
        b.lines.filter((l: Any) => !l.checkOnly).map((l: Any) => l.label.local),
        ['01', '50', '60'].map((c) => amounts(b, c)),
        cols.map((k) => add(amounts(a, '22')[k], amounts(a, '31')[k])),
      ],
      [
        ['01', '31', '50', '60'],
        [
          '1. Doanh thu bán hàng và cung cấp dịch vụ',
          '2. Doanh thu hoạt động tài chính và thu nhập khác',
          '3. Tổng lợi nhuận kế toán trước thuế',
          '4. Lợi nhuận sau thuế thu nhập doanh nghiệp',
        ],
        ['01', '50', '60'].map((c) => amounts(a, c)),
        cols.map((k) => amounts(b, '31')[k]),
      ],
      `${q}: the four printed lines; 01, 50, 60 are B02a-DN’s; 31 = B02a-DN’s 22 + 31`
    );
  }
  t.deepEqual(
    QUARTERS.map((q) => amounts(reads[q], '31')),
    [
      { current: M(1), comparative: M(0), ytd: M(1), ytdComparative: M(0) },
      { current: M(4), comparative: M(2), ytd: M(5), ytdComparative: M(2) },
      { current: M(6), comparative: M(5), ytd: M(11), ytdComparative: M(7) },
      { current: M(3), comparative: M(0), ytd: M(14), ytdComparative: M(7) },
    ],
    '31 by quarter: financial income and other income, this year and last'
  );
  for (const code of ['01', '31', '50', '60']) {
    t.deepEqual(
      QUARTERS.map((q) => {
        return [
          amounts(reads[q], code).ytd,
          amounts(reads[q], code).ytdComparative,
        ];
      }),
      QUARTERS.reduce((acc: string[][], q) => {
        const prev = acc[acc.length - 1] ?? ['0.00', '0.00'];
        return [
          ...acc,
          [
            add(prev[0], amounts(reads[q], code).current),
            add(prev[1], amounts(reads[q], code).comparative),
          ],
        ];
      }, []),
      `${code}: each quarter’s year to date is the sum of its quarters, this year and last`
    );
  }
  t.deepEqual(
    [
      amounts(reads.Q2, '60'),
      reads.Q2.interim.readings.map((r: Any) => [r.question, r.words.en]),
    ],
    [
      {
        current: M(11 + 4 - 1 - 2),
        comparative: M(2),
        ytd: M(7 + 1 + 12),
        ytdComparative: M(12),
      },
      [
        [
          'Q-110-6',
          'A question for your accountant: the condensed B02b-DN\'s 31 reads "financial income and other income". Pacioli takes B02-DN\'s 22 (financial income) and 31 (other income) together.',
        ],
      ],
    ],
    'Q2: the profit after tax; the reading on 31, said as a question for the accountant'
  );
  const h1 = await read(E, 'VN-B02b-DN', Q.H1);
  t.deepEqual(
    h1.interim.readings.map((r: Any) => r.question),
    ['Q-110-6', 'Q-110-5'],
    'the first half: the column-pair reading too'
  );
  t.end();
});

test('r136: B03b-DN: the 8 printed lines; 62 empty (Q-110-7) and 70 = 50 + 60 + 61 + 62; the year to date is B03a-DN’s, the quarter B03-DN’s', async (t) => {
  const b = await read(E, 'VN-B03b-DN', Q.Q2);
  const a = await read(E, 'VN-B03a-DN', Q.Q2);
  const quarter = await read(E, 'VN-B03-DN', Q.Q2);
  const codes = ['20', '30', '40', '50', '60', '61', '62', '70'];
  t.deepEqual(
    [
      shown(b),
      b.columns.map((c: Any) => [c.key, c.fromDate, c.toDate]),
      b.checks.map((c: Any) => [c.lines, c.ties]),
      b.lines
        .filter((l: Any) => l.checkOnly)
        .map((l: Any) => [l.code, l.amounts.ytd]),
    ],
    [
      codes,
      [
        ['current', '2026-04-01', '2026-06-30'],
        ['comparative', '2025-04-01', '2025-06-30'],
        ['ytd', '2026-01-01', '2026-06-30'],
        ['ytdComparative', '2025-01-01', '2025-06-30'],
      ],
      a.checks.map((c: Any) => [c.lines, true]),
      a.lines
        .filter((l: Any) => l.checkOnly)
        .map((l: Any) => [l.code, l.amounts.ytd]),
    ],
    'the printed lines (and B03a-DN’s check lines, for the checks); the quarter and the year to date, this year and last; B03a-DN’s checks tie'
  );
  const others = codes.filter((c) => c !== '62');
  t.deepEqual(
    others.map((c) => [
      c,
      amounts(b, c).ytd,
      amounts(b, c).ytdComparative,
      amounts(b, c).current,
      amounts(b, c).comparative,
    ]),
    others.map((c) => [
      c,
      amounts(a, c).ytd,
      amounts(a, c).ytdComparative,
      amounts(quarter, c).current,
      amounts(quarter, c).comparative,
    ]),
    'every line but 62: the year to date is B03a-DN’s, the quarter B03-DN’s'
  );
  const l62 = b.lines.find((l: Any) => l.code === '62');
  t.deepEqual(
    [
      l62.source.kind,
      b.lines.find((l: Any) => l.code === '70').source.expression,
      Object.values(l62.amounts),
      ['current', 'ytd'].map((k) =>
        add(
          amounts(b, '50')[k],
          amounts(b, '60')[k],
          amounts(b, '61')[k],
          amounts(b, '62')[k]
        )
      ),
      [amounts(b, '70').current, amounts(b, '70').ytd],
      amounts(b, '70').ytd,
      b.interim.readings.map((r: Any) => r.question),
    ],
    [
      'none',
      '50 + 60 + 61 + 62',
      ['0.00', '0.00', '0.00', '0.00'],
      [amounts(b, '70').current, amounts(b, '70').ytd],
      [amounts(b, '70').current, amounts(b, '70').ytd],
      M(1000 + 10 + 2 + 5 - 1 + 30 + 7 + 1 + 11 + 4 - 1 - 2),
      ['Q-110-7'],
    ],
    '62 empty, with its reason; 70 = 50 + 60 + 61 + 62, the cash at 06-30; the reading on 62'
  );
  t.end();
});

test('r136: B09a-DN, the selected notes: I–IV and VI as printed (no V, Q-110-9); the fiscal year, currency and regime filled; VI.3 and VI.6 say where; the rest the accountant’s', async (t) => {
  const e = await read(E, 'VN-B09a-DN', Q.Q2);
  const f = await read(F, 'VN-B09a-DN', {
    fromDate: '2026-04-01',
    toDate: '2026-06-30',
  });
  const fills = (out: Any) =>
    Object.fromEntries(
      out.lines.map((l: Any) => [l.code, l.fill ? l.fill.local : null])
    );
  const fe = fills(e);
  t.deepEqual(
    e.lines.map((l: Any) => l.code),
    [
      'I',
      'I.1',
      'I.2',
      'I.3',
      'I.4',
      'II',
      'II.1',
      'II.2',
      'III',
      'III.1',
      'III.2',
      'III.3',
      'IV',
      'VI',
      'VI.1',
      'VI.2',
      'VI.3',
      'VI.4',
      'VI.5',
      'VI.6',
      'VI.7',
      'VI.8',
      'VI.9',
      'VI.10',
    ],
    'the printed sections and items, VI after IV'
  );
  t.deepEqual(
    [
      fe['II.1'],
      fills(f)['II.1'],
      f.lines.find((l: Any) => l.code === 'II.1').fill.en,
      fe['II.2'],
      fe['III.1'],
    ],
    [
      'Bắt đầu từ ngày 01/01/2026 kết thúc vào ngày 31/12/2026.',
      'Bắt đầu từ ngày 01/04/2026 kết thúc vào ngày 31/03/2027.',
      'From 2026-04-01 to 2027-03-31.',
      'VND.',
      'Chế độ kế toán doanh nghiệp ban hành theo Thông tư số 99/2025/TT-BTC.',
    ],
    'II.1 the fiscal year (E’s calendar year, F’s from April), II.2 the currency, III.1 the regime'
  );
  t.deepEqual(
    [fe['VI.3'], fe['VI.6']],
    [
      'Xem B01a-DN hoặc B01b-DN, mã số 400, và báo cáo biến động vốn chủ sở hữu của kỳ; kế toán viết phần thuyết minh.',
      'Xem biến động tài khoản 332 và 421 trong kỳ trên sổ cái, và B03a-DN, mã số 36; kế toán viết phần thuyết minh.',
    ],
    'VI.3 and VI.6 say where the figures are'
  );
  const accountant = [
    'I.1',
    'I.2',
    'I.3',
    'I.4',
    'III.2',
    'III.3',
    'IV',
    'VI.1',
    'VI.2',
    'VI.4',
    'VI.5',
    'VI.7',
    'VI.8',
    'VI.9',
    'VI.10',
  ];
  t.deepEqual(
    [
      accountant.map((c) => fe[c]),
      ['I', 'II', 'III', 'VI'].map((c) => fe[c]),
      e.lines.every((l: Any) =>
        Object.values(l.amounts).every((v) => v === '0.00')
      ),
      e.interim.readings.map((r: Any) => r.question),
    ],
    [
      accountant.map(() => 'Kế toán viết phần thuyết minh này.'),
      [null, null, null, null],
      true,
      ['Q-110-9'],
    ],
    'the accountant’s notes say so; headings say nothing; no figures; the numbering reading'
  );
  const csv = (
    await invokeAgentTool(E, 'get_statutory_form', {
      form: 'VN-B09a-DN',
      ...Q.Q2,
      format: 'csv',
    })
  ).result as Any;
  t.ok(
    csv.csv.includes(
      'Bắt đầu từ ngày 01/01/2026 kết thúc vào ngày 31/12/2026.'
    ),
    'the CSV prints the fiscal year where a figure would be'
  );
  t.end();
});

/**
 * core2 r136b: what one print draws, and the runs on one line that overlap
 * (a run's right edge past the next one's left), page by page.
 */
async function printed(fyo: Fyo, form: string, dates: Record<string, string>) {
  const pdf = (
    await invokeAgentTool(fyo, 'print_statutory_form', { form, ...dates })
  ).result as Any;
  const out = await renderForm(pdf.model);
  const lines = new Map<string, Any[]>();
  for (const r of out.runs ?? []) {
    const k = `${r.page}:${r.y.toFixed(2)}`;
    lines.set(k, [...(lines.get(k) ?? []), r]);
  }
  const overlaps = [...lines.values()].flatMap((rs) =>
    rs
      .sort((a, b) => a.x - b.x)
      .slice(1)
      .filter((r, i) => rs[i].x + rs[i].width > r.x + 0.01)
      .map((r) => r.text)
  );
  return { model: pdf.model, runs: out.runs ?? [], overlaps };
}

test('r136b (Product/UX r136 S2): B09a-DN’s PDF: the words in one wide column, left-aligned and wrapped, no empty period column; nothing overlaps', async (t) => {
  const { model, runs, overlaps } = await printed(E, 'VN-B09a-DN', Q.Q2);
  const vi3 = model.rows.find((r: Any) => r.cells[1] === 'VI.3');
  const pointer =
    'Xem B01a-DN hoặc B01b-DN, mã số 400, và báo cáo biến động vốn chủ sở hữu của kỳ; kế toán viết phần thuyết minh.';
  // VI.3's runs: the pointer's words, wrapped, in drawing order.
  const start = runs.findIndex((r: Any) => pointer.startsWith(r.text));
  const pieces: Any[] = [];
  for (let i = start, rest = pointer; i >= 0 && rest; i++) {
    const r = runs[i];
    if (!rest.startsWith(r.text)) continue;
    pieces.push(r);
    rest = rest.slice(r.text.length).trimStart();
  }
  const label: Any = runs.find((r: Any) =>
    r.text.startsWith('3. Biến động trong nguồn vốn')
  );
  t.deepEqual(
    [
      model.columns.map((c: Any) => [c.text, c.amount]),
      model.landscape,
      vi3.cells,
      vi3.span ?? null,
    ],
    [
      [
        ['Nội dung', false],
        ['Mục', false],
        ['Ghi chú', false],
      ],
      false,
      [
        '3. Biến động trong nguồn vốn chủ sở hữu, lũy kế đến ngày lập báo cáo',
        'VI.3',
        pointer,
      ],
      null,
    ],
    'three columns (no “Quý II”), portrait; VI.3’s pointer under Ghi chú'
  );
  t.deepEqual(
    [
      pieces.map((r) => r.text).join(' '),
      pieces.length > 1,
      new Set(pieces.map((r) => r.x.toFixed(2))).size,
      pieces.every((r) => r.x > label.x + label.width),
      pieces.every((r) => r.x + r.width <= 595.28 - 36 + 0.01),
      overlaps,
    ],
    [pointer, true, 1, true, true, []],
    'VI.3: wrapped over lines, all from one left edge, right of its words and inside the page; nothing on any line overlaps'
  );
  t.end();
});

test('r136b: the condensed set’s PDFs and the annual notes draw nothing over anything else', async (t) => {
  const year = { fromDate: '2026-01-01', toDate: '2026-12-31' };
  const found: [string, string[], number][] = [];
  for (const [form, dates] of [
    ['VN-B01b-DN', Q.Q2],
    ['VN-B02b-DN', Q.H1],
    ['VN-B03b-DN', Q.Q2],
    ['VN-B09-DN', year],
    ['VN-B09-DN-V03', { asOf: '2026-12-31' }],
    ['VN-B09-DN-VII', year],
  ] as [string, Record<string, string>][]) {
    const { model, overlaps } = await printed(E, form, dates);
    found.push([
      form,
      overlaps,
      model.rows.filter((r: Any) => r.span !== undefined).length,
    ]);
  }
  t.deepEqual(
    found.map(([f, o]) => [f, o]),
    found.map(([f]) => [f, []]),
    'no run overlaps another on its line'
  );
  t.deepEqual(
    found.map(([f, , spans]) => [f, spans]),
    [
      ['VN-B01b-DN', 0],
      ['VN-B02b-DN', 0],
      ['VN-B03b-DN', 0],
      ['VN-B09-DN', 0],
      ['VN-B09-DN-V03', 3],
      ['VN-B09-DN-VII', 10],
    ],
    'the accountant’s words on a form with figures span its amount columns (task vn10: every line it fills: three on V03, ten on VII); B09-DN’s outline has no figures, so no span'
  );
  t.end();
});

test('r136: the four definitions validate; a shown line the form lacks, or listed twice, is refused', (t) => {
  t.deepEqual(
    [
      VN_TT99_INTERIM.map((d) => [d.id, validateDefinition(d)]),
      validateDefinition({
        ...VN_B01B_DN,
        shownLines: ['100', '999', '100'],
      }).map((i) => i.problem),
    ],
    [
      VN_TT99_INTERIM.map((d) => [d.id, []]),
      ['a shown line the form does not have', 'a shown line is listed twice'],
    ],
    'all seven interim forms clean; 999 unknown, 100 twice'
  );
  t.end();
});

test('close', async (t) => {
  for (const fyo of opened) await fyo.close().catch(() => undefined);
  await closeCore();
  t.end();
});
