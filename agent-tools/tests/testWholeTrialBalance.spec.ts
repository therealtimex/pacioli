import { parseCsv } from 'models/bank/csv';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { AgentToolError } from '../errors';
import { parseTrialBalance } from '../imports/trialBalance';
import { invokeAgentTool } from '../invoke';
import { setupVnTestFyo } from './vnFixture';

const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename);
const opening = 'import_opening_balances';
const chart = 'import_chart_from_trial_balance';
let serial = 0;

async function run(tool: string, content: string, dryRun = false) {
  const { result } = await invokeAgentTool(fyo, tool, {
    agentId: 'trial-import-test',
    reason: 'synthetic trial balance',
    idempotencyKey: `trial-whole-${++serial}`,
    content,
    dryRun,
    ...(tool === opening ? { date: '2025-01-01' } : {}),
  });
  return result as {
    created?: boolean;
    existing?: boolean;
    createdCount?: number;
  };
}

async function refusal(tool: string, content: string, dryRun: boolean) {
  try {
    await run(tool, content, dryRun);
    return 'accepted';
  } catch (error) {
    if (!(error instanceof AgentToolError) || error.code !== 'VALIDATION_ERROR')
      throw error;
    return error.message;
  }
}

const balanced = [
  'code,name,open_dr,open_cr,period_dr,period_cr,close_dr,close_cr',
  '1111,"Pair',
  'one",,,,,100,',
  '',
  '64227,B,,,,,,100',
];
const damaged = ['64224,C,,,,,badDr,', '64225,D,,,,,,badCr'];
const csv = (rows: string[]) => rows.join('\r\n');

test('opening balances: a balanced subset cannot block a corrected opening', async (t) => {
  const content = csv([...balanced, ...damaged]);
  for (const dryRun of [true, false]) {
    const message = await refusal(opening, content, dryRun);
    t.ok(
      /row 6.*64224.*G.*badDr.*row 7.*64225.*H.*badCr/.test(message),
      message
    );
    t.equal(await fyo.db.count('JournalEntry'), 0, 'no partial opening');
  }
  const corrected = content.replace('badDr', '50').replace('badCr', '50');
  try {
    t.equal(
      (await run(opening, corrected)).created,
      true,
      'one corrected draft'
    );
    t.equal(
      (await run(opening, corrected)).existing,
      true,
      'same draft on replay'
    );
  } catch (error) {
    if (
      !(error instanceof AgentToolError) ||
      error.details?.reason !== 'OPENING_EXISTS'
    )
      throw error;
    t.fail('OPENING_EXISTS blocked the corrected file after a partial draft');
  }
  t.equal(await fyo.db.count('JournalEntry'), 1);
  t.equal(await fyo.db.count('AccountingLedgerEntry'), 0, 'no postings');
});

test('chart: check all amounts before creating a sub-account', async (t) => {
  const before = await fyo.db.count('Account');
  const content = csv([
    '64228,Test,,,10,,,',
    '64229,Other,badOpen,,badPeriod,,,',
  ]);
  for (const dryRun of [true, false]) {
    const message = await refusal(chart, content, dryRun);
    t.ok(/row 2.*64229.*C.*badOpen.*E.*badPeriod/.test(message), message);
    t.equal(await fyo.db.count('Account'), before, 'no account created');
  }
  const corrected = content.replace('badOpen', '1').replace('badPeriod', '2');
  t.equal(
    (await run(chart, corrected)).createdCount,
    2,
    'both new accounts import after correction'
  );
  t.equal(
    (await run(chart, corrected)).createdCount,
    0,
    'repeat creates nothing'
  );
});

test('trial balance: even a wholly unreadable file lists every account and amount column', async (t) => {
  const content = csv([
    'Title',
    '',
    '64224,C,a,b,c,d,e,f',
    '64225,D,,,,,,oops',
  ]);
  for (const tool of [opening, chart]) {
    for (const dryRun of [true, false]) {
      const message = await refusal(tool, content, dryRun);
      t.ok(
        /row 3.*64224.*C.*D.*E.*F.*G.*H.*row 4.*64225.*oops/.test(message),
        message
      );
      t.ok(message.includes('Không'), 'Vietnamese guidance');
    }
  }
});

test('trial balance: physical lines apply to valid rows and duplicate codes', (t) => {
  const parsed = parseTrialBalance(
    parseCsv(csv([...balanced, '1111,Other,,,,,10,']))
  );
  t.deepEqual(
    parsed.rows.map((r) => r.row),
    [2, 5, 6]
  );
  t.deepEqual(parsed.duplicates, [{ code: '1111', rows: [2, 6] }]);
  t.equal(parseTrialBalance([['1111', 'Test']]).rows[0].row, 1);
  t.end();
});

closeTestFyo(fyo, __filename);
