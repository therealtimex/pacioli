/**
 * #108 part 1 (lead core2-task r120): TT133's F01-DNN (Bảng cân đối tài
 * khoản) and B03-DNN (Báo cáo lưu chuyển tiền tệ, indirect method), as
 * forms (get_statutory_form, the view), with their CSV and PDF.
 *
 * A synthetic TT133 company: capital, a sale and an expense in 2025 (left
 * open, so 2026 starts from them); in 2026 cash moved to the bank, a loan
 * taken and part repaid, a fixed asset bought and depreciated, a sale on
 * credit part collected, goods bought on credit and part paid and sold,
 * administration paid, income tax charged and part paid, a dividend paid.
 * And a TT133 company with no movements at all.
 *
 * - F01-DNN: every column's debits equal its credits (its checks), each row
 *   is get_trial_balance_tt133's (levels 1 and 2, code order), and 2026's
 *   opening columns are 2025's closing ones;
 * - B03-DNN: each line as worked out by hand below; 70 equals B01a-DNN's
 *   110 at the year end and 60 its Số đầu năm; 01 equals B02-DNN's 50; 50
 *   equals the cash flow statement's net cash from activities (its checks);
 *   the comparative column is 2025's;
 * - both say "preview"; CSV and PDF in the form's own columns.
 *
 * All names and figures are made up (shared rule 9).
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { renderForm } from '../print/formPdf';
import { handleStatutoryFormPdfRequest } from '../viewHttp';
import { setupVnTestFyo } from './vnFixture';

const APPROVER_TOKEN = 'test-approver-token-vn-yearend-0123456';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });
let seq = 0;
const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `vnye-${tool}-${++seq}`,
    agentId: 'year-end-agent',
    reason: 'year-end forms test',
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
const cur = (out: Any, code: string) => line(out, code)?.amounts.current;
const Y26 = { fromDate: '2026-01-01', toDate: '2026-12-31' };
const Y25 = { fromDate: '2025-01-01', toDate: '2025-12-31' };
const M = (millions: number) => `${millions * 1000000}.00`;

test('setup: 2025 and 2026 on a TT133 company', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await write('create_party', { name: 'KH Năm Mẫu', role: 'Customer' });
  await write('create_party', { name: 'NCC Năm Mẫu', role: 'Supplier' });
  const KH = 'KH Năm Mẫu';
  const NCC = 'NCC Năm Mẫu';
  await post('2025-06-01', 'VON', [
    { account: '1111', debit: '800000000' },
    { account: '4111', credit: '800000000' },
  ]);
  await post('2025-07-01', 'BH-25', [
    { account: '1111', debit: '30000000' },
    { account: '5111', credit: '30000000' },
  ]);
  await post('2025-08-01', 'CP-25', [
    { account: '642290', debit: '5000000' },
    { account: '1111', credit: '5000000' },
  ]);
  await post('2026-01-05', 'NOP-NH', [
    { account: '1121-02', debit: '300000000' },
    { account: '1111', credit: '300000000' },
  ]);
  await post('2026-01-10', 'TSCD', [
    { account: '2111', debit: '120000000' },
    { account: '1121-02', credit: '120000000' },
  ]);
  await post('2026-02-01', 'VAY', [
    { account: '1121-02', debit: '200000000' },
    { account: '3411', credit: '200000000' },
  ]);
  await post('2026-03-01', 'BH-A', [
    { account: '131', debit: '110000000', party: KH },
    { account: '5111', credit: '100000000' },
    { account: '33311', credit: '10000000' },
  ]);
  await post('2026-04-01', 'THU-A', [
    { account: '1121-02', debit: '80000000' },
    { account: '131', credit: '80000000', party: KH },
  ]);
  await post('2026-05-01', 'MUA', [
    { account: '1561', debit: '40000000' },
    { account: '331', credit: '40000000', party: NCC },
  ]);
  await post('2026-06-01', 'TRA-NCC', [
    { account: '331', debit: '25000000', party: NCC },
    { account: '1121-02', credit: '25000000' },
  ]);
  await post('2026-07-01', 'TRA-VAY', [
    { account: '3411', debit: '50000000' },
    { account: '1121-02', credit: '50000000' },
  ]);
  await post('2026-09-01', 'CPQL', [
    { account: '642290', debit: '6000000' },
    { account: '1111', credit: '6000000' },
  ]);
  await post('2026-10-01', 'CO-TUC', [
    { account: '4211', debit: '5000000' },
    { account: '1111', credit: '5000000' },
  ]);
  await post('2026-12-31', 'KHAU-HAO', [
    { account: '64224', debit: '24000000' },
    { account: '2141', credit: '24000000' },
  ]);
  await post('2026-12-31', 'GIA-VON', [
    { account: '632', debit: '30000000' },
    { account: '1561', credit: '30000000' },
  ]);
  await post('2026-12-31', 'THUE-TNDN', [
    { account: '821', debit: '4000000' },
    { account: '3334', credit: '4000000' },
  ]);
  await post('2026-12-31', 'NOP-TNDN', [
    { account: '3334', debit: '3000000' },
    { account: '1121-02', credit: '3000000' },
  ]);
  t.end();
});

test('listed for a TT133 company, as previews', async (t) => {
  const list = await read('list_statutory_forms', {});
  const of = (id: string) => list.forms.find((f: Any) => f.id === id);
  t.deepEqual(
    ['VN-F01-DNN', 'VN-B03-DNN'].map((id) => [
      of(id)?.kind,
      of(id)?.status,
      of(id)?.applies,
    ]),
    [
      ['period', 'preview', true],
      ['period', 'preview', true],
    ],
    'F01-DNN and B03-DNN: period forms, previews, applying here'
  );
  t.deepEqual(
    of('VN-F01-DNN')?.columns.map((c: Any) => c.key),
    [
      'openingDebit',
      'openingCredit',
      'periodDebit',
      'periodCredit',
      'closingDebit',
      'closingCredit',
    ],
    "F01-DNN's six columns"
  );
  t.end();
});

test('F01-DNN: each column balances; the rows are the TT133 trial balance; 2026 opens at 2025 closing', async (t) => {
  const f = await form('VN-F01-DNN', Y26);
  t.equal(f.form.status, 'preview', 'a preview');
  t.deepEqual(
    f.checks.map((c: Any) => [c.id, c.ties]),
    [
      ['opening-debit-equals-credit', true],
      ['period-debit-equals-credit', true],
      ['closing-debit-equals-credit', true],
    ],
    'its three checks tie'
  );
  const total = line(f, 'TC').amounts;
  t.deepEqual(
    [
      total.openingDebit,
      total.openingCredit,
      total.periodDebit,
      total.periodCredit,
      total.closingDebit,
      total.closingCredit,
    ],
    [M(830), M(830), M(997), M(997), M(1130), M(1130)],
    'Tổng cộng: 830 | 830; 997 | 997; 1,130 | 1,130 (millions)'
  );
  t.deepEqual(
    line(f, '111').amounts,
    {
      openingDebit: M(825),
      openingCredit: M(0),
      periodDebit: M(0),
      periodCredit: M(311),
      closingDebit: M(514),
      closingCredit: M(0),
    },
    '111: 825 opening, 311 out, 514 closing'
  );
  const tb = await read('get_trial_balance_tt133', Y26);
  const rows = (tb.rows as Any[]).filter((r) => r.level <= 2);
  t.deepEqual(
    f.lines
      .filter((l: Any) => l.code !== 'TC')
      .map((l: Any) => [
        l.code,
        l.level,
        l.amounts.openingDebit,
        l.amounts.periodCredit,
        l.amounts.closingCredit,
      ]),
    rows.map((r) => [
      r.accountNumber,
      r.level,
      `${r.openingDebit}.00`,
      `${r.periodCredit}.00`,
      `${r.closingCredit}.00`,
    ]),
    "every row is get_trial_balance_tt133's, levels 1 and 2, in its order"
  );
  const f25 = await form('VN-F01-DNN', Y25);
  const closing25 = new Map(
    f25.lines.map((l: Any) => [
      l.code,
      [l.amounts.closingDebit, l.amounts.closingCredit],
    ])
  );
  t.deepEqual(
    f.lines
      .filter(
        (l: Any) =>
          l.amounts.openingDebit !== '0.00' ||
          l.amounts.openingCredit !== '0.00'
      )
      .map((l: Any) => [
        l.code,
        [l.amounts.openingDebit, l.amounts.openingCredit],
      ]),
    f.lines
      .filter(
        (l: Any) =>
          l.amounts.openingDebit !== '0.00' ||
          l.amounts.openingCredit !== '0.00'
      )
      .map((l: Any) => [l.code, closing25.get(l.code)]),
    "2026's opening columns are 2025's closing columns"
  );
  t.end();
});

test('B03-DNN 2026: each line as worked out; its checks tie', async (t) => {
  const f = await form('VN-B03-DNN', Y26);
  t.equal(f.form.status, 'preview', 'a preview');
  const want: Record<string, string> = {
    '01': M(40),
    '02': M(24),
    '03': M(24),
    '04': M(0),
    '05': M(0),
    '06': M(0),
    '08': M(0),
    '09': M(-18),
    '10': M(-30),
    '11': M(-10),
    '12': M(25),
    '13': M(0),
    '14': M(0),
    '16': M(-3),
    '17': M(0),
    '18': M(0),
    '20': M(46),
    '21': M(-120),
    '22': M(0),
    '23': M(0),
    '24': M(0),
    '30': M(-120),
    '31': M(0),
    '32': M(0),
    '33': M(200),
    '34': M(-50),
    '35': M(-5),
    '40': M(145),
    '50': M(71),
    '60': M(825),
    '61': M(0),
    '70': M(896),
  };
  t.deepEqual(
    Object.fromEntries(Object.keys(want).map((c) => [c, cur(f, c)])),
    want,
    '01 profit before tax 40; 03 depreciation 24; 10 −30, 11 −10, 12 +25, 16 tax paid −3; 20 = 46; 21 −120; 33 +200 and 34 −50 (the loan taken and repaid, each gross: task vn10), 35 −5; 50 = 71; 60 825; 70 896 (millions)'
  );
  t.deepEqual(
    ['07', '15', '25'].map((c) => line(f, c)?.source.kind),
    ['none', 'none', 'none'],
    '07 and 15 (interest), 25 (interest and dividends received): not filled, with the reason'
  );
  t.deepEqual(
    f.checks.map((c: Any) => [c.id, c.ties]),
    [
      ['net-cash-equals-cash-flow', true],
      ['closing-cash-equals-b01a', true],
      // core2 r124: 60 = B01a-DNN's opening 110.
      ['opening-cash-equals-b01a', true],
    ],
    'its checks: 50 = the cash flow statement, 70 = B01a-DNN 110, 60 = its opening 110'
  );
  const b01 = await form('VN-B01a-DNN', { asOf: '2026-12-31' });
  t.deepEqual(
    [cur(f, '70'), cur(f, '60')],
    [line(b01, '110').amounts.current, line(b01, '110').amounts.opening],
    "70 = B01a-DNN's 110 at the year end, 60 = its Số đầu năm"
  );
  const b02 = await form('VN-B02-DNN', Y26);
  t.equal(cur(f, '01'), cur(b02, '50'), "01 = B02-DNN's 50");
  t.deepEqual(
    [
      line(f, '01').amounts.comparative,
      line(f, '31').amounts.comparative,
      line(f, '70').amounts.comparative,
    ],
    [M(25), M(800), M(825)],
    'the comparative column is 2025: profit 25, capital 800, cash 825'
  );
  // core2 r127 item 3 (bookkeeper, v0.4.8): 09 is what the circular adds
  // under its heading 3, the changes 10 to 18; its English label says so.
  // The Vietnamese label stays the circular's own words.
  t.deepEqual(
    [
      line(f, '09').label.local,
      line(f, '09').label.en,
      cur(f, '09'),
      cur(f, '20'),
    ],
    [
      '3. Lợi nhuận từ hoạt động kinh doanh trước thay đổi vốn lưu động',
      '3. Changes in working capital and other operating cash flows (09 = 10 + … + 18)',
      M(-18),
      M(46),
    ],
    "09: the circular's heading in Vietnamese; in English what it adds (10 to 18), so 20 = 01 + 02 + 09"
  );
  t.end();
});

test('CSV and PDF in the form’s own columns', async (t) => {
  const f01 = await form('VN-F01-DNN', { ...Y26, format: 'csv' });
  const rows01 = (f01.csv as string).trimEnd().split('\n');
  t.ok(
    rows01[0].includes('Bảng cân đối tài khoản') &&
      rows01[0].includes('PREVIEW'),
    'F01 title, a preview'
  );
  t.equal(
    rows01[2],
    'Số hiệu tài khoản,Tên tài khoản,Số dư đầu năm - Nợ,Số dư đầu năm - Có,Số phát sinh trong năm - Nợ,Số phát sinh trong năm - Có,Số dư cuối năm - Nợ,Số dư cuối năm - Có',
    "F01's header: the form's columns"
  );
  t.ok(
    rows01.some((r) => r.startsWith('111,')),
    'a row per account, by its code'
  );
  t.ok(rows01[rows01.length - 1].startsWith('Tổng cộng,'), 'the total last');
  const b03 = await form('VN-B03-DNN', { ...Y26, format: 'csv' });
  const rows03 = (b03.csv as string).trimEnd().split('\n');
  t.equal(
    rows03[2],
    'Chỉ tiêu,Mã số,Thuyết minh,Năm nay,Năm trước',
    "B03's header"
  );
  t.ok(
    rows03.some((r) => r.includes(',70,')),
    'its line 70'
  );
  t.notOk(
    rows03.some(
      (r) => r.includes(',K50,') || r.includes(',K110,') || r.includes(',K60,')
    ),
    'the check-only lines are not printed'
  );

  for (const id of ['VN-F01-DNN', 'VN-B03-DNN']) {
    const pdf = await read('print_statutory_form', { form: id, ...Y26 });
    const bytes = Buffer.from(pdf.pdfBase64, 'base64');
    t.ok(
      bytes.subarray(0, 5).toString() === '%PDF-' && pdf.pages >= 1,
      `${id}: a PDF (${pdf.pages} page(s))`
    );
    const drawn = await renderForm(pdf.model);
    t.ok(
      drawn.texts.some((x) => x.includes('BẢN XEM TRƯỚC')) &&
        drawn.texts.includes(id === 'VN-F01-DNN' ? 'Tổng cộng' : '70') &&
        !drawn.texts.includes('K110') &&
        !drawn.texts.includes('K60'),
      `${id}: it says it is a preview, with its total; no check-only line`
    );
  }
  const viaView = await handleStatutoryFormPdfRequest(
    {
      method: 'GET',
      query: { form: 'VN-B03-DNN', from: '2026-01-01', to: '2026-12-31' },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  );
  t.deepEqual(
    [
      viaView.status,
      viaView.headers['content-type'],
      viaView.body.subarray(0, 5).toString(),
    ],
    [200, 'application/pdf', '%PDF-'],
    'GET /api/view/statutory-form.pdf: the PDF, with the approver token'
  );
  const refused = await handleStatutoryFormPdfRequest(
    {
      method: 'GET',
      query: { form: 'VN-B03-DNN', from: '2026-01-01', to: '2026-12-31' },
      headers: {},
    },
    { getFyo: () => fyo }
  );
  t.equal(refused.status, 401, 'without a token: 401');
  t.end();
});

closeTestFyo(fyo, __filename);

/* ------------------------------------------------------------------ */
/* A TT133 company with no movements                                   */
/* ------------------------------------------------------------------ */

