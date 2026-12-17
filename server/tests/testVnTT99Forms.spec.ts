/**
 * #110 part 2 (lead core2-task r123 item 4): Circular 99/2025's annual
 * statements on the form engine, for a company on Circular 99 (organization
 * type tt99): B01-DN (Báo cáo tình hình tài chính), B02-DN (Báo cáo kết quả
 * hoạt động kinh doanh) and B03-DN (Báo cáo lưu chuyển tiền tệ, the indirect
 * method), with their checks: 280 = 440, and B03's 50 and 70 against the
 * cash flow statement and B01's cash.
 *
 * The Mã số are the printed forms' (Appendix IV, the PDFs as published on a
 * private host: secondary); the accounts each line takes are Appendix IV's
 * method text ("Nội dung và phương pháp lập"), read on the same host.
 *
 * A synthetic tt99 company, 2026 (millions):
 * - capital 1000 into the bank (41111 / 1121); 50 drawn to cash;
 * - a fixed asset 120 from the bank (211), depreciated 2 (6424 / 2141);
 * - customer A billed 100 + VAT 10 (5111, 33311), 5 allowed off (521);
 *   customer B pays 20 ahead (131 credit: 312);
 * - goods 60 + VAT 6 from supplier S (1561, 1331, 331), S paid 70
 *   (4 ahead: 132); 40 of the goods sold (632);
 * - selling costs 8 in cash (6411), staff costs 12 (6422 / 3341), 10 paid;
 * - interest received 3 (515), bank charges 1 (635), other income 4 (711),
 *   other expense 1 (811);
 * - a dividend of 6 declared from 4211 (332), 4 paid;
 * - CIT 5 (82111 / 3334), 3 paid; a loan of 200 (3411), 50 repaid.
 *
 * Worked by hand:
 * - B02: 01 100, 02 5, 10 95, 11 40, 20 55, 22 3, 23 1, 25 8, 26 14,
 *   30 35, 31 4, 32 1, 40 3, 50 38, 51 5, 52 0, 60 33;
 * - B01 at 31 Dec: 111 960 (1121 925, 1111 35), 131 105, 132 4, 141 20,
 *   162 6, 222 120, 223 (2), 100 1095, 200 118, 280 1213; 312 20, 313 2,
 *   314 12 (33311 10, 3334 2), 315 2, 321 150, 300 186; 411 = 411a 1000,
 *   420a (6), 420b 33 (the year not closed), 400 1027, 440 1213;
 * - B03: 01 38, 70 960 (= B01's 110), 21 (120), 33 150, 15 (3), 36 (4).
 *
 * All names and figures are made up (shared rule 9).
 */
import { createHash } from 'crypto';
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

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const opened: Fyo[] = [];
async function company(input: Record<string, unknown>): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Công ty TNHH Mẫu Báo cáo TT99',
    bankName: 'Ngân hàng Mẫu',
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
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
  lines: [string, number, string?][]
): Promise<string> {
  const accounts = [];
  for (const [code, v, party] of lines) {
    const row = await getAccountByCode(fyo, code);
    if (!row) throw new Error(`no account ${code}`);
    accounts.push({
      account: row.name,
      debit: fyo.pesa(v > 0 ? v * 1000000 : 0),
      credit: fyo.pesa(v < 0 ? -v * 1000000 : 0),
      ...(party ? { party } : {}),
    });
  }
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate(date),
    userRemark: `synthetic ${date}`,
    accounts,
  });
  await je.sync();
  await je.submit();
  return je.name as string;
}

