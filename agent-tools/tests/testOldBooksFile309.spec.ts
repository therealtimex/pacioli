/**
 * Issue 309: is the old trial balance whole, and is it in the layout that is
 * read? Made-up figures (shared rule 9).
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { formatUnits } from '../decimal';
import { FIGURES, FileProblem, readOldFile } from '../oldBooks/file';
import { headingDates } from '../oldBooks/headingDates';

const CHART = new Map<string, string | null>([
  ['111', null],
  ['1111', '111'],
  ['131', null],
  ['242', null],
  ['331', null],
  ['411', null],
]);
const HEAD = [
  'CÔNG TY MẪU,,,,,,,',
  'Từ ngày 01/01/2026 đến ngày 31/12/2026,,,,,,,',
  'TK,Tên,Nợ,Có,Nợ,Có,Nợ,Có',
  'A,B,1,2,3,4,5,6',
];
const ROWS = [
  '111,Tiền mặt,1000,,500,300,1200,',
  '1111,Tiền Việt Nam,1000,,500,300,1200,',
  '131,Phải thu,500,200,300,500,400,300',
  '242,Trả trước,300,,,,300,',
  '331,Phải trả,,600,,,,600',
  '411,Vốn,,1000,,,,1000',
];
const TOTAL = 'Tổng cộng,,1800,1800,800,800,1900,1900';
const read = (rows = ROWS, total: string | null = TOTAL, head = HEAD) =>
  readOldFile([...head, ...rows, ...(total ? [total] : [])].join('\n'), CHART);
const swap = (from: string, to: string) =>
  ROWS.map((r) => (r === from ? to : r));
const short = (p: FileProblem) =>
  [
    p.kind,
    'code' in p ? p.code : '',
    'part' in p ? p.part : '',
    'by' in p ? formatUnits(p.by, 0) : '',
  ]
    .filter(Boolean)
    .join(' ');
const said = (f: ReturnType<typeof read>) => f.problems.map(short);

test('309: a whole file', (t) => {
  const f = read();
  t.deepEqual(said(f), [], 'nothing to say');
  t.deepEqual(f.rounding, [], 'and nothing rounded');
  t.notOk(f.isOtherLayout, 'its layout is the one that is read');
  t.deepEqual(
    FIGURES.map((x) => formatUnits(f.totals[x], 0)),
    ['1800', '1800', '800', '800', '1900', '1900'],
    'the totals, each account once'
  );
  t.deepEqual(f.dates, ['2026-01-01', '2026-12-31'], 'the days it names');
  t.equal(f.heading[0], 'CÔNG TY MẪU', 'its own first line');
  t.equal(f.unit, null);
  t.end();
});

test('309: a row is missing, or can’t be read', (t) => {
  const without = ROWS.filter((r) => !r.startsWith('242'));
  t.deepEqual(
    said(read(without, null)),
    ['sides opening -300', 'sides closing -300'],
    'each row adds up, the file doesn’t'
  );
  t.deepEqual(
    said(read(without)),
    ['sides opening -300', 'sides closing -300', 'left out'],
    'its own total says so too'
  );
  t.ok(
    said(read(swap(ROWS[3], '242,Trả trước,3oo,,,,300,'))).includes(
      'unreadable 242'
    ),
    'not a number'
  );
  t.ok(
    said(read([...ROWS, ROWS[3]], null)).includes('twice 242'),
    'the same account twice'
  );
  const nameless = read(swap(ROWS[3], ',Trả trước,300,,,,300,'));
  const gone = nameless.problems.find((p) => p.kind === 'left out');
  t.ok(gone && 'text' in gone && /Trả trước/.test(gone.text), 'without a code');
  t.end();
});

test('309: rows and parents that don’t add up', (t) => {
  t.deepEqual(
    said(read(swap(ROWS[1], '1111,Tiền Việt Nam,1000,,500,200,1300,'))),
    ['parent 111 period 100', 'parent 111 closing -100']
  );
  t.deepEqual(said(read(swap(ROWS[3], '242,Trả trước,300,,,,350,'), null)), [
    'row 242 -50',
    'sides closing 50',
  ]);
  t.end();
});

test('309: another layout', (t) => {
  // The closing balances before the movements.
  const other = ROWS.map((r) => {
    const c = r.split(',');
    return [...c.slice(0, 4), c[6], c[7], c[4], c[5]].join(',');
  });
  t.ok(read(other, null).isOtherLayout, 'most rows can’t be that');
  t.end();
});

test('309: whole amounts, rounded one by one', (t) => {
  const f = read(swap(ROWS[1], '1111,Tiền Việt Nam,1000,,500,301,1199,'));
  t.deepEqual(said(f), [], 'no problem');
  t.deepEqual(
    f.rounding.map(short),
    ['parent 111 period -1', 'parent 111 closing 1'],
    'but told'
  );
  const decimals = read(
    swap(ROWS[1], '1111,Tiền Việt Nam,1000,,500,300.5,1199.5,')
  );
  t.deepEqual(
    said(decimals),
    ['parent 111 period -0.5', 'parent 111 closing 0.5'],
    'with decimals nothing was rounded away'
  );
  t.end();
});

test('309: what the file says about its amounts', (t) => {
  for (const line of [
    'Đơn vị tính: nghìn đồng',
    'ĐVT: 1.000 đồng',
    'Đơn vị: triệu đồng',
    'In thousands of VND',
  ])
    t.ok(read(ROWS, TOTAL, [line, ...HEAD]).unit, line);
  for (const line of ['Đơn vị tính: đồng', 'ĐVT: VND', 'Số 12 Trần Phú'])
    t.equal(read(ROWS, TOTAL, [line, ...HEAD]).unit, null, line);
  t.end();
});

test('309: memorandum accounts, and the imports’ own example', (t) => {
  t.deepEqual(said(read([...ROWS, '001,Tài sản thuê,900,,,,900,'])), []);
  const f = readOldFile(
    fs.readFileSync(
      path.join(__dirname, 'fixtures', 'cdsps-synthetic.csv'),
      'utf8'
    ),
    CHART
  );
  t.notOk(f.isOtherLayout);
  t.comment(said(f).join('; '));
  t.end();
});

test('309: the days that a heading names', (t) => {
  const JANUARY = ['2027-01-01', '2027-01-31'];
  const YEAR = ['2026-01-01', '2026-12-31'];
  for (const [words, days] of [
    ['Từ ngày 01/01/2027 đến ngày 31/01/2027', JANUARY],
    ['Từ ngày 01-01-2027 đến ngày 31-01-2027', JANUARY],
    ['Từ 1.1.2027 đến 31.1.2027', JANUARY],
    ['2027-01-01 – 2027-01-31', JANUARY],
    ['Từ ngày 01 tháng 01 năm 2027 đến ngày 31 tháng 01 năm 2027', JANUARY],
    ['Tháng 01 năm 2027', JANUARY],
    ['THÁNG 1/2027', JANUARY],
    ['Tháng 01 năm 2027'.normalize('NFD'), JANUARY],
    ['Kỳ: 01/2027', JANUARY],
    ['Tháng 02 năm 2028', ['2028-02-01', '2028-02-29']],
    ['Từ tháng 01/2027 đến tháng 03/2027', ['2027-01-01', '2027-03-31']],
    ['Quý I/2027', ['2027-01-01', '2027-03-31']],
    ['Quý IV năm 2026', ['2026-10-01', '2026-12-31']],
    ['Quý 2 năm 2027', ['2027-04-01', '2027-06-30']],
    ['Năm 2026', YEAR],
    ['6 tháng đầu năm 2027', ['2027-01-01', '2027-06-30']],
    ['9 tháng năm 2027', ['2027-01-01', '2027-09-30']],
    ['6 tháng cuối năm 2027', ['2027-07-01', '2027-12-31']],
    ['Năm tài chính: 2026', YEAR],
    ['Tại ngày 31 tháng 12 năm 2026', ['2026-12-31']],
    ['Thông tư số 133/2016/TT-BTC', []],
    ['Thông tư 99/2025/TT-BTC', []],
    ['Thông tư 08/2019/TT-BTC', []],
    ['Kỳ: 13/2027', []],
    ['Tháng 1/2027, lập ngày 05/02/2027', ['2027-02-05', ...JANUARY]],
    ['31/02/2027', []],
    ['Số hiệu tài khoản, Nợ, Có', []],
  ] as [string, string[]][])
    t.deepEqual(headingDates(['CÔNG TY MẪU', words]), days, words);
  t.end();
});
