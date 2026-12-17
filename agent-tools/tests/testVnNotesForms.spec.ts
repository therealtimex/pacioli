/**
 * #108 part 2 (lead core2-task r121): TT133's B01b-DNN (the statement of
 * financial position, short and long term) and B09-DNN (the notes: the
 * tables the books fill, and the outline), as forms; F01-DNN's two-sided
 * accounts; and pins for r120's surviving mutants.
 *
 * A synthetic TT133 company: in 2025 capital, a fixed asset bought and
 * depreciated, a sale (left open, so 2026 starts from them). In 2026: cash
 * to the bank; a fixed asset bought, depreciated, and an old one sold; a
 * loan drawn and part repaid; customer A on credit and part collected,
 * customer B paying in advance; supplier 1 on credit and part paid,
 * supplier 2 paid in advance; goods sold; services sold for cash; selling
 * and administration expenses; VAT and income tax charged and part paid; a
 * dividend. In 2027 only a loan repayment.
 *
 * Worked by hand (millions):
 * - 2111: 50 | +120 −20 | 150; 2141: 10 | +24 −8 | 26 (V.5);
 * - 131: A owes 30, B paid 7 ahead; 331: owed to 1 15, paid ahead to 2 9
 *   (V.3, V.9, B01b 131/132/411/412, F01 both sides);
 * - 3331: +10 −6 = 4; 3334: +4 −3 = 1 (V.10); 3411: +200 −50 = 150 (V.11);
 * - profit 2025 20, 2026 120 + 15 − 30 − 6 − 24 − 12 − 4 = 59; equity
 *   820 | +59 −5 | 874 (V.13, as B01a-DNN's 400);
 * - revenue 5111 100, 5113 20; 632 30; 6421 6; 6422 24; 711 15; 811 12;
 *   821 4 (VI, as B02-DNN).
 *
 * All names and figures are made up (shared rule 9).
 */
import { createHash } from 'crypto';
import { LOANS_MADE_CODE } from 'regional/forms/types';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { renderForm } from '../print/formPdf';
import { setupVnTestFyo } from './vnFixture';

const APPROVER_TOKEN = 'test-approver-token-vn-notes-0123456789';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });
let seq = 0;
const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `vnnotes-${tool}-${++seq}`,
    agentId: 'notes-agent',
    reason: 'notes forms test',
    ...input,
  });
async function post(date: string, ref: string, lines: Any[]) {
  const je = await write('create_draft_journal_entry', {
    date,
    referenceNumber: ref,
    userRemark: `synthetic ${ref}`,
    lines,
  });
  const req = await write('request_batch_approval', {
    documents: [{ schemaName: 'JournalEntry', name: je.name }],
  });
  await decideBatch(
    fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'ok',
    },
    APPROVER_TOKEN
  );
  const out = await write('submit_batch', { batchId: req.batch.id });
  if (out.posted !== 1) throw new Error(JSON.stringify(out.stoppedAt));
}
const form = (id: string, args: Record<string, unknown>) =>
  read('get_statutory_form', { form: id, ...args });
const line = (out: Any, code: string) =>
  out.lines.find((l: Any) => l.code === code);
const M = (millions: number) => `${millions * 1000000}.00`;
const m = (n: number) => String(n * 1000000);
const Y26 = { fromDate: '2026-01-01', toDate: '2026-12-31' };
const END26 = { asOf: '2026-12-31' };
/** A line's four movement figures, in the form's order of columns. */
const moves = (out: Any, code: string) =>
  ['periodOpening', 'increase', 'decrease', 'periodClosing'].map(
    (c) => line(out, code)?.amounts[c]
  );
const A = 'KH Mẫu A';
const B = 'KH Mẫu B';
const S1 = 'NCC Mẫu 1';
const S2 = 'NCC Mẫu 2';

