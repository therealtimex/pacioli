/**
 * #108 part 3 (lead core2-task r122): TT133's accounting books (Phụ lục 4)
 * as views over the ledger and the fixed asset register: S03a-DNN (the
 * general journal), S03b-DNN (the general ledger), S04a-DNN and S04b-DNN
 * (cash), S05-DNN (bank), S09-DNN (fixed assets) and S12-DNN (receivables
 * and payables by party); CSV and PDF; refusals.
 *
 * A synthetic TT133 company (millions):
 * - 2025: capital 800 in cash; asset TS-02 bought for 50 in cash (in use
 *   from 1 July, 50 months); customer A billed 30 + VAT 3, left open.
 * - 2026 Q1: 300 cash to the bank (1121-02); asset TS-01 bought for 120 from
 *   the bank (in use 1 January, 60 months); A billed 100 + VAT 10;
 *   A pays 50 in cash and 6 of selling costs are paid in cash the same day;
 *   customer B pays 7 ahead into the bank; supplier 1 bills 40 of goods and
 *   is paid 25 from the bank.
 * - 30 April: an entry of two debits and two credits (6421 2, 64224 3 |
 *   1111 4, 1121-02 1). 30 June: depreciation drafted and posted (TS-01
 *   Jan–Jun 12, TS-02 Jul 2025–Jun 2026 12). 31 August: TS-02 disposed of
 *   for 20 into the bank (its July–August depreciation 2 with it; 14
 *   written off; a loss of 16).
 *
 * Worked by hand:
 * - Q1 journal: 17 rows, debits = credits = 658;
 * - 131 in Q1: 33 | Feb +100 (5111) +10 (33311) −50 (1111) | Mar −7
 *   (1121-02) | 86; by party A 33 → 93 Dr, B 0 → 7 Cr; 331 supplier 1
 *   0 → 15 Cr;
 * - cash 1111 in Q1: 750, −300 (1 Jan: 450), +50 −6 (15 Feb: 494);
 * - bank 1121-02 in Q1: 0, +300 −120 +7 −25 = 162;
 * - fixed assets 2026: TS-02 (MUA-TS2, 24%, 12 a year, 14 at disposal),
 *   TS-01 (MUA-TS1, 20%, 24 a year): cost 170.
 *
 * All names and figures are made up (shared rule 9).
 */
import test from 'tape';
import { ACCOUNTING_BOOKS } from 'regional/books';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { bookIssues } from '../books/engine';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { renderForm } from '../print/formPdf';
import { accountName, setupVnTestFyo } from './vnFixture';

const APPROVER_TOKEN = 'test-approver-token-vn-books-0123456789';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });
let seq = 0;
const call = async (tool: string, input: Record<string, unknown>) =>
  invokeAgentTool(fyo, tool, input);
const read = async (tool: string, input: Record<string, unknown>) =>
  (await call(tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `vnbooks-${tool}-${++seq}`,
    agentId: 'books-agent',
    reason: 'accounting books test',
    ...input,
  });
