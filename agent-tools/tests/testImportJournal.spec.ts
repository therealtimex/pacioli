/**
 * import_journal (Spike 04 / WP2.4) on a synthetic NKC file, then the batch
 * approval path to the ledger. All data is made up (shared rule 9).
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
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

closeTestFyo(fyo, __filename);