test('setup: 2025, 2026 and 2027 on a TT133 company', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  for (const [name, role] of [
    [A, 'Customer'],
    [B, 'Customer'],
    [S1, 'Supplier'],
    [S2, 'Supplier'],
  ])
    await write('create_party', { name, role });
  const je = (date: string, ref: string, lines: [string, number, string?][]) =>
    post(
      date,
      ref,
      lines.map(([account, v, party]) => ({
        account,
        ...(v > 0 ? { debit: m(v) } : { credit: m(-v) }),
        ...(party ? { party } : {}),
      }))
    );
  await je('2025-06-01', 'VON', [
    ['1111', 800],
    ['4111', -800],
  ]);
  await je('2025-06-10', 'TSCD-25', [
    ['2111', 50],
    ['1111', -50],
  ]);
  await je('2025-07-01', 'BH-25', [
    ['1111', 30],
    ['5111', -30],
  ]);
  await je('2025-12-31', 'KH-25', [
    ['64224', 10],
    ['2141', -10],
  ]);

  await je('2026-01-05', 'NOP-NH', [
    ['1121-02', 300],
    ['1111', -300],
  ]);
  await je('2026-01-10', 'TSCD', [
    ['2111', 120],
    ['1121-02', -120],
  ]);
  await je('2026-02-01', 'VAY', [
    ['1121-02', 200],
    ['3411', -200],
  ]);
  await je('2026-03-01', 'BH-A', [
    ['131', 110, A],
    ['5111', -100],
    ['33311', -10],
  ]);
  await je('2026-04-01', 'THU-A', [
    ['1121-02', 80],
    ['131', -80, A],
  ]);
  await je('2026-04-15', 'UNG-B', [
    ['1121-02', 7],
    ['131', -7, B],
  ]);
  await je('2026-05-01', 'MUA', [
    ['1561', 40],
    ['331', -40, S1],
  ]);
  await je('2026-06-01', 'TRA-1', [
    ['331', 25, S1],
    ['1121-02', -25],
  ]);
  await je('2026-06-15', 'UNG-2', [
    ['331', 9, S2],
    ['1121-02', -9],
  ]);
  await je('2026-07-01', 'DV', [
    ['1111', 20],
    ['5113-05', -20],
  ]);
  await je('2026-07-15', 'TRA-VAY', [
    ['3411', 50],
    ['1121-02', -50],
  ]);
  await je('2026-08-01', 'THANH-LY', [
    ['2141', 8],
    ['811', 12],
    ['2111', -20],
  ]);
  await je('2026-08-01', 'THU-TL', [
    ['1111', 15],
    ['711', -15],
  ]);
  await je('2026-09-01', 'CPBH', [
    ['6421', 6],
    ['1111', -6],
  ]);
  await je('2026-10-01', 'CO-TUC', [
    ['4211', 5],
    ['1111', -5],
  ]);
  await je('2026-10-20', 'NOP-GTGT', [
    ['33311', 6],
    ['1121-02', -6],
  ]);
  await je('2026-12-31', 'KHAU-HAO', [
    ['64224', 24],
    ['2141', -24],
  ]);
  await je('2026-12-31', 'GIA-VON', [
    ['632', 30],
    ['1561', -30],
  ]);
  await je('2026-12-31', 'THUE-TNDN', [
    ['821', 4],
    ['3334', -4],
  ]);
  await je('2026-12-31', 'NOP-TNDN', [
    ['3334', 3],
    ['1121-02', -3],
  ]);

  await je('2027-03-01', 'TRA-VAY-27', [
    ['3411', 100],
    ['1121-02', -100],
  ]);
  t.end();
});

test('task vn10: a form with no onlyWithBalance line is, byte for byte, what it was before the flag', async (t) => {
  // The accounts no line takes come in the order setup made them, which
  // varies: put in order here, so the pin is on the form.
  const hash = async (args: Record<string, unknown>) => {
    const out = await form('VN-B01b-DNN', { ...END26, ...args });
    for (const list of Object.values(out.coverage ?? {}))
      if (Array.isArray(list))
        list.sort((a: Any, b: Any) => (a.account < b.account ? -1 : 1));
    // Issue 198: the note's sentences on loans made, its one change since.
    if (out.form)
      out.form.statusNote = out.form.statusNote.replace(
        / Loans made \(kept in 1288\).*$/,
        ''
      );
    return createHash('sha256')
      .update(
        // Issue 198: and its lines' sources, which name the loans' account.
        out.csv ??
          JSON.stringify(out)
            .split(`,"exclude":["${LOANS_MADE_CODE}"]`)
            .join('')
            .split(`,"${LOANS_MADE_CODE}"`)
            .join('')
      )
      .digest('hex')
      .slice(0, 16);
  };
  t.deepEqual(
    [await hash({}), await hash({ format: 'csv' })],
    ['1dbc67665430dda2', 'd3bba989377c9a13'],
    "B01b-DNN's result and CSV (change these only with the form)"
  );
  t.end();
});

