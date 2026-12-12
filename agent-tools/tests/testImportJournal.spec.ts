/**
 * import_journal (Spike 04 / WP2.4) on a synthetic NKC file, then the batch
 * approval path to the ledger. All data is made up (shared rule 9).
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { parseUnits } from '../decimal';
import { AgentToolError } from '../errors';
import { parseNkc } from '../imports/nkc';
import { roundBalanced } from '../imports/rounding';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { parseCsv } from 'models/bank/csv';
import { accountName, setupVnTestFyo } from './vnFixture';

const APPROVER_TOKEN = 'test-approver-token-import-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename);

test('setup: approver token for this file', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

const NKC = fs.readFileSync(
  path.join(__dirname, 'fixtures', 'nkc-synthetic.csv'),
  'utf8'
);
const who = { agentId: 'import-agent', reason: 'import test' };
let seq = 0;
const k = (label: string) => `import-${label}-${++seq}`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function run(tool: string, input: Record<string, unknown>): Promise<any> {
  return (await invokeAgentTool(fyo, tool, input)).result;
}

const u = (v: string) => parseUnits(v)!;

test('rounding: half away from zero, the difference on the largest remainder', (t) => {
  const out = roundBalanced([u('100.4'), u('100.4'), u('-200.8')], 0);
  // Rounded: 100 + 100 - 201 = -1. Remainders 0.4, 0.4, 0.2: the first
  // 0.4 line takes the difference → 101.
  t.deepEqual(
    out.amounts.map((a) => String(a / 10n ** 12n)),
    ['101', '100', '-201'],
    'balanced after rounding'
  );
  t.equal(out.imbalance, -1n * 10n ** 12n, 'imbalance reported');
  t.deepEqual(
    out.changes.map((c) => [c.index, c.before, c.after, c.reason]),
    [
      [0, '100.4', '101', 'balanced'],
      [1, '100.4', '100', 'rounded'],
      [2, '-200.8', '-201', 'rounded'],
    ],
    'every changed line, before and after'
  );
  const half = roundBalanced([u('2.5'), u('-2.5')], 0);
  t.deepEqual(
    half.amounts.map((a) => String(a / 10n ** 12n)),
    ['3', '-3'],
    'half away from zero, both signs'
  );
  t.end();
});

test('NKC parse: vouchers, pairs, refusals', (t) => {
  const parsed = parseNkc(parseCsv(NKC));
  t.equal(parsed.vouchers.length, 10, 'ten vouchers');
  t.deepEqual(parsed.badRows, [], 'no unusable rows');
  const refused = parsed.vouchers.filter((v) => v.refusal);
  t.deepEqual(
    refused.map((v) => v.refusal!.reason),
    ['invalid-account', 'unpaired'],
    'the "Đã ĐK" and unpaired vouchers are refused by layout'
  );
  const repeat = parsed.vouchers.filter(
    (v) => v.description === 'Phí ngân hàng' && v.voucherDate === '2025-01-02'
  );
  t.equal(
    repeat.length,
    2,
    'a voucher repeated later in the file is a second voucher'
  );
  t.notEqual(
    repeat[0].sourceKey,
    repeat[1].sourceKey,
    'with its own source key'
  );
  t.equal(
    parsed.vouchers.find((v) => v.voucherNo === 'BL')!.documentDate,
    '2025-01-31',
    'DD/MM/YYYY dates'
  );
  t.end();
});

test('import_journal: drafts, refusals, rounding, idempotent', async (t) => {
  const dry = await run('import_journal', {
    idempotencyKey: k('dry'),
    ...who,
    layout: 'nkc',
    content: NKC,
    dryRun: true,
  });
  t.equal(dry.created, 0, 'dry run creates nothing');
  t.equal(await fyo.db.count('JournalEntry'), 0);

  const out = await run('import_journal', {
    idempotencyKey: k('imp'),
    ...who,
    layout: 'nkc',
    content: NKC,
  });
  t.equal(out.vouchers, 10);
  t.equal(out.created, 6, 'six journal entries');
  t.equal(out.existing, 0);
  t.deepEqual(
    out.refused.map((r: { reason: string; amount: string; rows: number[] }) => [
      r.reason,
      r.amount,
      r.rows,
    ]),
    [
      ['invalid-account', '47123000.00', [15, 16]],
      ['account-missing', '10000.00', [19, 20]],
      ['unpaired', '3123000.00', [21, 22]],
    ],
    'refused vouchers listed with their rows and amount, never guessed'
  );
  t.equal(out.refusedDebitTotal, '50256000.00', 'refused total');
  t.deepEqual(
    out.roundedToZero.map((r: { rows: number[] }) => r.rows),
    [[29, 30]],
    'a voucher of 0.4 đồng has nothing to post'
  );
  t.equal(out.decimals, 0, 'VND: whole đồng');
  t.equal(
    out.roundedLines,
    12,
    'every rounded line listed (three fees, the FX line, the salary)'
  );
  t.deepEqual(
    out.unknownPartyCodes,
    ['9900000002'],
    'party codes not yet known as parties'
  );
  t.equal(out.drafts.length, 6);

  const fee = await fyo.doc.getDoc('JournalEntry', out.documents[0].name);
  t.deepEqual(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (fee.accounts as any[]).map((r) => [
      r.account,
      r.debit.float,
      r.credit.float,
    ]),
    [
      [accountName('331'), 31415, 0],
      [accountName('1122-03'), 0, 31415],
    ],
    'one line per row, on its own account, whole đồng'
  );
  t.equal(fee.userRemark, 'Phí ngân hàng');
  const fx = out.rounding.find(
    (r: { description: string }) => r.description === 'Chênh lệch tỷ giá'
  );
  t.deepEqual(
    fx.changes.map((c: { row: number; before: string; after: string }) => [
      c.row,
      c.before,
      c.after,
    ]),
    [
      [17, '1234.5', '1235'],
      [18, '-1234.5', '-1235'],
    ],
    '1234.5 → 1235 on both sides'
  );
  const salary = await fyo.doc.getDoc(
    'JournalEntry',
    out.documents.find((d: { rows: number[] }) => d.rows[0] === 25).name
  );
  t.equal(salary.referenceNumber, 'BL', 'voucher number kept as the reference');
  t.equal(
    (salary.accounts as unknown[]).length,
    4,
    'a two-pair voucher is one entry with four lines'
  );

  const again = await run('import_journal', {
    idempotencyKey: k('imp'),
    ...who,
    layout: 'nkc',
    content: NKC,
  });
  t.equal(again.created, 0, 're-import creates nothing');
  t.equal(again.existing, 6);
  t.equal(await fyo.db.count('JournalEntry'), 6);

  // Through batch approval to the ledger.
  const req = await run('request_batch_approval', {
    idempotencyKey: k('req'),
    ...who,
    documents: out.drafts,
  });
  t.equal(req.batch.summary.bySchema.JournalEntry, 6);
  t.equal(
    req.batch.summary.totals.debit,
    req.batch.summary.totals.credit,
    'summary balances'
  );
  await decideBatch(
    fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  const posted = await run('submit_batch', {
    idempotencyKey: k('sb'),
    ...who,
    batchId: req.batch.id,
  });
  t.equal(posted.posted, 6);
  t.equal(posted.complete, true);

  const tb = await run('get_trial_balance', {
    fromDate: '2025-01-01',
    toDate: '2025-12-31',
  });
  const row = (code: string) =>
    tb.accounts.find(
      (a: { account: string }) => a.account === accountName(code)
    );
  t.equal(
    row('1111').closingCredit,
    '1650000.00',
    '1111: the two cash payments'
  );
  t.deepEqual(
    [row('1122-03').debit, row('1122-03').credit],
    ['1235.00', '94245.00'],
    '1122-03: FX gain in, three whole-đồng fees out'
  );
  t.equal(tb.balanced, true, 'trial balance balances');

  const after = await run('import_journal', {
    idempotencyKey: k('imp'),
    ...who,
    layout: 'nkc',
    content: NKC,
  });
  t.equal(after.created, 0, 're-import after posting creates nothing');
  t.equal(after.drafts.length, 0, 'and offers no drafts');
});

test('import_journal: rows on a foreign-currency account', async (t) => {
  const usdAccount = (
    await createSubAccount(fyo, {
      parent: '1122',
      code: '1122-09',
      name: 'Ngân hàng thử (USD)',
      currency: 'USD',
    })
  ).name;
  const usd = [
    '2025-03-05,BC03-001,2025-03-05,,Thu tiền USD,v,1,1,1122-09,1111,2500000,',
    '2025-03-05,BC03-001,2025-03-05,,Thu tiền USD,v,1,2,1111,1122-09,,2500000',
    '2025-03-06,PC03-002,2025-03-06,,Chi tiền mặt,v,1,3,64227,1111,12345,',
    '2025-03-06,PC03-002,2025-03-06,,Chi tiền mặt,v,1,4,1111,64227,,12345',
  ].join('\n');
  const input = { ...who, layout: 'nkc', content: usd };

  const refused = await run('import_journal', {
    ...input,
    idempotencyKey: k('fx'),
    dryRun: true,
  });
  t.deepEqual(
    refused.refused.map((r: { voucherNo: string; reason: string }) => [
      r.voucherNo,
      r.reason,
    ]),
    [['BC03-001', 'foreign-account']],
    'by default the voucher is refused: NKC has no USD amount'
  );
  t.ok(
    /is in USD/.test(refused.refused[0].message),
    refused.refused[0].message
  );
  t.equal(refused.fxAdjustmentLines, 0);

  const out = await run('import_journal', {
    ...input,
    idempotencyKey: k('fx'),
    foreignAccountLines: 'fxAdjustment',
  });
  t.deepEqual(
    [out.created, out.refusedCount],
    [2, 0],
    'with fxAdjustment both are drafted'
  );
  t.equal(out.fxAdjustmentLines, 1, 'one fxAdjustment line');
  t.deepEqual(
    out.fxAdjustmentAccounts,
    [{ account: usdAccount, currency: 'USD', lines: 1 }],
    'listed per account'
  );
  t.ok(/foreign balances are untouched/.test(out.fxAdjustmentNote));
  const je = await fyo.doc.getDoc('JournalEntry', out.documents[0].name);
  t.deepEqual(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (je.accounts as any[]).map((l) => [
      l.account,
      Boolean(l.fxAdjustment),
      l.foreignDebit ?? 0,
    ]),
    [
      [usdAccount, true, 0],
      [accountName('1111'), false, 0],
    ],
    'the USD row is company-currency-only'
  );
});

test('party on journal lines: import_journal and create_draft_journal_entry (lead s04 r4 item 7)', async (t) => {
  // Made-up parties and tax codes (rule 9).
  const party = async (name: string, role: string, taxId: string) => {
    const doc = fyo.doc.getNewDoc('Party', { name, role, taxId });
    await doc.sync();
  };
  await party('Khách hàng Thử A', 'Customer', '0100000001');
  await party('Nhà cung cấp Thử B', 'Supplier', '0100000002');
  const nkc = [
    '2025-04-01,HD04-001,2025-04-01,0100000001,Bán dịch vụ,v,1,1,131,5113-05,1371113,',
    '2025-04-01,HD04-001,2025-04-01,0100000001,Bán dịch vụ,v,1,2,5113-05,131,,1371113',
    '2025-04-02,PC04-002,2025-04-02,0100000001,Trả nhầm,v,1,3,331,1111,47123,',
    '2025-04-02,PC04-002,2025-04-02,0100000001,Trả nhầm,v,1,4,1111,331,,47123',
    '2025-04-03,HD04-003,2025-04-03,0100000009,Bán dịch vụ,v,1,5,131,5113-05,213457,',
    '2025-04-03,HD04-003,2025-04-03,0100000009,Bán dịch vụ,v,1,6,5113-05,131,,213457',
    '2025-04-04,HD04-004,2025-04-04,0100000002,Mua dịch vụ,v,1,7,64227,331,318911,',
    '2025-04-04,HD04-004,2025-04-04,0100000002,Mua dịch vụ,v,1,8,331,64227,,318911',
  ].join('\n');
  const input = { ...who, layout: 'nkc', content: nkc };

  const dry = await run('import_journal', {
    ...input,
    idempotencyKey: k('party'),
    dryRun: true,
  });
  t.deepEqual(
    [dry.refusedCount, dry.partyLines],
    [0, 2],
    'dryRun: nothing refused, two lines take a party'
  );
  t.deepEqual(
    dry.partyNotSet.map(
      (p: {
        voucherNo: string;
        partyCode: string;
        account: string;
        reason: string;
      }) => [p.voucherNo, p.partyCode, p.account, p.reason]
    ),
    [['PC04-002', '0100000001', accountName('331'), 'role']],
    'a customer on 331 posts without a party, listed'
  );
  t.ok(
    /Khách hàng Thử A is a Customer: a payable line needs a Supplier or Both/.test(
      dry.partyNotSet[0].message
    ),
    dry.partyNotSet[0].message
  );
  t.deepEqual(
    dry.unknownPartyCodes,
    ['0100000009'],
    'an unknown tax code is listed, not created'
  );

  const out = await run('import_journal', {
    ...input,
    idempotencyKey: k('party'),
  });
  t.deepEqual([out.created, out.partyLines, out.partyNotSet.length], [4, 2, 1]);
  t.notOk(await fyo.db.exists('Party', '0100000009'), 'no party created');
  const lines = async (voucherDate: string) => {
    const name = out.documents.find(
      (d: { voucherDate: string }) => d.voucherDate === voucherDate
    ).name;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return ((await fyo.doc.getDoc('JournalEntry', name)).accounts as any[]).map(
      (l) => [l.account, l.party ?? null]
    );
  };
  t.deepEqual(
    await lines('2025-04-01'),
    [
      [accountName('131'), 'Khách hàng Thử A'],
      [accountName('5113-05'), null],
    ],
    'the customer on 131 only'
  );
  t.deepEqual(
    await lines('2025-04-04'),
    [
      [accountName('64227'), null],
      [accountName('331'), 'Nhà cung cấp Thử B'],
    ],
    'the supplier on 331 only'
  );
  t.deepEqual(await lines('2025-04-02'), [
    [accountName('331'), null],
    [accountName('1111'), null],
  ]);
  const again = await run('import_journal', {
    ...input,
    idempotencyKey: k('party'),
  });
  t.deepEqual(
    [again.created, again.existing, again.partyLines, again.partyNotSet.length],
    [0, 4, 0, 0],
    'again: nothing new, nothing counted'
  );

  // create_draft_journal_entry: party by name or tax code; core's codes.
  const je = (lines: Record<string, unknown>[]) => ({
    idempotencyKey: k('je'),
    ...who,
    date: '2025-04-10',
    referenceNumber: 'PK04-010',
    userRemark: 'party test',
    lines,
  });
  const fails = async (input: Record<string, unknown>) => {
    try {
      await invokeAgentTool(fyo, 'create_draft_journal_entry', input);
    } catch (e) {
      return e as AgentToolError;
    }
    throw new Error('expected a refusal');
  };
  const byName = await run(
    'create_draft_journal_entry',
    je([
      { account: '131', debit: '10007', party: 'Khách hàng Thử A' },
      { account: '5113-05', credit: '10007' },
    ])
  );
  const byCode = await run(
    'create_draft_journal_entry',
    je([
      { account: '64227', debit: '20011' },
      { account: '331', credit: '20011', party: '0100000002' },
    ])
  );
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const partiesOf = async (name: string) =>
    ((await fyo.doc.getDoc('JournalEntry', name)).accounts as any[]).map(
      (l) => l.party ?? null
    );
  t.deepEqual(
    await partiesOf(byName.name ?? byName.draft?.name),
    ['Khách hàng Thử A', null],
    'by name'
  );
  t.deepEqual(
    await partiesOf(byCode.name ?? byCode.draft?.name),
    [null, 'Nhà cung cấp Thử B'],
    'by tax code'
  );

  const notAllowed = await fails(
    je([
      { account: '64227', debit: '1009', party: 'Khách hàng Thử A' },
      { account: '1111', credit: '1009' },
    ])
  );
  t.deepEqual(
    [notAllowed.code, notAllowed.details?.coreCode, notAllowed.details?.field],
    ['VALIDATION_ERROR', 'JOURNAL_PARTY_NOT_ALLOWED', 'party'],
    notAllowed.message
  );
  const mismatch = await fails(
    je([
      { account: '1111', debit: '1009' },
      { account: '331', credit: '1009', party: 'Khách hàng Thử A' },
    ])
  );
  t.deepEqual(
    [mismatch.code, mismatch.details?.coreCode, mismatch.details?.field],
    ['BUSINESS_RULE_VIOLATION', 'PARTY_ROLE_MISMATCH', 'party'],
    mismatch.message
  );
  const unknown = await fails(
    je([
      { account: '131', debit: '1009', party: 'Không có' },
      { account: '5113-05', credit: '1009' },
    ])
  );
  t.equal(unknown.code, 'VALIDATION_ERROR');
  t.equal(
    unknown.details?.field,
    'lines[0].party',
    'an unknown party is a field error on the line'
  );
  t.ok(
    /no party "Không có" \(by name or tax code\)/.test(unknown.message),
    unknown.message
  );
});

test('import_journal: input errors', async (t) => {
  try {
    await invokeAgentTool(fyo, 'import_journal', {
      idempotencyKey: k('bad'),
      ...who,
      layout: 'nkc',
      content: 'a,b,c\n1,2,3\n',
    });
    t.fail('expected an error');
  } catch (e) {
    t.ok(
      e instanceof AgentToolError && e.code === 'VALIDATION_ERROR',
      'no journal rows → VALIDATION_ERROR on content'
    );
  }
});

test('import_journal: damaged lines are reported before grouping', async (t) => {
  const content = [
    'NHẬT KÝ CHUNG',
    ',,,,,,,,Tổng số phát sinh,,200,200',
    '1900-01-01,,,,,,,,,,,ĐVT: Đồng Việt Nam',
    '31/02/2025,V1,,,,,,,1111,64227,oops,',
    '2025-02-30,V2,,,,,,,X,Y,50,',
    '2025-01-05,V3,31/02/2025,,Test,,,,64227,1111,100,',
    '2025-01-05,V3,31/02/2025,,Test,,,,1111,64227,,100',
    '2025-01-05,V3,,,Test,,,,64227,1111,100,',
    '2025-01-05,V3,,,Test,,,,1111,64227,,100',
    '2025-01-06,V4,,,,,,,1111,64227,,',
    '2025-02-30,V5,,,,,,,,,25,',
  ].join('\n');
  const parsed = parseNkc(parseCsv(content));
  t.deepEqual(parsed.badRows, [
    { row: 4, message: 'debit/credit "oops"/"" is not a number' },
    { row: 5, message: 'voucher date "2025-02-30" is not a date' },
    { row: 6, message: 'document date "31/02/2025" is not a date' },
    { row: 7, message: 'document date "31/02/2025" is not a date' },
    { row: 10, message: 'has an account but neither a debit nor a credit' },
    { row: 11, message: 'voucher date "2025-02-30" is not a date' },
  ]);
  t.equal(parsed.skippedRows, 3, 'title, totals and unit label only');
  t.deepEqual(
    parsed.vouchers.map((v) => v.refusal?.rows ?? v.rows.map((r) => r.row)),
    [[6, 7, 8, 9], [10]],
    'rows with a damaged document date join their uniquely numbered voucher V3, which is refused whole'
  );
  t.deepEqual(
    parsed.unassignedRows.map((r) => r.row),
    [4, 5, 11]
  );
  const before = await fyo.db.count('AccountingLedgerEntry');
  const drafts = await fyo.db.count('JournalEntry');
  for (const dryRun of [true, false]) {
    try {
      await run('import_journal', {
        ...who,
        idempotencyKey: k('damaged'),
        content,
        dryRun,
        layout: 'nkc',
      });
      t.fail('the broken dates have no adjacent matching voucher');
    } catch (error) {
      t.ok(
        error instanceof AgentToolError &&
          error.code === 'VALIDATION_ERROR' &&
          /row 4.*row 5.*row 11/i.test(error.message)
      );
    }
  }
  t.equal(await fyo.db.count('JournalEntry'), drafts);
  t.equal(
    await fyo.db.count('AccountingLedgerEntry'),
    before,
    'nothing posted'
  );
});

closeTestFyo(fyo, __filename);