async function postDraft(name: string) {
  const req = await write('request_batch_approval', {
    documents: [{ schemaName: 'JournalEntry', name }],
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
const m = (n: number) => String(n * 1000000);
const M = (n: number) => `${n * 1000000}.00`;
async function je(
  date: string,
  ref: string,
  lines: [string, number, string?][]
) {
  const draft = await write('create_draft_journal_entry', {
    date,
    referenceNumber: ref,
    userRemark: `synthetic ${ref}`,
    lines: lines.map(([account, v, party]) => ({
      account,
      ...(v > 0 ? { debit: m(v) } : { credit: m(-v) }),
      ...(party ? { party } : {}),
    })),
  });
  await postDraft(draft.name);
  return draft.name as string;
}
const draftName = (x: Any): string =>
  typeof x.journalEntry === 'string' ? x.journalEntry : x.journalEntry.name;

const book = (id: string, args: Record<string, unknown>) =>
  read('get_accounting_book', { book: id, ...args });
const Q1 = { fromDate: '2026-01-01', toDate: '2026-03-31' };
const Y26 = { fromDate: '2026-01-01', toDate: '2026-12-31' };
const A = 'KH Sổ A';
const B = 'KH Sổ B';
const S1 = 'NCC Sổ 1';
const names: Record<string, string> = {};
/** A section's rows as [kind, description, …cells] for the columns named. */
const rowsOf = (section: Any, cols: string[]) =>
  section.rows.map((r: Any) => [r.kind, ...cols.map((c) => r.cells[c])]);

test('setup: 2025 and 2026 on a TT133 company', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  for (const [name, role] of [
    [A, 'Customer'],
    [B, 'Customer'],
    [S1, 'Supplier'],
  ])
    await write('create_party', { name, role });

  await je('2025-06-01', 'VON', [
    ['1111', 800],
    ['4111', -800],
  ]);
  names.MUA_TS2 = await je('2025-07-01', 'MUA-TS2', [
    ['2111', 50],
    ['1111', -50],
  ]);
  await je('2025-12-01', 'BH-25', [
    ['131', 33, A],
    ['5111', -30],
    ['33311', -3],
  ]);

  names.NOP_NH = await je('2026-01-01', 'NOP-NH', [
    ['1121-02', 300],
    ['1111', -300],
  ]);
  names.MUA_TS1 = await je('2026-01-01', 'MUA-TS1', [
    ['2111', 120],
    ['1121-02', -120],
  ]);
  names.BH_A = await je('2026-02-01', 'BH-A', [
    ['131', 110, A],
    ['5111', -100],
    ['33311', -10],
  ]);
  names.THU_A = await je('2026-02-15', 'THU-A', [
    ['1111', 50],
    ['131', -50, A],
  ]);
  names.CHI_BH = await je('2026-02-15', 'CHI-BH', [
    ['6421', 6],
    ['1111', -6],
  ]);
  names.UNG_B = await je('2026-03-01', 'UNG-B', [
    ['1121-02', 7],
    ['131', -7, B],
  ]);
  names.MUA_H = await je('2026-03-10', 'MUA-H', [
    ['1561', 40],
    ['331', -40, S1],
  ]);
  names.TRA_1 = await je('2026-03-20', 'TRA-1', [
    ['331', 25, S1],
    ['1121-02', -25],
  ]);
  names.CP_HH = await je('2026-04-30', 'CP-HH', [
    ['6421', 2],
    ['64224', 3],
    ['1111', -4],
    ['1121-02', -1],
  ]);

  const asset = (
    code: string,
    name: string,
    date: string,
    cost: number,
    months: number
  ) =>
    write('create_fixed_asset', {
      code,
      name,
      inServiceDate: date,
      cost: m(cost),
      usefulLifeMonths: months,
      assetAccount: '2111',
      accumulatedDepreciationAccount: '2141',
      depreciationExpenseAccount: '64224',
    });
  await asset('TS-02', 'Máy in mẫu', '2025-07-01', 50, 50);
  await asset('TS-01', 'Xe tải mẫu', '2026-01-01', 120, 60);
  const dep = await write('create_draft_depreciation', { month: '2026-06' });
  await postDraft(draftName(dep));
  const disposal = await write('create_draft_asset_disposal', {
    asset: 'TS-02',
    date: '2026-08-31',
    proceeds: m(20),
    proceedsAccount: '1121-02',
    gainAccount: '711',
    lossAccount: '811',
  });
  names.TL = draftName(disposal);
  await postDraft(names.TL);
  t.pass('posted');
  t.end();
});

test('listed: seven TT133 books, previews, secondary, applying here', async (t) => {
  const all = await read('list_accounting_books', {});
  // #112: Circular 152's household books are listed too, not applying here.
  t.deepEqual(
    all.books
      .filter((b: Any) => /-HKD$/.test(b.id))
      .map((b: Any) => [b.id, b.applies]),
    [
      ['VN-S1a-HKD', false],
      ['VN-S2a-HKD', false],
      // core2 r131: Art. 6's and Art. 7's.
      ['VN-S2b-HKD', false],
      ['VN-S2c-HKD', false],
      ['VN-S2d-HKD', false],
      ['VN-S2e-HKD', false],
      ['VN-S3a-HKD', false],
    ],
    "the household books are listed, and don't apply to a TT133 company"
  );
  // core2 r131 (#110): Circular 99's, for a tt99 company only.
  t.deepEqual(
    all.books
      .filter((b: Any) => /-DN$/.test(b.id))
      .map((b: Any) => [b.id, b.applies]),
    [
      ['VN-S03a-DN', false],
      ['VN-S03b-DN', false],
      ['VN-S07-DN', false],
      ['VN-S07a-DN', false],
      ['VN-S08-DN', false],
      ['VN-S21-DN', false],
      ['VN-S31-DN', false],
      // Issue 204 (task vn10).
      ['VN-S32-DN', false],
      ['VN-S33-DN', false],
    ],
    "Circular 99's books are listed, and don't apply to a TT133 company"
  );
  // #116 (116-2): so are a micro-enterprise's (TT58).
  t.deepEqual(
    all.books
      .filter((b: Any) => /-DNSN$/.test(b.id))
      .map((b: Any) => [b.id, b.applies]),
    [
      ['VN-S1-DNSN', false],
      ['VN-S2a-DNSN', false],
      ['VN-S2b-DNSN', false],
      ['VN-S2c-DNSN', false],
      ['VN-S2d-DNSN', false],
      ['VN-S3a-DNSN', false],
      ['VN-S3b-DNSN', false],
      // core2 116-4: the optional books.
      ['VN-S4a-DNSN', false],
      ['VN-S4b-DNSN', false],
      ['VN-S4c-DNSN', false],
      ['VN-S4d-DNSN', false],
    ],
    "the micro books are listed, and don't apply to a TT133 company"
  );
  const list = {
    books: all.books.filter((b: Any) => !/-(HKD|DNSN|DN)$/.test(b.id)),
  };
  t.deepEqual(
    list.books.map((b: Any) => b.id),
    [
      'VN-S03a-DNN',
      'VN-S03b-DNN',
      'VN-S04a-DNN',
      'VN-S04b-DNN',
      'VN-S05-DNN',
      'VN-S09-DNN',
      'VN-S12-DNN',
      // Issue 204 (task vn10).
      'VN-S13-DNN',
      'VN-S14-DNN',
    ],
    'in the order of Phụ lục 4'
  );
  t.ok(
    list.books.every(
      (b: Any) =>
        b.status === 'preview' &&
        b.applies &&
        b.source.kind === 'secondary' &&
        /secondary/.test(b.statusNote)
    ),
    'every one a preview, its source secondary (said in the note), applying here'
  );
  t.ok(
    /never closed/.test(
      list.books.find((b: Any) => b.id === 'VN-S03b-DNN').statusNote
    ),
    "S03b's note: a year never closed carries its income and expenses into the next year's opening (verifier-2 r122 S4 4)"
  );
  t.deepEqual(
    ACCOUNTING_BOOKS.map((b) => [b.id, bookIssues(b)]),
    ACCOUNTING_BOOKS.map((b) => [b.id, []]),
    'every definition is sound'
  );
  t.deepEqual(
    list.books
      .find((b: Any) => b.id === 'VN-S12-DNN')
      .columns.map((c: Any) => c.code),
    ['A', 'B', 'C', 'D', 'E', '1', '2', '3', '4', '5'],
    "S12-DNN's columns, lettered as the form"
  );
  t.end();
});

test('S03a-DNN: every row, entry by entry, debits first; ties', async (t) => {
  const j = await book('VN-S03a-DNN', Q1);
  const rows = j.sections[0].rows;
  const entries = rows.filter((r: Any) => r.kind === 'entry');
  t.equal(entries.length, 17, "17 rows in the quarter's 8 entries");
  t.deepEqual(
    entries
      .slice(0, 2)
      .map((r: Any) => [
        r.cells.postingDate,
        r.cells.voucherNo,
        r.cells.description,
        r.cells.postedToLedger,
        r.cells.journalLine,
        r.cells.account,
        r.cells.debit,
        r.cells.credit,
      ]),
    [
      [
        '2026-01-01',
        names.NOP_NH,
        'synthetic NOP-NH',
        'x',
        '1',
        '1121-02',
        M(300),
        '',
      ],
      [
        '2026-01-01',
        names.NOP_NH,
        'synthetic NOP-NH',
        'x',
        '2',
        '1111',
        '',
        M(300),
      ],
    ],
    'the first entry: Nợ 1121-02, then Có 1111, a line each'
  );
  const bh = entries.filter((r: Any) => r.cells.voucherNo === names.BH_A);
  t.deepEqual(
    bh.map((r: Any) => [r.cells.account, r.cells.debit, r.cells.credit]),
    [
      ['131', M(110), ''],
      ['5111', '', M(100)],
      ['33311', '', M(10)],
    ],
    'a sale: the debit first'
  );
  const total = rows[rows.length - 1];
  t.deepEqual(
    [
      total.kind,
      total.cells.description,
      total.cells.debit,
      total.cells.credit,
    ],
    ['total', 'Cộng', M(658), M(658)],
    'Cộng: 658 | 658'
  );
  t.deepEqual(
    j.checks.map((c: Any) => [c.id, c.ties]),
    [['journal-balances-and-equals-trial-balance', true]],
    "debits = credits = the trial balance's movements"
  );
  t.end();
});

test('S03b-DNN: 131 by month, split by contra account; ties', async (t) => {
  const g = await book('VN-S03b-DNN', { ...Q1, account: '131' });
  t.equal(g.sections.length, 1, 'one section: 131');
  const s = g.sections[0];
  // r123 (verifier-2 r122 S4 3): the chart's name carries its code
  // ("131 - …"); the heading says the code once.
  t.equal(
    s.heading,
    `Tài khoản: 131 – ${s.account.name.replace(/^131 - /, '')}`,
    'its heading, the code once'
  );
  t.deepEqual(
    rowsOf(s, [
      'description',
      'journalLine',
      'contraAccount',
      'debit',
      'credit',
    ]),
    [
      ['opening', '- Số dư đầu năm', '', '', M(33), ''],
      ['movements', '- Số phát sinh trong tháng 02/2026', '', '', '', ''],
      ['entry', 'synthetic BH-A', '5', '5111', M(100), ''],
      ['entry', 'synthetic BH-A', '5', '33311', M(10), ''],
      ['entry', 'synthetic THU-A', '9', '1111', '', M(50)],
      ['monthTotal', '- Cộng số phát sinh tháng', '', '', M(110), M(50)],
      ['monthClosing', '- Số dư cuối tháng', '', '', M(93), ''],
      ['quarterToDate', '- Cộng lũy kế từ đầu quý', '', '', M(110), M(50)],
      ['movements', '- Số phát sinh trong tháng 03/2026', '', '', '', ''],
      ['entry', 'synthetic UNG-B', '13', '1121-02', '', M(7)],
      ['monthTotal', '- Cộng số phát sinh tháng', '', '', M(0), M(7)],
      ['monthClosing', '- Số dư cuối tháng', '', '', M(86), ''],
      ['quarterToDate', '- Cộng lũy kế từ đầu quý', '', '', M(110), M(57)],
      ['total', '- Cộng số phát sinh trong kỳ', '', '', M(110), M(57)],
      ['closing', '- Số dư cuối kỳ', '', '', M(86), ''],
    ],
    "the year's opening; each month's rows, total, closing and the quarter's total; G is S03a-DNN's line"
  );
  t.deepEqual(
    [s.opening, s.debit, s.credit, s.closing],
    [M(33), M(110), M(57), M(86)],
    '33 | +110 −57 | 86'
  );
  t.deepEqual(
    g.checks.map((c: Any) => [c.id, c.ties]),
    [['sections-equal-trial-balance', true]],
    "the trial balance's 131"
  );
  const feb = await book('VN-S03b-DNN', {
    fromDate: '2026-02-01',
    toDate: '2026-02-28',
    account: '131',
  });
  t.deepEqual(
    feb.sections[0].rows
      .filter((r: Any) => ['opening', 'quarterToDate'].includes(r.kind))
      .map((r: Any) => [r.cells.description, r.cells.debit, r.cells.credit]),
    [
      ['- Số dư đầu kỳ', M(33), ''],
      ['- Cộng lũy kế từ đầu quý', M(110), M(50)],
    ],
    'a month: the opening of the period; the quarter from 1 January'
  );
  const mar = await book('VN-S03b-DNN', {
    fromDate: '2026-03-01',
    toDate: '2026-03-31',
    account: '112',
  });
  t.deepEqual(
    mar.sections[0].rows
      .filter((r: Any) => r.kind === 'quarterToDate')
      .map((r: Any) => [r.cells.debit, r.cells.credit]),
    [[M(307), M(145)]],
    "March's 112: the quarter's total counts January's rows, before the period"
  );
  t.end();
});

test('S03b-DNN: an entry of two debits and two credits lists its contras', async (t) => {
  const apr = { fromDate: '2026-04-01', toDate: '2026-04-30' };
  const g = await book('VN-S03b-DNN', { ...apr, account: '642' });
  t.deepEqual(
    g.sections[0].rows
      .filter((r: Any) => r.kind === 'entry')
      .map((r: Any) => [r.cells.contraAccount, r.cells.debit]),
    [
      ['1111, 1121-02', M(2)],
      ['1111, 1121-02', M(3)],
    ],
    'not split: each row lists the other side'
  );
  const all = await book('VN-S03b-DNN', apr);
  const codes = all.sections.map((s: Any) => s.account.code);
  t.deepEqual(
    codes,
    ['111', '112', '131', '156', '211', '331', '333', '411', '511', '642'],
    'sections in code order: every level-1 account with a balance or a movement'
  );
  t.ok(
    all.sections.every((s: Any) => s.account.code.length === 3),
    'one per level-1 account'
  );
  t.equal(all.checks[0].ties, true, 'every section ties');
  t.end();
});

test('S04a-DNN and S04b-DNN: cash in and out, the day-end balance; contras', async (t) => {
  const a = await book('VN-S04a-DNN', Q1);
  t.equal(a.sections.length, 1, 'one fund: 1111');
  t.deepEqual(
    rowsOf(a.sections[0], [
      'postingDate',
      'receiptNo',
      'paymentNo',
      'inflow',
      'outflow',
      'balance',
    ]),
    [
      ['opening', '', '', '', '', '', M(750)],
      ['entry', '2026-01-01', '', names.NOP_NH, '', M(300), M(450)],
      ['entry', '2026-02-15', names.THU_A, '', M(50), '', ''],
      ['entry', '2026-02-15', '', names.CHI_BH, '', M(6), M(494)],
      ['total', '', '', '', M(50), M(306), ''],
      ['closing', '', '', '', '', '', M(494)],
    ],
    "receipts and payments by number; Tồn at each day's end"
  );
  const b = await book('VN-S04b-DNN', Q1);
  t.deepEqual(
    b.sections[0].rows
      .filter((r: Any) => r.kind === 'entry')
      .map((r: Any) => [r.cells.contraAccount, r.cells.balance]),
    [
      ['1121-02', M(450)],
      ['131', M(500)],
      ['6421', M(494)],
    ],
    'S04b-DNN: the contra account (F) and the balance after each row'
  );
  t.deepEqual(
    [a.checks[0].ties, b.checks[0].ties],
    [true, true],
    "both tie to the trial balance's 1111"
  );
  t.end();
});

test('S05-DNN: the bank account, deposits and withdrawals', async (t) => {
  const n = await book('VN-S05-DNN', Q1);
  t.equal(n.sections.length, 1, 'one bank account: 1121-02');
  const s = n.sections[0];
  t.equal(
    s.heading,
    'Nơi mở tài khoản giao dịch: 1121-02 – Ngân hàng B (VND)',
    'its heading, the code once'
  );
  t.deepEqual(
    rowsOf(s, ['contraAccount', 'inflow', 'outflow', 'balance']),
    [
      ['opening', '', '', '', M(0)],
      ['movements', '', '', '', ''],
      ['entry', '1111', M(300), '', M(300)],
      ['entry', '2111', '', M(120), M(180)],
      ['entry', '131', M(7), '', M(187)],
      ['entry', '331', '', M(25), M(162)],
      ['total', '', M(307), M(145), ''],
      ['closing', '', '', '', M(162)],
    ],
    'Còn lại after each row: 162'
  );
  t.equal(n.checks[0].ties, true, 'ties');
  t.end();
});

test('S12-DNN: 131 and 331 by party, both sides of the balance', async (t) => {
  const p = await book('VN-S12-DNN', Q1);
  t.deepEqual(
    p.sections.map((s: Any) => [s.account.code, s.party, s.opening, s.closing]),
    [
      ['131', A, M(33), M(93)],
      ['131', B, M(0), M(-7)],
      ['331', S1, M(0), M(-15)],
    ],
    'one section per account and party'
  );
  t.deepEqual(
    rowsOf(p.sections[0], [
      'contraAccount',
      'discountTerm',
      'debit',
      'credit',
      'balanceDebit',
      'balanceCredit',
    ]),
    [
      ['opening', '', '', '', '', M(33), ''],
      ['movements', '', '', '', '', '', ''],
      ['entry', '5111', '', M(100), '', M(133), ''],
      ['entry', '33311', '', M(10), '', M(143), ''],
      ['entry', '1111', '', '', M(50), M(93), ''],
      ['total', '', '', M(110), M(50), '', ''],
      ['closing', '', '', '', '', M(93), ''],
    ],
    'A: split by contra account, the balance after each row'
  );
  t.deepEqual(
    rowsOf(p.sections[1], ['balanceDebit', 'balanceCredit']).filter(
      (r: Any) => r[0] === 'closing'
    ),
    [['closing', '', M(7)]],
    'B paid ahead: a credit balance'
  );
  t.ok(
    p.sections[1].heading.includes(`Đối tượng: ${B}`),
    'the party in the heading'
  );
  t.equal(p.checks[0].ties, true, "each party ties to the trial balance's");
  const onlyB = await book('VN-S12-DNN', { ...Q1, party: B });
  t.deepEqual(
    onlyB.sections.map((s: Any) => s.party),
    [B],
    'party: only its sections'
  );
  t.end();
});

test('S09-DNN: the fixed assets, increased and decreased; ties', async (t) => {
  const r = await book('VN-S09-DNN', Y26);
  t.equal(r.sections.length, 1, 'one kind of asset: 2111');
  const rows = r.sections[0].rows;
  const cols = [
    'seq',
    'voucherNo',
    'voucherDate',
    'assetName',
    'inServiceMonth',
    'assetCode',
    'cost',
    'depreciationRate',
    'annualDepreciation',
    'depreciationToDecrease',
    'decreaseVoucherNo',
    'decreaseVoucherDate',
  ];
  t.deepEqual(
    rows.map((x: Any) => cols.map((c) => x.cells[c])),
    [
      [
        '1',
        names.MUA_TS2,
        '2025-07-01',
        'Máy in mẫu',
        '07/2025',
        'TS-02',
        M(50),
        '24',
        M(12),
        M(14),
        names.TL,
        '2026-08-31',
      ],
      [
        '2',
        names.MUA_TS1,
        '2026-01-01',
        'Xe tải mẫu',
        '01/2026',
        'TS-01',
        M(120),
        '20',
        M(24),
        '',
        '',
        '',
      ],
      ['', '', '', 'Cộng', 'x', 'x', M(170), '', M(36), M(14), 'x', 'x'],
    ],
    'each asset: the increase voucher, rate and charge a year, the disposal'
  );
  // r123 (verifier-2 r122 S4 4): L is the company's own remark; the
  // words Pacioli writes on a disposal (in English) are not.
  t.equal(
    rows[0].cells.decreaseReason,
    '',
    "L: blank, the disposal's remark is Pacioli's own"
  );
  t.equal(
    r.checks[0].ties,
    true,
    "the register ties to 2111's and 2141's balances"
  );
  const y27 = await book('VN-S09-DNN', {
    fromDate: '2027-01-01',
    toDate: '2027-12-31',
  });
  t.deepEqual(
    y27.sections[0].rows
      .filter((x: Any) => x.kind === 'entry')
      .map((x: Any) => x.cells.assetCode),
    ['TS-01'],
    '2027: the asset disposed of in 2026 is gone'
  );
  t.end();
});

test('CSV and PDF: the form in its own columns; refusals', async (t) => {
  const csv: string = (
    await read('get_accounting_book', {
      book: 'VN-S04a-DNN',
      ...Q1,
      format: 'csv',
    })
  ).csv;
  const lines = csv.trim().split('\n');
  t.ok(
    lines[0].startsWith('"Sổ quỹ tiền mặt (Mẫu số S04a-DNN) (BẢN XEM TRƯỚC'),
    'its name, form number and the preview'
  );
  t.deepEqual(
    [lines[1], lines[3]],
    ['Từ ngày 2026-01-01 đến ngày 2026-03-31; VND', 'A,B,C,D,E,1,2,3,G'],
    'the period; the columns lettered'
  );
  t.equal(
    lines[2],
    '"Ngày, tháng ghi sổ","Ngày, tháng chứng từ",Số hiệu chứng từ: Thu,Số hiệu chứng từ: Chi,Diễn giải,Số tiền: Thu,Số tiền: Chi,Số tiền: Tồn,Ghi chú',
    'the header in the form words'
  );
  t.ok(lines.includes(`,,,,- Số tồn đầu kỳ,,,${M(750)},`), 'the opening row');

  const pdf = await read('print_accounting_book', {
    book: 'VN-S12-DNN',
    ...Q1,
  });
  const drawn = await renderForm(pdf.model);
  t.ok(
    pdf.pages >= 1 &&
      drawn.texts.some((x: string) => x.includes(B)) &&
      drawn.texts.includes('33.000.000') &&
      drawn.texts.includes(
        'BẢN XEM TRƯỚC, CẦN KẾ TOÁN RÀ SOÁT / PREVIEW, NEEDS LOCAL REVIEW'
      ),
    'PDF: the party headings, the amounts as đồng, the preview banner'
  );
  t.deepEqual(
    pdf.checks,
    [{ id: 'sections-equal-trial-balance', ties: true }],
    'and its checks'
  );

  const refused = async (input: Record<string, unknown>) => {
    try {
      await call('get_accounting_book', input);
    } catch (err) {
      return (err as Any).code as string;
    }
    return 'not refused';
  };
  t.deepEqual(
    [
      await refused({ book: 'VN-S99', ...Q1 }),
      await refused({
        book: 'VN-S03a-DNN',
        fromDate: '2026-03-31',
        toDate: '2026-01-01',
      }),
    ],
    ['NOT_FOUND', 'VALIDATION_ERROR'],
    'an unknown book: NOT_FOUND; dates backwards: refused'
  );
  t.end();
});

test('S09-DNN: depreciation posted without naming the asset does not tie', async (t) => {
  await je('2027-01-31', 'KH-TAY', [
    ['64224', 2],
    ['2141', -2],
  ]);
  const r = await book('VN-S09-DNN', {
    fromDate: '2027-01-01',
    toDate: '2027-12-31',
  });
  t.deepEqual(
    [r.checks[0].ties, r.checks[0].differences.length],
    [false, 1],
    "the register's 2141 differs from the ledger's: said, not hidden"
  );
  t.end();
});

/*
 * r123 (verifier-2 r122 S3 1, S4 1, S4 2): pins for what was right on
 * verifier-2's company but unpinned.
 */
test('S04b-DNN: two rows of one contra account are one line (K1)', async (t) => {
  // The ledger keeps one row per account and party in an entry, so two
  // rows of one contra account are two parties' (A and B paying together).
  await je('2027-05-05', 'THU-AB', [
    ['1111', 10],
    ['131', -6, A],
    ['131', -3, B],
    ['711', -1],
  ]);
  const r = await book('VN-S04b-DNN', {
    fromDate: '2027-05-01',
    toDate: '2027-05-31',
  });
  t.deepEqual(
    r.sections[0].rows
      .filter((x: Any) => x.kind === 'entry')
      .map((x: Any) => [x.cells.contraAccount, x.cells.inflow]),
    [
      ['131', M(9)],
      ['711', M(1)],
    ],
    "131's two rows (A 6 + B 3) are one line of 9; 711's 1 its own"
  );
  t.equal(r.checks[0].ties, true, 'ties');
  t.end();
});

test('S09-DNN: two assets of one cost, two entries: each its own, the latest before use, once (K4, K5, K18); no entry sorts by its month in use', async (t) => {
  const asset = (code: string, name: string, date: string, cost: number) =>
    write('create_fixed_asset', {
      code,
      name,
      inServiceDate: date,
      cost: m(cost),
      usefulLifeMonths: 36,
      assetAccount: '2113',
      accumulatedDepreciationAccount: '2143',
      depreciationExpenseAccount: '64224',
    });
  const vh1 = await je('2027-03-01', 'MUA-VH1', [
    ['2113', 36],
    ['1121-02', -36],
  ]);
  const vh2 = await je('2027-03-20', 'MUA-VH2', [
    ['2113', 36],
    ['1121-02', -36],
  ]);
  // After both are in use: never theirs.
  await je('2027-04-10', 'MUA-VH3', [
    ['2113', 36],
    ['1111', -36],
  ]);
  // The names' order is the opposite of the dates in use: the match must
  // not follow the names.
  await asset('VH-A', 'Phần mềm mẫu A', '2027-03-22', 36);
  await asset('VH-Z', 'Phần mềm mẫu Z', '2027-03-25', 36);
  await asset('VH-K', 'Bản quyền mẫu K', '2027-04-15', 50);
  // VH-N's own entry names it on its line (as the app's form can): it is
  // VH-N's, never VH-Z's by amount, though it is VH-Z's latest before use.
  await asset('VH-N', 'Phần mềm mẫu N', '2027-03-23', 36);
  const named = await write('create_draft_journal_entry', {
    date: '2027-03-21',
    referenceNumber: 'MUA-VHN',
    userRemark: 'synthetic MUA-VHN',
    lines: [
      { account: '2113', debit: m(36) },
      { account: '1121-02', credit: m(36) },
    ],
  });
  const vhn = await fyo.doc.getDoc('JournalEntry', named.name);
  const line = (vhn.accounts as Any[]).find(
    (l: Any) => l.account === accountName('2113')
  );
  await line.set('fixedAsset', 'VH-N');
  await vhn.sync();
  await postDraft(named.name);
  // Disposed of, the remark in the company's own words (set on the draft
  // as the app's form does).
  const disposal = await write('create_draft_asset_disposal', {
    asset: 'VH-K',
    date: '2027-06-30',
    proceeds: '0',
    gainAccount: '711',
    lossAccount: '811',
  });
  const tl = draftName(disposal);
  const doc = await fyo.doc.getDoc('JournalEntry', tl);
  await doc.setAndSync({ userRemark: 'Thanh lý do hết hạn sử dụng' });
  await postDraft(tl);

  const r = await book('VN-S09-DNN', {
    fromDate: '2027-01-01',
    toDate: '2027-12-31',
  });
  const s = r.sections.find((x: Any) => x.account.code === '2113');
  t.deepEqual(
    s.rows
      .filter((x: Any) => x.kind === 'entry')
      .map((x: Any) => [
        x.cells.seq,
        x.cells.assetCode,
        x.cells.voucherNo,
        x.cells.voucherDate,
        x.cells.decreaseVoucherNo,
        x.cells.decreaseReason,
      ]),
    [
      ['1', 'VH-A', vh1, '2027-03-01', '', ''],
      ['2', 'VH-Z', vh2, '2027-03-20', '', ''],
      ['3', 'VH-N', named.name, '2027-03-21', '', ''],
      ['4', 'VH-K', '', '', tl, 'Thanh lý do hết hạn sử dụng'],
    ],
    "in use 22 March: 1 March's entry; 25 March: 20 March's; neither 10 April's nor the entry naming VH-N; the one with no entry by its month in use; L the company's words"
  );
  t.ok(
    s.heading.startsWith('Loại tài sản: 2113 – ') &&
      !/2113 – 2113/.test(s.heading),
    'the heading says the code once'
  );
  t.end();
});

test('S03b-DNN: a fiscal year from 1 February: its quarters and its opening (K7)', async (t) => {
  const settings = fyo.singles.AccountingSettings!;
  const was = [settings.fiscalYearStart, settings.fiscalYearEnd] as Date[];
  await settings.setAndSync({
    // As setup stores them: the calendar date, not a UTC midnight (which
    // reads as 31 January west of UTC: verifier-2 r123 S3 1).
    fiscalYearStart: '2026-02-01',
    fiscalYearEnd: '2027-01-31',
  });
  try {
    const mar = await book('VN-S03b-DNN', {
      fromDate: '2026-03-01',
      toDate: '2026-03-31',
      account: '112',
    });
    t.deepEqual(
      mar.sections[0].rows
        .filter((r: Any) => r.kind === 'quarterToDate')
        .map((r: Any) => [r.cells.debit, r.cells.credit]),
      [[M(7), M(25)]],
      "March's 112: the quarter from 1 February, without January's rows"
    );
    const feb = await book('VN-S03b-DNN', {
      fromDate: '2026-02-01',
      toDate: '2026-02-28',
      account: '112',
    });
    t.deepEqual(
      feb.sections[0].rows
        .filter((r: Any) => r.kind === 'opening')
        .map((r: Any) => [r.cells.description, r.cells.debit]),
      [['- Số dư đầu năm', M(180)]],
      '1 February opens the year: Số dư đầu năm'
    );
  } finally {
    await settings.setAndSync({
      fiscalYearStart: was[0],
      fiscalYearEnd: was[1],
    });
  }
  t.end();
});

closeTestFyo(fyo, __filename);