test('listed for a TT133 company: B01b-DNN and B09-DNN, previews', async (t) => {
  const list = await read('list_statutory_forms', {});
  const ids = (list.forms as Any[])
    .filter((f) => f.country === 'Vietnam')
    .map((f) => f.id);
  t.deepEqual(
    ids,
    [
      'VN-B01a-DNN',
      'VN-B01b-DNN',
      'VN-B02-DNN',
      'VN-B03-DNN',
      'VN-B09-DNN',
      'VN-B09-DNN-V01',
      'VN-B09-DNN-V02',
      'VN-B09-DNN-V03',
      'VN-B09-DNN-V04',
      'VN-B09-DNN-V05',
      'VN-B09-DNN-V06',
      'VN-B09-DNN-V07',
      'VN-B09-DNN-V08',
      'VN-B09-DNN-V09',
      'VN-B09-DNN-V10',
      'VN-B09-DNN-V11',
      'VN-B09-DNN-V12',
      'VN-B09-DNN-V13',
      'VN-B09-DNN-VI',
      // #110 part 2 (core2 r123): Circular 99's, not for this company.
      'VN-B01-DN',
      'VN-B02-DN',
      'VN-B03-DN',
      'VN-B09-DN',
      'VN-B09-DN-V01',
      'VN-B09-DN-V02',
      'VN-B09-DN-V03',
      'VN-B09-DN-V04',
      'VN-B09-DN-V07',
      'VN-B09-DN-V09',
      'VN-B09-DN-V12',
      'VN-B09-DN-V12B',
      'VN-B09-DN-V14',
      'VN-B09-DN-V16',
      'VN-B09-DN-V17',
      'VN-B09-DN-V18',
      'VN-B09-DN-V19',
      'VN-B09-DN-V23',
      'VN-B09-DN-V25',
      'VN-B09-DN-V27',
      'VN-B09-DN-V29',
      'VN-B09-DN-VII',
      // core2 r135 (#110): Circular 99's interim statements.
      'VN-B01a-DN',
      'VN-B02a-DN',
      'VN-B03a-DN',
      'VN-B01b-DN',
      'VN-B02b-DN',
      'VN-B03b-DN',
      'VN-B09a-DN',
      // #116 (116-4): TT58's statements, for a micro company only.
      'VN-B01-DNSN',
      'VN-B02-DNSN',
      'VN-F01-DNN',
    ],
    "Vietnam's forms, in order"
  );
  const of = (id: string) => list.forms.find((f: Any) => f.id === id);
  const tt99 = [
    'VN-B01-DN',
    'VN-B02-DN',
    'VN-B03-DN',
    'VN-B09-DN',
    'VN-B09-DN-V01',
    'VN-B09-DN-V02',
    'VN-B09-DN-V03',
    'VN-B09-DN-V04',
    'VN-B09-DN-V07',
    'VN-B09-DN-V09',
    'VN-B09-DN-V12',
    'VN-B09-DN-V12B',
    'VN-B09-DN-V14',
    'VN-B09-DN-V16',
    'VN-B09-DN-V17',
    'VN-B09-DN-V18',
    'VN-B09-DN-V19',
    'VN-B09-DN-V23',
    'VN-B09-DN-V25',
    'VN-B09-DN-V27',
    'VN-B09-DN-V29',
    'VN-B09-DN-VII',
    // core2 r135 (#110): Circular 99's interim statements.
    'VN-B01a-DN',
    'VN-B02a-DN',
    'VN-B03a-DN',
    'VN-B01b-DN',
    'VN-B02b-DN',
    'VN-B03b-DN',
    'VN-B09a-DN',
  ];
  t.ok(
    ids.every(
      (id) =>
        of(id).status === 'preview' &&
        of(id).applies !== (tt99.includes(id) || /-DNSN$/.test(id))
    ),
    "every one a preview; Circular 133's apply here, Circular 99's and 58's don't"
  );
  t.deepEqual(
    of('VN-B09-DNN-V05').columns.map((c: Any) => c.key),
    ['periodOpening', 'increase', 'decrease', 'periodClosing'],
    "V.5's four columns"
  );
  t.end();
});

