/**
 * Statutory forms (#32, #27), lead core-task r7 item 0 (verifier-2 ui r22):
 * an account made without an accountNumber under a numbered TT133 parent is
 * matched by its nearest numbered ancestor's code. Before, it was unmapped:
 * its balance went to leftOut and B01a went out of balance (200 ≠ 500).
 *
 * On a synthetic TT133 company: a bank account with no code under 112, a
 * receivable with no code under 131 (split by party: one customer owes, one
 * paid in advance), and an account with no numbered ancestor at all, which
 * stays unmapped. All names and figures are made up (shared rule 9).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { coverageOf, formAccountNumbers } from '../forms/validate';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { VN_B01A_DNN } from 'regional/forms/vnTT133';
import { accountName, setupVnTestFyo } from './vnFixture';

const APPROVER_TOKEN = 'test-approver-token-vnunnumbered-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026, subAccounts: false });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `vnunnumbered-${tool}-${++seq}`,
    agentId: 'forms-agent',
    reason: 'unnumbered accounts test',
    ...input,
  });
async function post(names: string[]) {
  const req = await write('request_batch_approval', {
    documents: names.map((name) => ({ schemaName: 'JournalEntry', name })),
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
  if (out.posted !== names.length)
    throw new Error(JSON.stringify(out.stoppedAt));
}
const je = async (date: string, ref: string, lines: Any[]) =>
  (
    await write('create_draft_journal_entry', {
      date,
      referenceNumber: ref,
      userRemark: `synthetic ${ref}`,
      lines,
    })
  ).name as string;
const amounts = (out: Any, code: string) =>
  out.lines.find((l: Any) => l.code === code).amounts;

const BANK = 'Ngân hàng C không mã (thử nghiệm)';
const RECEIVABLE = 'Phải thu khách hàng không mã (thử nghiệm)';
const STRAY = 'Tài sản không mã (thử nghiệm)';

async function account(input: Record<string, unknown>) {
  await fyo.doc.getNewDoc('Account', { isGroup: false, ...input }).sync();
}

test('setup: unnumbered accounts under 112 and 131, and one with no numbered ancestor', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const p112 = accountName('112');
  const p131 = accountName('131');
  // 131 is a leaf in the pack; with no postings it can hold sub-accounts.
  await fyo.db.update('Account', { name: p131, isGroup: true });
  await account({
    name: BANK,
    parentAccount: p112,
    rootType: 'Asset',
    accountType: 'Bank',
  });
  await account({
    name: RECEIVABLE,
    parentAccount: p131,
    rootType: 'Asset',
    accountType: 'Receivable',
  });
  const [root] = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
    filters: { rootType: 'Asset', parentAccount: null as unknown as string },
  })) as { name: string; accountNumber: string | null }[];
  t.ok(
    root && !root.accountNumber,
    `the asset root (${root?.name}) has no code`
  );
  await account({
    name: STRAY,
    parentAccount: root.name,
    rootType: 'Asset',
    accountType: '',
  });
  for (const [name, role] of [
    ['KH Không Mã A', 'Customer'],
    ['KH Không Mã B', 'Customer'],
  ])
    await write('create_party', { name, role });
  t.pass('ready');
});

test('formAccountNumbers: own code, else the nearest numbered ancestor, else null', (t) => {
  const map = formAccountNumbers([
    { name: 'root', accountNumber: null, parentAccount: null },
    { name: '112', accountNumber: '112', parentAccount: 'root' },
    { name: 'bank', accountNumber: null, parentAccount: '112' },
    { name: 'bank-sub', accountNumber: null, parentAccount: 'bank' },
    { name: '1121', accountNumber: '1121', parentAccount: '112' },
    { name: 'stray', accountNumber: null, parentAccount: 'root' },
    { name: 'loop-a', accountNumber: null, parentAccount: 'loop-b' },
    { name: 'loop-b', accountNumber: null, parentAccount: 'loop-a' },
  ]);
  t.deepEqual(
    ['112', 'bank', 'bank-sub', '1121', 'stray', 'root', 'loop-a'].map((n) =>
      map.get(n)
    ),
    ['112', '112', '112', '1121', null, null, null],
    'two levels down, an own code wins, no ancestor, a cycle'
  );
  t.end();
});

test('B01a balances with unnumbered accounts; they map to 112 and 131', async (t) => {
  await post([
    await je('2026-01-05', 'GV-01', [
      { account: BANK, debit: '500000000' },
      { account: '4111', credit: '500000000' },
    ]),
    await je('2026-03-10', 'BH-01', [
      { account: RECEIVABLE, party: 'KH Không Mã A', debit: '110000000' },
      { account: '5111', credit: '100000000' },
      { account: '33311', credit: '10000000' },
    ]),
    await je('2026-04-02', 'UT-01', [
      { account: BANK, debit: '20000000' },
      { account: RECEIVABLE, party: 'KH Không Mã B', credit: '20000000' },
    ]),
  ]);
  const b01 = await read('get_statutory_form', {
    form: 'VN-B01a-DNN',
    asOf: '2026-12-31',
  });
  t.equal(
    amounts(b01, '200').current,
    amounts(b01, '500').current,
    `200 = 500 (${String(amounts(b01, '200').current)})`
  );
  t.equal(
    amounts(b01, '110').current,
    '520000000.00',
    '110 takes the bank under 112'
  );
  t.equal(amounts(b01, '131').current, '110000000.00', '131: KH A owes 110M');
  t.equal(
    amounts(b01, '312').current,
    '20000000.00',
    '312: KH B paid 20M in advance'
  );
  t.deepEqual(b01.leftOut, [], 'nothing left out');
  t.deepEqual(
    b01.checks.map((c: Any) => [c.id, c.ties, c.difference]),
    [['assets-equal-sources', true, '0.00']],
    'the form reports its check: 200 = 500 ties'
  );
  const unmapped = b01.coverage.unmapped.map((u: Any) => u.account);
  t.notOk(unmapped.includes(BANK), 'the bank is not unmapped');
  t.notOk(unmapped.includes(RECEIVABLE), 'the receivable is not unmapped');
  t.ok(unmapped.includes(STRAY), 'an account with no numbered ancestor is');
  const trace = b01.lines
    .find((l: Any) => l.code === '110')
    .trace[0].terms[0].accounts.find((a: Any) => a.account === BANK);
  t.deepEqual(
    [trace.accountNumber, trace.mappedAs],
    [null, '112'],
    'the trace shows the account has no code and is mapped as 112'
  );
  const byParty = b01.lines
    .find((l: Any) => l.code === '131')
    .trace[0].terms[0].accounts.map((a: Any) => [
      a.account,
      a.party,
      a.mappedAs,
    ]);
  t.deepEqual(
    byParty,
    [[RECEIVABLE, 'KH Không Mã A', '131']],
    'by party: KH A on the unnumbered receivable, mapped as 131'
  );
});

test('a balance on an account with no numbered ancestor is left out and named', async (t) => {
  await post([
    await je('2026-05-01', 'LA-01', [
      { account: STRAY, debit: '1000000' },
      { account: BANK, credit: '1000000' },
    ]),
  ]);
  const b01 = await read('get_statutory_form', {
    form: 'VN-B01a-DNN',
    asOf: '2026-12-31',
  });
  t.deepEqual(
    b01.leftOut.map((l: Any) => [l.account, l.balance]),
    [[STRAY, '1000000.00']],
    'leftOut names it, with its balance'
  );
  t.equal(
    Number(amounts(b01, '500').current) - Number(amounts(b01, '200').current),
    1000000,
    'and B01a is short by exactly that: the coverage report says why'
  );
  const [check] = b01.checks;
  t.deepEqual(
    [check.id, check.lines, check.ties, check.difference],
    ['assets-equal-sources', ['200', '500'], false, '-1000000.00'],
    'its check 200 = 500 does not tie, with the difference (200 − 500)'
  );
});

test('coverageOf on the live chart: unmapped only without a numbered ancestor', async (t) => {
  const chart = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber', 'parentAccount', 'rootType', 'isGroup'],
  })) as Any[];
  const numbers = formAccountNumbers(
    chart.map((a) => ({
      name: a.name,
      accountNumber: a.accountNumber || null,
      parentAccount: a.parentAccount || null,
    }))
  );
  const coverage = coverageOf(
    VN_B01A_DNN,
    chart.map((a) => ({
      name: a.name,
      accountNumber: a.accountNumber || numbers.get(a.name) || null,
      rootType: a.rootType,
      isGroup: !!a.isGroup,
    }))
  );
  const unmapped = coverage.unmapped.map((u) => u.account);
  t.ok(unmapped.includes(STRAY), 'the stray account');
  t.notOk(
    unmapped.some((n) => n === BANK || n === RECEIVABLE),
    'not the ones under 112 and 131'
  );
});

closeTestFyo(fyo, __filename);
