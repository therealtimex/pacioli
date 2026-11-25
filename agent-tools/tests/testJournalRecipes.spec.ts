/**
 * create_draft_journal_entry and the recipes in JOURNAL_RECIPES.md (Spike 04
 * / WP2.7), booked for one synthetic month and posted through one batch
 * approval. All data is made up (shared rule 9).
 */
import {
  createSubAccount,
  getAccountByCode,
} from 'models/baseModels/Account/accountCode';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setupVnTestFyo } from './vnFixture';

const APPROVER_TOKEN = 'test-approver-token-recipes-01234567';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const who = { agentId: 'books-agent', reason: 'monthly recipes test' };
let seq = 0;
const k = (label: string) => `recipe-${label}-${++seq}`;
const drafts: { schemaName: string; name: string }[] = [];

type Line = [account: string, side: 'debit' | 'credit', amount: string];
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function je(
  date: string,
  ref: string,
  remark: string,
  lines: Line[],
  extra: Record<string, unknown> = {}
): Promise<any> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const out: any = (
    await invokeAgentTool(fyo, 'create_draft_journal_entry', {
      idempotencyKey: k('je'),
      ...who,
      date,
      referenceNumber: ref,
      userRemark: remark,
      lines: lines.map(([account, side, amount]) => ({
        account,
        [side]: amount,
      })),
      ...extra,
    })
  ).result;
  drafts.push({ schemaName: 'JournalEntry', name: out.name });
  return out;
}
async function refusal(lines: Line[]): Promise<AgentToolError> {
  try {
    await je('2026-07-31', 'X', 'bad', lines);
  } catch (e) {
    if (e instanceof AgentToolError) return e;
    throw e;
  }
  throw new Error('expected a refusal');
}

test("setup: approver token and the recipes' sub-accounts", async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await createSubAccount(fyo, {
    parent: '6421',
    code: '64211',
    name: 'Lương nhân viên bán hàng',
  });
  await createSubAccount(fyo, {
    parent: '6422',
    code: '64221',
    name: 'Lương nhân viên quản lý',
  });
  t.ok(await getAccountByCode(fyo, '64221'));
});

test('create_draft_journal_entry: refusals', async (t) => {
  const unbalanced = await refusal([
    ['64227', 'debit', '1000'],
    ['1121-02', 'credit', '999'],
  ]);
  t.ok(
    /differ by 1/.test(unbalanced.message),
    'debits and credits must be equal'
  );
  const decimals = await refusal([
    ['64227', 'debit', '1000.5'],
    ['1121-02', 'credit', '1000.5'],
  ]);
  t.ok(/0 decimals/.test(decimals.message), 'no decimals beyond whole đồng');
  const group = await refusal([
    ['6422', 'debit', '1000'],
    ['1121-02', 'credit', '1000'],
  ]);
  t.ok(/is a group/.test(group.message), 'group accounts refused');
  const unknown = await refusal([
    ['64299', 'debit', '1000'],
    ['1121-02', 'credit', '1000'],
  ]);
  t.ok(/does not exist/.test(unknown.message), 'unknown code refused');
  try {
    await invokeAgentTool(fyo, 'create_draft_journal_entry', {
      idempotencyKey: k('both'),
      ...who,
      date: '2026-07-31',
      lines: [
        { account: '64227', debit: '1000', credit: '1000' },
        { account: '1121-02', credit: '1000' },
      ],
    });
    t.fail('expected a refusal');
  } catch (e) {
    t.ok(
      e instanceof AgentToolError && /not both/.test(e.message),
      'debit or credit, not both'
    );
  }
  t.equal(await fyo.db.count('JournalEntry'), 0, 'nothing created');
});