test('B01b-DNN: short and long term; its totals are B01a-DNN’s', async (t) => {
  const b = await form('VN-B01b-DNN', END26);
  const a = await form('VN-B01a-DNN', END26);
  t.deepEqual(
    b.checks.map((c: Any) => [c.id, c.ties]),
    [['assets-equal-sources', true]],
    '300 = 600'
  );
  for (const col of ['current', 'opening']) {
    t.deepEqual(
      [line(b, '300').amounts[col], line(b, '600').amounts[col]],
      [line(a, '200').amounts[col], line(a, '500').amounts[col]],
      `${col}: 300 = B01a 200, 600 = B01a 500`
    );
  }
  const cur = (code: string) => line(b, code).amounts.current;
  t.deepEqual(
    ['110', '131', '132', '141', '221', '222', '220', '100', '200', '300'].map(
      cur
    ),
    [878, 30, 9, 10, 150, -26, 124, 927, 124, 1051].map(M),
    '110 878; 131 30, 132 9 (by party); 141 10; 221 150, 222 (26), 220 124; 100 927; 200 124; 300 1,051'
  );
  t.deepEqual(
    ['411', '412', '413', '416', '410', '420', '511', '517', '500', '600'].map(
      cur
    ),
    [15, 7, 5, 150, 177, 0, 800, 74, 874, 1051].map(M),
    '411 15, 412 7 (by party); 413 5; 416 150; 410 177, 420 0; 511 800, 517 74; 500 874; 600 1,051'
  );
  t.deepEqual(
    [
      '211',
      '212',
      '214',
      '215',
      '253',
      '260',
      '421',
      '422',
      '424',
      '425',
      '426',
    ].map((c) => [line(b, c).source.kind, cur(c)]),
    Array(11).fill(['none', M(0)]),
    'the lines that need a term are empty, with a reason'
  );
  t.ok(
    /no term/.test(line(b, '425').source.reason) &&
      /long-term lines are empty/.test(b.form.statusNote),
    'and they say why'
  );
  t.end();
});

test('B09-DNN V.5: 211 and 214 moved; tied to the accounts', async (t) => {
  const f = await form('VN-B09-DNN-V05', Y26);
  t.deepEqual(
    moves(f, 'A1'),
    [50, 120, 20, 150].map(M),
    'cost: 50 | +120 −20 | 150'
  );
  t.deepEqual(
    moves(f, 'A2'),
    [10, 24, 8, 26].map(M),
    'depreciation: 10 | +24 −8 | 26'
  );
  t.deepEqual(
    [line(f, 'A3').amounts.periodOpening, line(f, 'A3').amounts.periodClosing],
    [M(40), M(124)],
    'net book value: 40, 124'
  );
  t.deepEqual(
    line(f, 'A3').onlyColumns,
    ['periodOpening', 'periodClosing'],
    'only at the start and the end'
  );
  t.deepEqual(moves(f, 'B1'), [0, 0, 0, 0].map(M), 'no intangible assets');
  t.deepEqual(
    f.checks.map((c: Any) => [c.id, c.ties]),
    [
      ['cost-equals-211', true],
      ['depreciation-equals-214', true],
    ],
    'its checks tie'
  );
  const a = await form('VN-B01a-DNN', END26);
  t.deepEqual(
    [line(f, 'A1').amounts.periodClosing, line(f, 'A2').amounts.periodClosing],
    [
      line(a, '151').amounts.current,
      M(-Number(line(a, '152').amounts.current) / 1000000),
    ],
    "closing: B01a-DNN's 151, and its 152 (in brackets there)"
  );
  const trace = line(f, 'A3').trace.find((x: Any) => x.column === 'increase');
  t.equal(trace?.none, 'not on this column', 'the trace says why it is blank');
  t.end();
});