const read = async (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
async function refusal(fyo: Fyo, tool: string, input: Record<string, unknown>) {
  try {
    await invokeAgentTool(fyo, tool, input);
  } catch (e) {
    const err = e as { code?: string; message?: string; details?: Any };
    return [err.code, err.details?.reason, String(err.message)];
  }
  return ['accepted', null, ''];
}
const line = (out: Any, code: string) =>
  out.lines.find((l: Any) => l.code === code);
const cur = (out: Any, codes: string[]) =>
  codes.map((c) => [c, line(out, c)?.amounts.current]);

/**
 * B01-DN's Mã số as printed (Appendix IV, Mẫu số B 01 - DN, read page by
 * page), typed here, not taken from the definition.
 */
const range = (a: number, b: number) =>
  Array.from({ length: b - a + 1 }, (_, i) => String(a + i));
const B01_DN_CODES = [
  '100',
  '110',
  '111',
  '112',
  ...range(120, 126),
  ...range(130, 137),
  ...range(140, 142),
  ...range(150, 153),
  ...range(160, 165),
  '200',
  ...range(210, 216),
  ...range(220, 229),
  ...range(230, 238),
  ...range(240, 242),
  ...range(250, 252),
  ...range(260, 266),
  ...range(270, 274),
  '280',
  '300',
  ...range(310, 325),
  ...range(330, 344),
  '400',
  '411',
  '411a',
  '411b',
  ...range(412, 420),
  '420a',
  '420b',
  '440',
];

const A = 'KH Mẫu TT99 A';
const B = 'KH Mẫu TT99 B';
const S = 'NCC Mẫu TT99 S';
let tt99: Fyo;
let tt133: Fyo;
const YEAR = { fromDate: '2026-01-01', toDate: '2026-12-31' };
const END = { asOf: '2026-12-31' };

test('setup: a tt99 company with a year of entries; a tt133 company', async (t) => {
  tt99 = await company({ country: 'Vietnam', organizationType: 'tt99' });
  tt133 = await company({ country: 'Vietnam' });
  for (const [name, role] of [
    [A, 'Customer'],
    [B, 'Customer'],
    [S, 'Supplier'],
  ])
    await tt99.doc.getNewDoc(ModelNameEnum.Party, { name, role }).sync();
  const f = tt99;
  await journal(f, '2026-01-02', [
    ['1121', 1000],
    ['41111', -1000],
  ]);
  await journal(f, '2026-01-03', [
    ['1111', 50],
    ['1121', -50],
  ]);
  await journal(f, '2026-01-10', [
    ['211', 120],
    ['1121', -120],
  ]);
  await journal(f, '2026-02-01', [
    ['131', 110, A],
    ['5111', -100],
    ['33311', -10],
  ]);
  await journal(f, '2026-02-10', [
    ['521', 5],
    ['131', -5, A],
  ]);
  await journal(f, '2026-02-15', [
    ['1121', 20],
    ['131', -20, B],
  ]);
  await journal(f, '2026-03-01', [
    ['1561', 60],
    ['1331', 6],
    ['331', -66, S],
  ]);
  await journal(f, '2026-03-05', [
    ['331', 70, S],
    ['1121', -70],
  ]);
  await journal(f, '2026-03-31', [
    ['632', 40],
    ['1561', -40],
  ]);
  await journal(f, '2026-04-10', [
    ['6411', 8],
    ['1111', -8],
  ]);
  await journal(f, '2026-04-30', [
    ['6422', 12],
    ['3341', -12],
  ]);
  await journal(f, '2026-05-05', [
    ['3341', 10],
    ['1111', -10],
  ]);
  await journal(f, '2026-06-30', [
    ['6424', 2],
    ['2141', -2],
  ]);
  await journal(f, '2026-07-01', [
    ['1121', 3],
    ['515', -3],
  ]);
  await journal(f, '2026-07-02', [
    ['635', 1],
    ['1121', -1],
  ]);
  await journal(f, '2026-08-01', [
    ['1111', 4],
    ['711', -4],
  ]);
  await journal(f, '2026-08-02', [
    ['811', 1],
    ['1111', -1],
  ]);
  await journal(f, '2026-09-01', [
    ['4211', 6],
    ['332', -6],
  ]);
  await journal(f, '2026-09-15', [
    ['332', 4],
    ['1121', -4],
  ]);
  await journal(f, '2026-10-01', [
    ['82111', 5],
    ['3334', -5],
  ]);
  await journal(f, '2026-10-20', [
    ['3334', 3],
    ['1121', -3],
  ]);
  await journal(f, '2026-11-01', [
    ['1121', 200],
    ['3411', -200],
  ]);
  await journal(f, '2026-12-01', [
    ['3411', 50],
    ['1121', -50],
  ]);
  // verifier-2 r123b M1 and S3 2: a stake in another entity contributed as
  // capital (2281, on 263), and a provision for it against the revaluation
  // reserve (2292 on 264, 412's debit on 416), all without cash.
  await journal(f, '2026-12-15', [
    ['2281', 30],
    ['41111', -30],
  ]);
  await journal(f, '2026-12-20', [
    ['412', 2],
    ['2292', -2],
  ]);
  t.pass('posted');
});

test('listed: B01-DN, B02-DN, B03-DN apply to the tt99 company only', async (t) => {
  const ids = ['VN-B01-DN', 'VN-B02-DN', 'VN-B03-DN'];
  const on = async (fyo: Fyo) => {
    const list = await read(fyo, 'list_statutory_forms', {});
    return Object.fromEntries(
      (list.forms as Any[])
        .filter((x) => x.country === 'Vietnam')
        .map((x) => [x.id, x.applies])
    );
  };
  const a = await on(tt99);
  const b = await on(tt133);
  t.deepEqual(
    ids.map((id) => [id, a[id], b[id]]),
    ids.map((id) => [id, true, false]),
    'tt99: they apply; tt133: they do not'
  );
  t.deepEqual(
    [a['VN-B01a-DNN'], b['VN-B01a-DNN']],
    [false, true],
    "Circular 133's B01a-DNN the other way round"
  );
  const list = await read(tt99, 'list_statutory_forms', {});
  const b01 = list.forms.find((x: Any) => x.id === 'VN-B01-DN');
  t.deepEqual(
    [b01.status, /secondary/.test(b01.statusNote), b01.checks[0].lines],
    ['preview', true, ['280', '440']],
    'a preview, its source secondary, 280 = 440'
  );
  t.end();
});

test('task vn10: a form with no onlyWithBalance line is, byte for byte, what it was before the flag', async (t) => {
  // The accounts no line takes come in the order setup made them, which
  // varies: put in order here, so the pin is on the form.
  const hash = async (args: Record<string, unknown>) => {
    const out = await read(tt99, 'get_statutory_form', {
      form: 'VN-B01-DN',
      ...END,
      ...args,
    });
    for (const list of Object.values(out.coverage ?? {}))
      if (Array.isArray(list))
        list.sort((a: Any, b: Any) => (a.account < b.account ? -1 : 1));
    return createHash('sha256')
      .update(out.csv ?? JSON.stringify(out))
      .digest('hex')
      .slice(0, 16);
  };
  t.deepEqual(
    [await hash({}), await hash({ format: 'csv' })],
    ['8305054c064200f1', 'b9720af7014e1b58'],
    "B01-DN's result and CSV (change these only with the form)"
  );
  t.end();
});

test('B02-DN: the year, line by line', async (t) => {
  const r = await read(tt99, 'get_statutory_form', {
    form: 'VN-B02-DN',
    ...YEAR,
  });
  t.deepEqual(
    cur(r, [
      '01',
      '02',
      '10',
      '11',
      '20',
      '21',
      '22',
      '23',
      '24',
      '25',
      '26',
      '30',
      '31',
      '32',
      '40',
      '50',
      '51',
      '52',
      '60',
      '70',
      '71',
    ]),
    [
      ['01', M(100)],
      ['02', M(5)],
      ['10', M(95)],
      ['11', M(40)],
      ['20', M(55)],
      ['21', M(0)],
      ['22', M(3)],
      ['23', M(1)],
      ['24', M(0)],
      ['25', M(8)],
      ['26', M(14)],
      ['30', M(35)],
      ['31', M(4)],
      ['32', M(1)],
      ['40', M(3)],
      ['50', M(38)],
      ['51', M(5)],
      ['52', M(0)],
      ['60', M(33)],
      ['70', M(0)],
      ['71', M(0)],
    ],
    '30 = 20 + 21 + 22 - (23 + 25 + 26); 60 = 50 - 51 - 52'
  );
  t.deepEqual(
    ['21', '24', '70', '71'].map((c) => line(r, c).source.kind),
    ['none', 'none', 'none', 'none'],
    '21, 24, 70, 71: not from the books, each with its reason'
  );
  t.deepEqual(
    r.coverage.unmapped,
    [],
    'every income and expense account taken'
  );
  t.end();
});

test('B01-DN: the year end, line by line; 280 = 440', async (t) => {
  const r = await read(tt99, 'get_statutory_form', {
    form: 'VN-B01-DN',
    ...END,
  });
  t.deepEqual(
    cur(r, [
      '100',
      '110',
      '111',
      '120',
      '125',
      '130',
      '131',
      '132',
      '140',
      '141',
      '160',
      '162',
      '200',
      '220',
      '221',
      '222',
      '223',
      '260',
      '263',
      '264',
      '280',
      '300',
      '310',
      '311',
      '312',
      '313',
      '314',
      '315',
      '321',
      '400',
      '411',
      '411a',
      '411b',
      '416',
      '420',
      '420a',
      '420b',
      '440',
    ]),
    [
      ['100', M(1095)],
      ['110', M(960)],
      ['111', M(960)],
      ['120', M(0)],
      ['125', M(0)],
      ['130', M(109)],
      ['131', M(105)],
      ['132', M(4)],
      ['140', M(20)],
      ['141', M(20)],
      ['160', M(6)],
      ['162', M(6)],
      ['200', M(146)],
      ['220', M(118)],
      ['221', M(118)],
      ['222', M(120)],
      ['223', M(-2)],
      ['260', M(28)],
      ['263', M(30)],
      ['264', M(-2)],
      ['280', M(1241)],
      ['300', M(186)],
      ['310', M(186)],
      ['311', M(0)],
      ['312', M(20)],
      ['313', M(2)],
      ['314', M(12)],
      ['315', M(2)],
      ['321', M(150)],
      ['400', M(1055)],
      ['411', M(1030)],
      ['411a', M(1030)],
      ['411b', M(0)],
      ['416', M(-2)],
      ['420', M(27)],
      ['420a', M(-6)],
      ['420b', M(33)],
      ['440', M(1241)],
    ],
    'each line from its accounts; the year not closed is in 420b'
  );
  t.deepEqual(
    r.checks.map((c: Any) => [c.id, c.ties]),
    [['assets-equal-sources', true]],
    '280 = 440, both columns'
  );
  t.deepEqual(
    [r.coverage.unmapped, r.coverage.overlapping],
    [[], []],
    "every account of Circular 99's chart is taken, none twice on a side"
  );
  t.equal(
    line(r, '211').source.kind,
    'none',
    'a long-term line Pacioli cannot tell apart (no term on a balance): empty, with the reason'
  );
  const codes = (r.lines as Any[])
    .filter((l) => !l.checkOnly)
    .map((l) => l.code);
  t.deepEqual(
    codes,
    B01_DN_CODES,
    "the printed form's 126 Mã số, in its order (typed from the PDF)"
  );
  t.end();
});

test('B03-DN: indirect; 50 = the cash flow statement; 70 = B01-DN 110', async (t) => {
  const r = await read(tt99, 'get_statutory_form', {
    form: 'VN-B03-DN',
    ...YEAR,
  });
  t.deepEqual(
    cur(r, ['01', '15', '21', '33', '34', '36', '60', '70']),
    [
      ['01', M(38)],
      ['15', M(-3)],
      ['21', M(-120)],
      ['33', M(200)],
      ['34', M(-50)],
      ['36', M(-4)],
      ['60', M(0)],
      ['70', M(960)],
    ],
    'profit 38; CIT paid (3); the asset (120); the loan taken 200 and repaid 50 (gross: task vn10); dividends paid (4) through 332; cash 960'
  );
  t.deepEqual(
    r.checks.map((c: Any) => [c.id, c.ties]),
    [
      ['net-cash-equals-cash-flow', true],
      ['closing-cash-equals-b01', true],
      // core2 r124: 60 = B01-DN's opening 110.
      ['opening-cash-equals-b01', true],
    ],
    'every cash flow lands on a line; 70 = B01-DN 110; 60 = its opening 110'
  );
  const printed = (r.lines as Any[])
    .filter((l) => !l.checkOnly)
    .map((l) => l.code);
  t.deepEqual(
    printed,
    [
      '01',
      '02',
      '03',
      '04',
      '05',
      '06',
      '07',
      '08',
      '09',
      '10',
      '11',
      '12',
      '13',
      '14',
      '15',
      '16',
      '17',
      '20',
      '21',
      '22',
      '23',
      '24',
      '25',
      '26',
      '27',
      '30',
      '31',
      '32',
      '33',
      '34',
      '35',
      '36',
      '40',
      '50',
      '60',
      '61',
      '70',
    ],
    "the indirect form's codes, in order"
  );
  t.equal(
    line(r, '08').amounts.current,
    M(
      ['01', '02', '03', '04', '05', '06', '07']
        .map((c) => Number(line(r, c).amounts.current) / 1000000)
        .reduce((a, b) => a + b, 0)
    ),
    '08 = 01 + 02 + … + 07'
  );
  t.end();
});

test('CSV and PDF: the form in its own words', async (t) => {
  const csv = (
    await read(tt99, 'get_statutory_form', {
      form: 'VN-B01-DN',
      ...END,
      format: 'csv',
    })
  ).csv as string;
  t.ok(
    /Mẫu số B01-DN/.test(csv) &&
      /Mã số/.test(csv) &&
      /\n"?- Cổ phiếu phổ thông có quyền biểu quyết"?,411a,/.test(csv),
    'CSV: the form number, Mã số, 411a with its words'
  );
  const pdf = await read(tt99, 'print_statutory_form', {
    form: 'VN-B02-DN',
    ...YEAR,
  });
  t.equal(
    Buffer.from(pdf.pdfBase64, 'base64').subarray(0, 5).toString(),
    '%PDF-',
    'PDF: printed'
  );
  t.end();
});

test('refusals: each circular its own forms', async (t) => {
  const own = await refusal(tt133, 'get_statutory_form', {
    form: 'VN-B01-DN',
    ...END,
  });
  t.deepEqual(
    own.slice(0, 2),
    ['BUSINESS_RULE_VIOLATION', 'FORM_NOT_FOR_ORGANIZATION_TYPE'],
    'a tt133 company: B01-DN refused'
  );
  t.ok(/Circular 99/.test(own[2]) && /B01a-DNN/.test(own[2]), own[2]);
  const back = await refusal(tt99, 'get_statutory_form', {
    form: 'VN-B01a-DNN',
    ...END,
  });
  t.ok(
    back[1] === 'FORM_NOT_FOR_ORGANIZATION_TYPE' && /VN-B01-DN/.test(back[2]),
    `a tt99 company: B01a-DNN refused, pointing at VN-B01-DN (${back[2]})`
  );
  t.end();
});

/* core2 r125: B09-DN, the notes, as previews (vnTT99Notes.ts). */
const moves = (out: Any, code: string) =>
  ['periodOpening', 'increase', 'decrease', 'periodClosing'].map(
    (k) => line(out, code)?.amounts[k]
  );
const both = (out: Any, codes: string[]) =>
  codes.map((c) => [
    c,
    line(out, c)?.amounts.current,
    line(out, c)?.amounts.opening,
  ]);
const ties = (out: Any) => out.checks.map((c: Any) => [c.id, c.ties]);

test('B09-DN: the outline, every section of the printed form, and who fills it', async (t) => {
  const out = await read(tt99, 'get_statutory_form', {
    form: 'VN-B09-DN',
    ...YEAR,
  });
  t.deepEqual(
    out.lines.map((l: Any) => l.code),
    [
      'I',
      'II',
      'III',
      'IV',
      'V',
      ...range(1, 12).map((n) => `V.${n}`),
      'V.12.2',
      ...range(13, 32).map((n) => `V.${n}`),
      'VII',
      'VIII',
      'IX',
      'X',
    ],
    'I–V, V.1–V.32, VII–X (the printed form has no VI)'
  );
  const filled = out.lines
    .filter((l: Any) => /Pacioli fills this table/.test(l.source.reason ?? ''))
    .map((l: Any) => [
      l.code,
      /VN-B09-DN-[A-Z0-9]+/.exec(l.source.reason)?.[0],
    ]);
  t.deepEqual(
    filled,
    [
      ['V.1', 'VN-B09-DN-V01'],
      ['V.2', 'VN-B09-DN-V02'],
      ['V.3', 'VN-B09-DN-V03'],
      ['V.4', 'VN-B09-DN-V04'],
      ['V.5', 'VN-B09-DN-V04'],
      ['V.7', 'VN-B09-DN-V07'],
      ['V.8', 'VN-B09-DN-V07'],
      ['V.9', 'VN-B09-DN-V09'],
      ['V.10', 'VN-B09-DN-V09'],
      ['V.11', 'VN-B09-DN-V09'],
      ['V.12', 'VN-B09-DN-V12'],
      ['V.12.2', 'VN-B09-DN-V12B'],
      ['V.13', 'VN-B09-DN-V09'],
      ['V.14', 'VN-B09-DN-V14'],
      ['V.15', 'VN-B09-DN-V14'],
      ['V.16', 'VN-B09-DN-V16'],
      ['V.17', 'VN-B09-DN-V17'],
      ['V.18', 'VN-B09-DN-V18'],
      ['V.19', 'VN-B09-DN-V19'],
      ['V.20', 'VN-B09-DN-V18'],
      ['V.21', 'VN-B09-DN-V18'],
      ['V.22', 'VN-B09-DN-V18'],
      ['V.23', 'VN-B09-DN-V23'],
      ['V.25', 'VN-B09-DN-V25'],
      ['V.26', 'VN-B09-DN-V23'],
      ['V.27', 'VN-B09-DN-V27'],
      ['V.29', 'VN-B09-DN-V29'],
      ['VII', 'VN-B09-DN-VII'],
    ],
    'each table Pacioli fills, named on its section'
  );
  t.deepEqual(
    ['V.6', 'V.24', 'V.28'].map((c) => line(out, c).fill.en),
    [
      'The accountant fills this in; Pacioli does not tell overdue or doubtful debts here.',
      'The accountant writes this note.',
      'The accountant writes this note.',
    ],
    'bad debts, preference shares and revaluation: the accountant, who is told so'
  );
  t.end();
});

test('B09-DN V.1 cash and V.3, V.17 by party', async (t) => {
  const v1 = await read(tt99, 'get_statutory_form', {
    form: 'VN-B09-DN-V01',
    ...END,
  });
  t.deepEqual(
    both(v1, ['1.1', '1.2', '1.3', '1T']),
    [
      ['1.1', M(35), M(0)],
      ['1.2', M(925), M(0)],
      ['1.3', M(0), M(0)],
      ['1T', M(960), M(0)],
    ],
    'cash on hand 35, demand deposits 925, total 960; nothing at the start'
  );
  const b01 = await read(tt99, 'get_statutory_form', {
    form: 'VN-B01-DN',
    ...END,
  });
  t.deepEqual(
    [line(v1, '1T').amounts.current, ties(v1)],
    [line(b01, '110').amounts.current, [['cash-equals-b01', true]]],
    "the total is B01-DN's 110, and the check ties"
  );
  const v3 = await read(tt99, 'get_statutory_form', {
    form: 'VN-B09-DN-V03',
    ...END,
  });
  const v17 = await read(tt99, 'get_statutory_form', {
    form: 'VN-B09-DN-V17',
    ...END,
  });
  t.deepEqual(
    [both(v3, ['3a', '3T']), both(v17, ['17a', '17T'])],
    [
      [
        ['3a', M(105), M(0)],
        ['3T', M(105), M(0)],
      ],
      [
        ['17a', M(0), M(0)],
        ['17T', M(0), M(0)],
      ],
    ],
    'A owes 105 (B, who paid 20 ahead, is not netted against it); S was paid 4 ahead, so nothing is owed'
  );
  t.deepEqual(
    [line(v3, '3a').amounts.current, line(b01, '131').amounts.current],
    [M(105), M(105)],
    "V.3 a) is B01-DN's 131"
  );
  t.end();
});

test('B09-DN V.9 fixed assets, V.16 borrowings, V.19 taxes: movements', async (t) => {
  const v9 = await read(tt99, 'get_statutory_form', {
    form: 'VN-B09-DN-V09',
    ...YEAR,
  });
  t.deepEqual(
    [moves(v9, 'A1'), moves(v9, 'A2'), moves(v9, 'A3'), moves(v9, 'D1')],
    [
      [0, 120, 0, 120].map(M),
      [0, 2, 0, 2].map(M),
      [0, 0, 0, 118].map(M),
      [0, 0, 0, 0].map(M),
    ],
    'tangible: cost +120, depreciation +2, net 118; no investment property'
  );
  t.deepEqual(
    ties(v9),
    [
      ['cost-equals-accounts', true],
      ['depreciation-equals-214', true],
    ],
    'cost and depreciation tie to the accounts'
  );
  const v16 = await read(tt99, 'get_statutory_form', {
    form: 'VN-B09-DN-V16',
    ...YEAR,
  });
  t.deepEqual(
    [
      v16.columns.map((c: Any) => c.key),
      moves(v16, '16a'),
      moves(v16, '16dd'),
      ties(v16),
    ],
    [
      ['periodClosing', 'increase', 'decrease', 'periodOpening'],
      [0, 200, 50, 150].map(M),
      [0, 0, 0, 0].map(M),
      [['borrowings-equal-341', true]],
    ],
    'borrowed 200, repaid 50: 150 at the end (the end printed first)'
  );
  const v19 = await read(tt99, 'get_statutory_form', {
    form: 'VN-B09-DN-V19',
    ...YEAR,
  });
  t.deepEqual(
    [
      moves(v19, '19.3331'),
      moves(v19, '19.3334'),
      moves(v19, '19aT'),
      ties(v19),
    ],
    [
      [0, 10, 0, 10].map(M),
      [0, 5, 3, 2].map(M),
      [0, 15, 3, 12].map(M),
      [['taxes-equal-333', true]],
    ],
    'VAT 10 payable; CIT 5 payable, 3 paid; total 12 = 333'
  );
  t.end();
});

test("B09-DN V.27 a): owners' equity; its closing is B01-DN's 400", async (t) => {
  const v27 = await read(tt99, 'get_statutory_form', {
    form: 'VN-B09-DN-V27',
    ...YEAR,
  });
  t.deepEqual(
    [moves(v27, '1'), moves(v27, '5'), moves(v27, '7'), moves(v27, '9')],
    [
      [0, 1030, 0, 1030].map(M),
      [0, 0, 2, -2].map(M),
      [0, 33, 6, 27].map(M),
      [0, 1063, 8, 1055].map(M),
    ],
    'capital 1030; revaluation −2; profit 33 less the 6 dividend; total 1055'
  );
  const b01 = await read(tt99, 'get_statutory_form', {
    form: 'VN-B01-DN',
    ...END,
  });
  t.equal(
    line(v27, '9').amounts.periodClosing,
    line(b01, '400').amounts.current,
    "the closing total is B01-DN's 400"
  );
  t.end();
});

test('B09-DN VII: the income statement notes, as B02-DN', async (t) => {
  const vii = await read(tt99, 'get_statutory_form', {
    form: 'VN-B09-DN-VII',
    ...YEAR,
  });
  t.deepEqual(
    cur(vii, [
      '1a1',
      '1a2',
      '1a5',
      '1a',
      '2',
      '3',
      '5',
      '6',
      '7',
      '8',
      '9a',
      '9b',
      '11a',
      '11b',
      '11',
    ]),
    [
      ['1a1', M(100)],
      ['1a2', M(0)],
      ['1a5', M(0)],
      ['1a', M(100)],
      ['2', M(5)],
      ['3', M(40)],
      ['5', M(3)],
      ['6', M(1)],
      ['7', M(4)],
      ['8', M(1)],
      ['9a', M(14)],
      ['9b', M(8)],
      ['11a', M(5)],
      ['11b', M(0)],
      ['11', M(5)],
    ],
    'each note line'
  );
  const b02 = await read(tt99, 'get_statutory_form', {
    form: 'VN-B02-DN',
    ...YEAR,
  });
  t.deepEqual(
    [
      ['1a', '01'],
      ['2', '02'],
      ['3', '11'],
      ['5', '22'],
      ['6', '23'],
      ['7', '31'],
      ['8', '32'],
      ['9a', '26'],
      ['9b', '25'],
      ['11a', '51'],
      ['11b', '52'],
    ].map(
      ([n, b]) => line(vii, n).amounts.current === line(b02, b).amounts.current
    ),
    Array(11).fill(true),
    "every total is B02-DN's line"
  );
  t.deepEqual(ties(vii), [['revenue-equals-b02', true]], '1 = B02-DN 01');
  t.end();
});

test('B09-DN VII: each revenue sub-account on its line; the check holds them', async (t) => {
  const r = await company({ country: 'Vietnam', organizationType: 'tt99' });
  for (const [code, v] of [
    ['5112', 7],
    ['5113', 11],
    ['5118', 13],
  ] as [string, number][])
    await journal(r, '2026-05-01', [
      ['1111', v],
      [code, -v],
    ]);
  const vii = await read(r, 'get_statutory_form', {
    form: 'VN-B09-DN-VII',
    ...YEAR,
  });
  t.deepEqual(
    [cur(vii, ['1a1', '1a2', '1a5', '1a']), ties(vii)],
    [
      [
        ['1a1', M(7)],
        ['1a2', M(11)],
        ['1a5', M(13)],
        ['1a', M(31)],
      ],
      [['revenue-equals-b02', true]],
    ],
    'finished products (5112) 7, services 11, other 13: 31 = B02-DN 01'
  );
  t.end();
});

test('B09-DN V.19: a fee on 3339 is its last row (verifier-2 r125 S4 2)', async (t) => {
  const g = await company({ country: 'Vietnam', organizationType: 'tt99' });
  await journal(g, '2026-03-01', [
    ['6425', 2],
    ['3339', -2],
  ]);
  await journal(g, '2026-03-20', [
    ['3339', 1],
    ['1111', -1],
  ]);
  const v19 = await read(g, 'get_statutory_form', {
    form: 'VN-B09-DN-V19',
    ...YEAR,
  });
  t.deepEqual(
    [moves(v19, '19.3339'), moves(v19, '19aT'), ties(v19)],
    [[0, 2, 1, 1].map(M), [0, 2, 1, 1].map(M), [['taxes-equal-333', true]]],
    'a fee of 2 payable, 1 paid: 1 owed, in the total and = 333'
  );
  t.end();
});

test('close', async (t) => {
  for (const fyo of opened) await fyo.close().catch(() => undefined);
  await closeCore();
  t.end();
});
