/**
 * import_chart_from_trial_balance and import_opening_balances (Spike 04 /
 * WP2.2, WP2.3) on a synthetic CĐSPS file, then approval to the ledger. All
 * data is made up (shared rule 9).
 */
import fs from 'fs';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { parseCsv } from 'models/bank/csv';
import path from 'path';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import {
  inferHierarchy,
  isUsed,
  parseTrialBalance,
} from '../imports/trialBalance';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setupVnTestFyo } from './vnFixture';

const APPROVER_TOKEN = 'test-approver-token-tb-0123456789abc';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { subAccounts: false, fiscalYear: 2026 });

test('setup: approver token for this file', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

const TB = fs.readFileSync(
  path.join(__dirname, 'fixtures', 'cdsps-synthetic.csv'),
  'utf8'
);
const who = { agentId: 'import-agent', reason: 'trial balance import test' };
let seq = 0;
const k = (label: string) => `tb-import-${label}-${++seq}`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function run(tool: string, input: Record<string, unknown>): Promise<any> {
  return (await invokeAgentTool(fyo, tool, input)).result;
}

async function refusal(
  tool: string,
  input: Record<string, unknown>
): Promise<AgentToolError> {
  try {
    await invokeAgentTool(fyo, tool, input);
  } catch (e) {
    if (e instanceof AgentToolError) return e;
    throw e;
  }
  throw new Error(`${tool} was expected to fail`);
}

test('CĐSPS parse and parents', (t) => {
  const parsed = parseTrialBalance(parseCsv(TB));
  t.equal(
    parsed.rows.length,
    30,
    'thirty account rows; titles, headers, totals and footer skipped'
  );
  t.deepEqual(parsed.badRows, [], 'no unusable rows');
  t.equal(parsed.rows.filter(isUsed).length, 28, 'two rows carry no figure');

  const existing = new Map<string, string | null>([
    ['111', null],
    ['1111', '111'],
    ['112', null],
    ['1121', '112'],
    ['1122', '112'],
    ['131', null],
    ['242', null],
    ['333', null],
    ['3331', '333'],
    ['33311', '3331'],
    ['3334', '333'],
    ['411', null],
    ['4111', '411'],
    ['421', null],
    ['4212', '421'],
    ['511', null],
    ['5113', '511'],
    ['642', null],
    ['6422', '642'],
    ['821', null],
    ['911', null],
  ]);
  const h = inferHierarchy(parsed.rows, existing);
  t.equal(h.parentOf.get('1121-02'), '1121', 'X-NN under X');
  t.equal(h.parentOf.get('64227'), '6422', 'longest prefix');
  t.deepEqual(
    h.moved,
    [{ code: '642280', from: '64228', to: '6422' }],
    '642280 adds up only as a sibling of 64228, so it moves under 6422'
  );
  t.deepEqual(
    h.unplaced.map((u) => u.code),
    ['441', '001'],
    'codes with no parent are reported'
  );
  t.deepEqual(
    h.rollupProblems,
    [],
    'every parent adds up (33311 counts for 333 through 3331)'
  );
  t.ok(!h.parents.has('131') && h.parents.has('333'), 'leaves and parents');

  // A parent that does not add up is reported.
  const broken = parseTrialBalance(
    parseCsv(
      TB.replace(
        '3334,Thuế thu nhập doanh nghiệp,,,,1357913.4',
        '3334,Thuế thu nhập doanh nghiệp,,,,1357914.4'
      )
    )
  );
  t.deepEqual(
    inferHierarchy(broken.rows, existing).rollupProblems.map((p) => [
      p.code,
      p.column,
    ]),
    [['333', 'periodCr']],
    'a parent whose children do not add up is listed'
  );

  // A date in the first column is not an account code.
  t.equal(
    parseTrialBalance([['2025-12-31', 'x', '1', '', '', '', '', '']]).rows
      .length,
    0,
    'dates are not codes'
  );
  t.end();
});

test('import_opening_balances before the chart: refused, nothing created', async (t) => {
  const e = await refusal('import_opening_balances', {
    idempotencyKey: k('ob0'),
    ...who,
    content: TB,
    date: '2026-01-01',
  });
  t.equal(e.code, 'VALIDATION_ERROR');
  const codes = (e.details?.accounts as { code: string; reason: string }[]).map(
    (a) => [a.code, a.reason]
  );
  t.deepEqual(
    codes,
    [
      ['1121-01', 'missing'],
      ['1121-02', 'missing'],
      ['1122-01', 'missing'],
      ['242-01', 'missing'],
    ],
    'every missing account is named'
  );
  t.equal(await fyo.db.count('JournalEntry'), 0, 'no entry');
});

test('import_chart_from_trial_balance: dry run, create, idempotent', async (t) => {
  const accountsBefore = await fyo.db.count('Account');
  const dry = await run('import_chart_from_trial_balance', {
    idempotencyKey: k('ch-dry'),
    ...who,
    content: TB,
    dryRun: true,
  });
  t.deepEqual(
    dry.planned.map((p: { code: string; parent: string }) => [
      p.code,
      p.parent,
    ]),
    [
      ['1121-01', '1121'],
      ['1121-02', '1121'],
      ['1122-01', '1122'],
      ['242-01', '242'],
      ['64227', '6422'],
      ['64228', '6422'],
      ['642280', '6422'],
    ],
    'dry run: the used new codes, under their parents'
  );
  t.equal(
    await fyo.db.count('Account'),
    accountsBefore,
    'dry run creates nothing'
  );

  const out = await run('import_chart_from_trial_balance', {
    idempotencyKey: k('ch'),
    ...who,
    content: TB,
    currencies: [{ code: '1122-01', currency: 'USD' }],
  });
  t.equal(out.createdCount, 7, 'seven sub-accounts');
  t.equal(out.existing, 20, 'pack accounts in the file');
  t.deepEqual(
    out.skippedUnused,
    ['242-02'],
    'a new code with no figures is left out'
  );
  t.deepEqual(
    out.unplaced.map((u: { code: string; used: boolean }) => [u.code, u.used]),
    [
      ['441', false],
      ['001', true],
    ],
    'unplaced codes listed, not guessed'
  );
  t.deepEqual(out.moved, [{ code: '642280', from: '64228', to: '6422' }]);
  t.deepEqual(out.failed, [], 'nothing failed');
  t.deepEqual(out.rollupProblems, []);
  t.deepEqual(
    [...out.parentsMadeGroups].sort(),
    [
      '1121 - Tiền Việt Nam',
      '1122 - Ngoại tệ',
      '242 - Chi phí trả trước',
      '6422 - Chi phí quản lý doanh nghiệp',
    ].sort(),
    'leaf parents without postings became groups'
  );
  t.equal(await fyo.db.count('Account'), accountsBefore + 7);

  const usd = await getAccountByCode(fyo, '1122-01');
  t.equal(usd?.currency, 'USD', 'currency from the map');
  const sibling = await getAccountByCode(fyo, '642280');
  t.equal(
    sibling?.parentAccount,
    '6422 - Chi phí quản lý doanh nghiệp',
    '642280 under 6422'
  );
  const standard = await getAccountByCode(fyo, '3334');
  t.equal(
    standard?.name,
    '3334 - Thuế thu nhập doanh nghiệp',
    'standard accounts unchanged'
  );

  const again = await run('import_chart_from_trial_balance', {
    idempotencyKey: k('ch'),
    ...who,
    content: TB,
    currencies: [{ code: '1122-01', currency: 'USD' }],
  });
  t.equal(again.createdCount, 0, 'second run creates nothing');
  t.equal(await fyo.db.count('Account'), accountsBefore + 7);
});

test('import_opening_balances: one draft entry, rounded, idempotent, approved', async (t) => {
  const out = await run('import_opening_balances', {
    idempotencyKey: k('ob'),
    ...who,
    content: TB,
    date: '2026-01-01',
  });
  t.equal(out.created, true);
  t.equal(out.lines, 10, 'one line per leaf with a closing balance');
  t.deepEqual(
    out.nettedAccounts,
    ['131'],
    '131 shows both sides; its net is posted'
  );
  t.deepEqual(
    out.offBalanceSheet,
    ['001'],
    'off-balance-sheet account not posted'
  );
  t.deepEqual(
    out.rounding.map(
      (r: { code: string; before: string; after: string; reason: string }) => [
        r.code,
        r.before,
        r.after,
        r.reason,
      ]
    ),
    [
      ['1122-01', '21987654.5', '21987654', 'balanced'],
      ['131', '2221431.2', '2221431', 'rounded'],
      ['33311', '-314159.3', '-314159', 'rounded'],
      ['3334', '-1357913.4', '-1357913', 'rounded'],
      ['4111', '-282380154.5', '-282380155', 'rounded'],
      ['4212', '1726056.5', '1726057', 'rounded'],
    ],
    'every changed line, before and after; the difference on the first largest remainder'
  );
  t.equal(out.debitTotal, '284052227.00');
  t.equal(out.drafts.length, 1);

  const je = await fyo.doc.getDoc('JournalEntry', out.document);
  t.equal(je.entryType, 'Opening Entry');
  t.equal(je.submitted, false, 'a draft');

  const again = await run('import_opening_balances', {
    idempotencyKey: k('ob'),
    ...who,
    content: TB,
    date: '2026-01-01',
  });
  t.equal(again.created, false, 'same file and date: nothing created');
  t.equal(again.document, out.document);
  t.equal(await fyo.db.count('JournalEntry'), 1);

  const other = await refusal('import_opening_balances', {
    idempotencyKey: k('ob'),
    ...who,
    content: TB,
    date: '2026-01-01',
    balances: 'opening',
  });
  t.equal(
    other.code,
    'CONFLICT',
    'a different opening for the same date is refused'
  );

  const req = await run('request_batch_approval', {
    idempotencyKey: k('req'),
    ...who,
    documents: out.drafts,
  });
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
  t.equal(posted.posted, 1, 'posted after approval');

  const tb = await run('get_trial_balance', {
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  });
  t.equal(tb.balanced, true, 'trial balance balances');
  const name = async (code: string) =>
    (await getAccountByCode(fyo, code))!.name;
  const row = async (code: string) => {
    const n = await name(code);
    return tb.accounts.find((a: { account: string }) => a.account === n);
  };
  t.equal((await row('1121-01')).closingDebit, '209702500.00');
  t.equal((await row('131')).closingDebit, '2221431.00', '131 net, rounded');
  t.equal((await row('4111')).closingCredit, '282380155.00');

  const after = await run('import_opening_balances', {
    idempotencyKey: k('ob'),
    ...who,
    content: TB,
    date: '2026-01-01',
  });
  t.equal(after.created, false, 're-import after posting creates nothing');
  t.deepEqual(after.drafts, [], 'and offers no drafts');
});

test('import_opening_balances: unbalanced file refused', async (t) => {
  const e = await refusal('import_opening_balances', {
    idempotencyKey: k('ob-bad'),
    ...who,
    content: TB.replace(
      '1111,Tiền Việt Nam,13579000,,,703900,12875100,',
      '1111,Tiền Việt Nam,13579000,,,703900,12875101,'
    ),
    date: '2026-02-01',
  });
  t.equal(e.code, 'VALIDATION_ERROR');
  t.ok(/do not add up to zero/.test(e.message), e.message);
});

closeTestFyo(fyo, __filename);