test('B09-DNN V.3 and V.9: receivables and payables by kind, by party', async (t) => {
  const r = await form('VN-B09-DNN-V03', END26);
  const p = await form('VN-B09-DNN-V09', END26);
  const at = (f: Any, codes: string[]) =>
    codes.map((c) => [line(f, c).amounts.current, line(f, c).amounts.opening]);
  t.deepEqual(
    at(r, ['3a', '3b', '3c', '3d', '3T']),
    [
      [M(30), M(0)],
      [M(9), M(0)],
      [M(0), M(0)],
      [M(0), M(0)],
      [M(39), M(0)],
    ],
    'V.3: customers 30, advances to suppliers 9; total 39'
  );
  t.deepEqual(
    at(p, ['9a', '9b', '9c', '9T']),
    [
      [M(15), M(0)],
      [M(7), M(0)],
      [M(0), M(0)],
      [M(22), M(0)],
    ],
    'V.9: suppliers 15, advances from customers 7; total 22'
  );
  t.deepEqual(
    [
      line(r, '3dd').source.kind,
      line(p, '9d').source.kind,
      line(r, '3a1').source.kind,
    ],
    ['none', 'none', 'none'],
    'bad debts, overdue debts and related parties: for the accountant'
  );
  t.end();
});

test('B09-DNN V.10 and V.11: taxes and borrowings moved', async (t) => {
  const tx = await form('VN-B09-DNN-V10', Y26);
  t.deepEqual(moves(tx, '10.3331'), [0, 10, 6, 4].map(M), 'VAT: +10 −6 = 4');
  t.deepEqual(moves(tx, '10.3334'), [0, 4, 3, 1].map(M), 'CIT: +4 −3 = 1');
  t.deepEqual(
    moves(tx, '10T'),
    [0, 14, 9, 5].map(M),
    'total: 14 payable, 9 paid, 5 owed'
  );
  t.deepEqual(
    tx.checks.map((c: Any) => c.ties),
    [true],
    'total = 333'
  );
  const loans = await form('VN-B09-DNN-V11', Y26);
  t.deepEqual(
    loans.columns.map((c: Any) => c.key),
    ['periodClosing', 'increase', 'decrease', 'periodOpening'],
    "V.11's columns, in the form's order"
  );
  t.deepEqual(
    moves(loans, '11a'),
    [0, 200, 50, 150].map(M),
    'loans: +200 −50 = 150'
  );
  t.deepEqual(
    [line(loans, '11b').source.kind, moves(loans, '11T')],
    ['none', [0, 200, 50, 150].map(M)],
    'no long-term split; total 150 = 341'
  );
  t.end();
});

test("B09-DNN V.13: owners' equity moved, as B01a-DNN's 400; transposed", async (t) => {
  const f = await form('VN-B09-DNN-V13', Y26);
  t.deepEqual(moves(f, '1'), [800, 0, 0, 800].map(M), 'capital 800');
  t.deepEqual(
    moves(f, '6'),
    [20, 59, 5, 74].map(M),
    "profit and funds: 20 | +59 (the year's profit) −5 (the dividend) | 74"
  );
  t.deepEqual(moves(f, '7'), [820, 59, 5, 874].map(M), 'total 820 → 874');
  const a26 = await form('VN-B01a-DNN', END26);
  t.deepEqual(
    [line(f, '7').amounts.periodOpening, line(f, '7').amounts.periodClosing],
    [line(a26, '400').amounts.opening, line(a26, '400').amounts.current],
    "opening and closing: B01a-DNN's 400"
  );
  const csv: string = (
    await read('get_statutory_form', {
      form: 'VN-B09-DNN-V13',
      ...Y26,
      format: 'csv',
    })
  ).csv;
  const rows = csv.trim().split('\n');
  t.ok(
    rows[2].startsWith('Nội dung,Vốn góp của chủ sở hữu,') &&
      rows[5].startsWith('Tăng vốn trong năm,') &&
      rows[5].endsWith(`,${M(59)},${M(59)}`),
    'CSV: the components across, the movements down'
  );
  t.end();
});