test('one month of recipes, approved in one batch', async (t) => {
  // 6. Owner funding: B (loan into cash), A (deposit against cash), C (capital).
  await je('2026-07-01', 'PC-01', 'Mượn tiền giám đốc', [
    ['1111', 'debit', '31415927'],
    ['3388-05', 'credit', '31415927'],
  ]);
  await je('2026-07-01', 'NT-01', 'Nộp tiền mặt', [
    ['1121-02', 'debit', '27182818'],
    ['1111', 'credit', '27182818'],
  ]);
  const byName = await je('2026-07-02', 'NV-01', 'Góp vốn', [
    [(await getAccountByCode(fyo, '1121-02'))!.name, 'debit', '87654321'],
    ['4111', 'credit', '87654321'],
  ]);
  t.equal(byName.accounts.length, 2, 'an account may be given by name');

  // 1. Payroll, 2. insurance (employee and company share), 3. PIT.
  await je('2026-07-31', 'BL-07', 'Lương tháng 7', [
    ['64211', 'debit', '12345678'],
    ['64221', 'debit', '23456789'],
    ['3341', 'credit', '35802467'],
  ]);
  await je('2026-07-31', 'BH-07', 'BHXH, BHYT, BHTN trừ lương tháng 7', [
    ['3341', 'debit', '3759259'],
    ['3383', 'credit', '2864197'],
    ['3384', 'credit', '537037'],
    ['3385', 'credit', '358025'],
  ]);
  await je('2026-07-31', 'BL-07', 'Thuế TNCN khấu trừ tháng 7', [
    ['3341', 'debit', '1234567'],
    ['3335', 'credit', '1234567'],
  ]);
  await je(
    '2026-07-31',
    'BH-07',
    'BHXH, BHYT, BHTN, KPCĐ công ty đóng tháng 7',
    [
      ['64211', 'debit', '2901235'],
      ['64221', 'debit', '5512346'],
      ['3383', 'credit', '6265432'],
      ['3384', 'credit', '1074074'],
      ['3385', 'credit', '358025'],
      ['3382', 'credit', '716050'],
    ]
  );
  await je('2026-07-31', 'BL-07', 'Chuyển lương tháng 7', [
    ['3341', 'debit', '30808641'],
    ['1121-02', 'credit', '30808641'],
  ]);
  await je('2026-07-31', 'BH-07', 'Nộp BHXH tháng 7', [
    ['3383', 'debit', '9129629'],
    ['3384', 'debit', '1611111'],
    ['3385', 'debit', '716050'],
    ['1121-02', 'credit', '11456790'],
  ]);
  await je('2026-07-31', 'BH-07', 'Nộp KPCĐ tháng 7', [
    ['3382', 'debit', '716050'],
    ['1121-02', 'credit', '716050'],
  ]);
  await je('2026-07-31', 'PC-07', 'Nộp thuế TNCN tháng 7', [
    ['3335', 'debit', '1234567'],
    ['1121-02', 'credit', '1234567'],
  ]);

  // 4. Prepaid: bought, then three months; the last takes the remainder.
  await je('2026-07-01', 'PC-02', 'Mua bản quyền 3 tháng', [
    ['242-05', 'debit', '11111111'],
    ['1121-02', 'credit', '11111111'],
  ]);
  for (const [date, amount] of [
    ['2026-07-31', '3703704'],
    ['2026-08-31', '3703704'],
    ['2026-09-30', '3703703'],
  ]) {
    await je(date, 'PB', 'Phân bổ chi phí trả trước', [
      ['64227', 'debit', amount],
      ['242-05', 'credit', amount],
    ]);
  }

  // 5. Depreciation.
  await je('2026-07-01', 'PC-03', 'Mua máy tính', [
    ['2111', 'debit', '35999999'],
    ['1121-02', 'credit', '35999999'],
  ]);
  const dep = await je(
    '2026-07-31',
    'KH-07',
    'Khấu hao tháng 7',
    [
      ['64224', 'debit', '1000000'],
      ['2141', 'credit', '1000000'],
    ],
    { entryType: 'Depreciation Entry' }
  );
  t.equal(dep.entryType, 'Depreciation Entry');

  // Approve and post the month.
  t.equal(drafts.length, 17);
  const req = (
    await invokeAgentTool(fyo, 'request_batch_approval', {
      idempotencyKey: k('req'),
      ...who,
      documents: drafts,
    })
  ).result as { batch: { id: string } };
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
  const posted = (
    await invokeAgentTool(fyo, 'submit_batch', {
      idempotencyKey: k('sb'),
      ...who,
      batchId: req.batch.id,
    })
  ).result as { posted: number };
  t.equal(posted.posted, 17, 'all posted');

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const tb = (
    await invokeAgentTool(fyo, 'get_trial_balance', {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
    })
  ).result as any;
  t.equal(tb.balanced, true);
  const net = async (code: string) => {
    const name = (await getAccountByCode(fyo, code))!.name;
    const row = tb.accounts.find(
      (a: { account: string }) => a.account === name
    );
    return row ? Number(row.closingDebit) - Number(row.closingCredit) : 0;
  };
  for (const code of [
    '3341',
    '3382',
    '3383',
    '3384',
    '3385',
    '3335',
    '242-05',
  ]) {
    t.equal(await net(code), 0, `${code} is back to zero`);
  }
  t.equal(
    await net('1121-02'),
    23509981,
    'bank: funding in, pay, insurance, PIT, purchases out'
  );
  t.equal(await net('1111'), 31415927 - 27182818, 'cash on hand');
  t.equal(await net('2141'), -1000000, 'accumulated depreciation');
});

closeTestFyo(fyo, __filename);