{
  const empty = getTestFyo({ postingGate: approvalsPostingGate });
  const readE = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(empty, tool, input)).result as Any;

  test('a TT133 company with no movements: both forms empty, their checks tie', async (t) => {
    try {
      await noMovements(t);
    } finally {
      delete process.env.PACIOLI_APPROVER_TOKEN;
      await empty.close();
    }
  });

  async function noMovements(t: Any) {
    await setupInstance(
      ':memory:',
      await resolveSetupWizardOptions(empty, {
        country: 'Vietnam',
        companyName: 'Công ty TNHH Chưa Phát Sinh (mẫu)',
        currency: 'VND',
        chartOfAccounts: VN_CHART,
        fiscalYearStart: '2026-01-01',
      } as Any),
      empty
    );
    const f01 = await readE('get_statutory_form', {
      form: 'VN-F01-DNN',
      ...Y26,
    });
    t.deepEqual(
      [
        f01.lines.map((l: Any) => l.code),
        Object.values(line(f01, 'TC').amounts),
        f01.checks.every((c: Any) => c.ties),
      ],
      [['TC'], [M(0), M(0), M(0), M(0), M(0), M(0)], true],
      'F01-DNN: only the total, all zero, balanced'
    );
    const b03 = await readE('get_statutory_form', {
      form: 'VN-B03-DNN',
      ...Y26,
    });
    t.deepEqual(
      [
        b03.lines.every((l: Any) =>
          Object.values(l.amounts).every((v) => v === M(0))
        ),
        b03.checks.every((c: Any) => c.ties),
      ],
      [true, true],
      'B03-DNN: every line 0, its checks tie'
    );
  }
}