test('B09-DNN VI: revenue and expense details, as B02-DNN', async (t) => {
  const f = await form('VN-B09-DNN-VI', Y26);
  const b02 = await form('VN-B02-DNN', Y26);
  const cur = (o: Any, c: string) => line(o, c).amounts.current;
  t.deepEqual(
    [
      '1.1',
      '1.2',
      '1.3',
      '1.4',
      '1',
      '2',
      '3',
      '4',
      '5',
      '6.1',
      '6.2',
      '6',
      '7',
      '8',
      '9',
    ].map((c) => cur(f, c)),
    [100, 0, 20, 0, 120, 0, 30, 0, 0, 24, 6, 30, 15, 12, 4].map(M),
    'goods 100, services 20; cost 30; administration 24, selling 6; other 15 and 12; CIT 4'
  );
  t.deepEqual(
    [
      cur(f, '1'),
      cur(f, '2'),
      cur(f, '3'),
      cur(f, '6'),
      cur(f, '7'),
      cur(f, '8'),
      cur(f, '9'),
    ],
    ['01', '02', '11', '24', '31', '32', '51'].map((c) => cur(b02, c)),
    "1, 2, 3, 6, 7, 8, 9: B02-DNN's 01, 02, 11, 24, 31, 32, 51"
  );
  t.deepEqual(
    f.checks.map((c: Any) => c.ties),
    [true, true],
    'its checks tie'
  );
  t.deepEqual(
    [line(f, '1.1').amounts.comparative, line(f, '6.1').amounts.comparative],
    [M(30), M(10)],
    'last year: goods 30, administration 10'
  );
  t.end();
});

test('B09-DNN: the outline says what Pacioli fills and what the accountant writes', async (t) => {
  const f = await form('VN-B09-DNN', Y26);
  t.ok(
    f.lines.every((l: Any) => l.source.kind === 'none'),
    'headings only'
  );
  const ids = ((await read('list_statutory_forms', {})).forms as Any[]).map(
    (x) => x.id
  );
  t.deepEqual(
    f.lines
      .filter((l: Any) => /^V\.(\d|1[0-3])$/.test(l.code))
      .map((l: Any) => /VN-B09-DNN-V\d\d/.exec(l.source.reason)?.[0])
      .filter((id: string) => ids.includes(id)).length,
    13,
    'V.1 to V.13: each points to a table that is in the list'
  );
  t.ok(
    /VN-B09-DNN-V05/.test(line(f, 'V.5').source.reason) &&
      /accountant/.test(line(f, 'I').source.reason) &&
      /VN-B09-DNN-V04/.test(line(f, 'V.4').source.reason),
    'V.4 and V.5 point to their tables; I is narrative'
  );
  t.end();
});

test('r127 item 4 (bookkeeper, v0.4.8): a line the accountant writes says so, in the result, the CSV and the PDF', async (t) => {
  const f = await form('VN-B09-DNN', Y26);
  t.deepEqual(
    ['I', 'V.4', 'V.5'].map((c) => line(f, c).fill),
    [
      {
        local: 'Kế toán viết phần thuyết minh này.',
        en: 'The accountant writes this note.',
      },
      {
        local: 'Xem VN-B09-DNN-V04.',
        en: 'See VN-B09-DNN-V04.',
      },
      {
        local: 'Xem VN-B09-DNN-V05.',
        en: 'See VN-B09-DNN-V05.',
      },
    ],
    'I narrative, V.4 and V.5 in their own tables: each line says who fills it'
  );
  const v03 = await form('VN-B09-DNN-V03', { asOf: '2026-12-31' });
  t.deepEqual(
    line(v03, '3a1').fill,
    {
      local:
        'Kế toán điền; Pacioli chỉ biết các bên liên kết đã đánh dấu cho thuế, và chưa dùng ở đây.',
      en: 'The accountant fills this in; Pacioli knows only the related parties marked for tax, and does not read them here.',
    },
    'V.3, related parties: the accountant fills it in'
  );
  const csv: string = (
    await read('get_statutory_form', {
      form: 'VN-B09-DNN',
      ...Y26,
      format: 'csv',
    })
  ).csv;
  t.equal(
    csv.split('\n').find((r) => r.includes(',I,')),
    'I. Đặc điểm hoạt động của doanh nghiệp,I,Kế toán viết phần thuyết minh này.,,',
    'the CSV row says it under Ghi chú, its figure columns blank (core2 r132, the bookkeeper’s S4)'
  );
  // core2 r132b (Product/UX r132 S4-2): a row pointing to a note's own
  // form names the note as the page does, with the form's id (its CSV's
  // file name).
  const v3 = csv.split('\n').filter((r) => r.includes('VN-B09-DNN-V03'));
  t.ok(
    v3.length > 0 &&
      v3.every(
        (r) =>
          r.includes(
            '"Xem thuyết minh V.3 (Các khoản phải thu), VN-B09-DNN-V03."'
          ) && !r.includes(',Xem VN-B09-DNN-V03.')
      ),
    'the V.3 pointer: "Xem thuyết minh V.3 (Các khoản phải thu), VN-B09-DNN-V03."'
  );
  const pdf = await read('print_statutory_form', {
    form: 'VN-B09-DNN',
    ...Y26,
  });
  const drawn = await renderForm(pdf.model);
  const at = drawn.texts.indexOf('I. Đặc điểm hoạt động của doanh nghiệp');
  t.ok(
    at >= 0 &&
      drawn.texts
        .slice(at, at + 4)
        .includes('Kế toán viết phần thuyết minh này.') &&
      !drawn.texts.slice(at, at + 4).includes('0'),
    'the PDF row says it, no 0'
  );
  t.end();
});

test('F01-DNN: 131 and 331 on both sides by party; the columns still balance', async (t) => {
  const f = await form('VN-F01-DNN', Y26);
  const close = (code: string) => [
    line(f, code).amounts.closingDebit,
    line(f, code).amounts.closingCredit,
  ];
  t.deepEqual(
    close('131'),
    [M(30), M(7)],
    '131: A owes 30 (Nợ), B paid 7 ahead (Có)'
  );
  t.deepEqual(
    close('331'),
    [M(9), M(15)],
    '331: paid 9 ahead to 2 (Nợ), owe 15 to 1 (Có)'
  );
  t.deepEqual(close('333'), [M(0), M(5)], '333: 5 owed');
  t.deepEqual(
    f.checks.map((c: Any) => c.ties),
    [true, true, true],
    'each column balances'
  );
  t.deepEqual(
    [line(f, 'TC').amounts.closingDebit, line(f, 'TC').amounts.closingCredit],
    [M(1168), M(1168)],
    'Tổng cộng closing: 1,168 each side (131 and 331 both sides; the year not closed)'
  );
  t.end();
});

test('B03-DNN 2027: a loan repaid, none drawn: 33 is 0, 34 the repayment', async (t) => {
  const f = await form('VN-B03-DNN', {
    fromDate: '2027-01-01',
    toDate: '2027-12-31',
  });
  t.deepEqual(
    [line(f, '33').amounts.current, line(f, '34').amounts.current],
    [M(0), M(-100)],
    '33: 0 (no receipts); 34: (100)'
  );
  t.end();
});

test('CSV and PDF: blank where a line is not filled', async (t) => {
  const csv: string = (
    await read('get_statutory_form', {
      form: 'VN-B09-DNN-V05',
      ...Y26,
      format: 'csv',
    })
  ).csv;
  const a3 = csv.split('\n').find((r) => r.includes(',A3,'));
  t.equal(
    a3,
    `- Giá trị còn lại,A3,,${M(40)},,,${M(124)}`,
    'A3: opening and closing only'
  );
  t.equal(
    csv.split('\n')[1],
    `2026-01-01..2026-12-31; VND`,
    'one period, said once'
  );
  const pdf = await read('print_statutory_form', {
    form: 'VN-B09-DNN-V13',
    ...Y26,
  });
  const drawn = await renderForm(pdf.model);
  const at = drawn.texts.indexOf('Tăng vốn trong năm');
  t.deepEqual(
    [drawn.texts.includes('Cộng (7)'), drawn.texts.slice(at, at + 8)],
    [
      true,
      [
        'Tăng vốn trong năm',
        '0',
        '0',
        '0',
        '0',
        '0',
        '59.000.000',
        '59.000.000',
      ],
    ],
    'V.13 PDF: the components across (to Cộng), a row per movement'
  );
  t.end();
});

/*
 * verifier-2's core2-verify r121 S4 (lead core2-task r122): three cases the
 * company above lacked. They post last, so the tests above read the books
 * as they were. 2026 closed: 5111 130, 5113-05 20 and 711 15 into 911;
 * 911 into 632 30, 6421 6, 64224 34, 811 12 and 821 4; 911's 79 (2025's
 * 20 and 2026's 59) into 4212. 2027: 2147's depreciation 1 (to 632) and
 * an expense of 4 accrued to 3388-05: a loss of 5, and nothing on 211/2141.
 */
const je = (date: string, ref: string, lines: [string, number][]) =>
  post(
    date,
    ref,
    lines.map(([account, v]) =>
      v > 0 ? { account, debit: m(v) } : { account, credit: m(-v) }
    )
  );

test('S4 3: 2026 closed through 911 into 4212; V.13 reads as before', async (t) => {
  const before = await form('VN-B09-DNN-V13', Y26);
  await je('2026-12-31', 'KC-DT', [
    ['5111', 130],
    ['5113-05', 20],
    ['711', 15],
    ['911', -165],
  ]);
  await je('2026-12-31', 'KC-CP', [
    ['911', 86],
    ['632', -30],
    ['6421', -6],
    ['64224', -34],
    ['811', -12],
    ['821', -4],
  ]);
  await je('2026-12-31', 'KC-LN', [
    ['911', 79],
    ['4212', -79],
  ]);
  const f = await form('VN-B09-DNN-V13', Y26);
  t.deepEqual(
    moves(f, '6'),
    [20, 59, 5, 74].map(M),
    "row 6 still 20 | +59 −5 | 74: the close's entries are not movements"
  );
  t.deepEqual(
    f.lines.map((l: Any) => [l.code, l.amounts]),
    before.lines.map((l: Any) => [l.code, l.amounts]),
    'every line as before the close'
  );
  const a26 = await form('VN-B01a-DNN', END26);
  t.equal(
    line(f, '7').amounts.periodClosing,
    line(a26, '400').amounts.current,
    "closing still B01a-DNN's 400"
  );
  t.end();
});

test('S4 1 and 2: 2027 makes a loss, and 2147 moves; V.13 and V.5', async (t) => {
  await je('2027-06-30', 'KH-BDS', [
    ['632', 1],
    ['2147', -1],
  ]);
  await je('2027-06-30', 'CP-TRICH', [
    ['64224', 4],
    ['3388-05', -4],
  ]);
  const Y27 = { fromDate: '2027-01-01', toDate: '2027-12-31' };
  const v13 = await form('VN-B09-DNN-V13', Y27);
  t.deepEqual(
    moves(v13, '6'),
    [74, 0, 5, 69].map(M),
    'row 6: the loss of 5 is a decrease, the increase 0'
  );
  t.deepEqual(moves(v13, '7'), [874, 0, 5, 869].map(M), 'total 874 → 869');
  const v05 = await form('VN-B09-DNN-V05', Y27);
  t.deepEqual(
    moves(v05, 'A2'),
    [26, 0, 0, 26].map(M),
    "depreciation: 2147's 1 is not 214's here"
  );
  t.deepEqual(
    v05.checks.map((c: Any) => [c.id, c.ties]),
    [
      ['cost-equals-211', true],
      ['depreciation-equals-214', true],
    ],
    'its checks still tie'
  );
  t.end();
});

closeTestFyo(fyo, __filename);
