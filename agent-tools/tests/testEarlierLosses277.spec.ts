/**
 * Issue 277: a year with a profit names the losses of earlier years that the
 * books show, on 421 or in one of the five years before, and takes none of
 * them off. A synthetic TT133 company (rule 9: every amount is made up).
 *
 * 2021: a loss of 50 million, never closed. 2024: 120 million, closed to
 * 4212. 2025: a profit of 300 million, and a tax charge larger than it. 2026:
 * a profit of 1 billion.
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-losses-277-012345';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const who = { agentId: 'losses-277-agent', reason: 'losses test' };
let seq = 0;
const k = (label: string) => `losses-${label}-${++seq}`;
async function run(tool: string, input: Record<string, unknown>): Promise<Any> {
  return (await invokeAgentTool(fyo, tool, input)).result;
}
async function post(documents: Any[]) {
  const req = await run('request_batch_approval', {
    idempotencyKey: k('req'),
    ...who,
    documents,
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
  const out = await run('submit_batch', {
    idempotencyKey: k('sb'),
    ...who,
    batchId: req.batch.id,
  });
  return out.posted as number;
}
async function journal(date: string, lines: Record<string, string>[]) {
  const je = await run('create_draft_journal_entry', {
    idempotencyKey: k('je'),
    ...who,
    date,
    lines,
  });
  return {
    schemaName: 'JournalEntry',
    name: (je.name ?? je.draft?.name) as string,
  };
}
const pair = (date: string, dr: string, cr: string, amount: string) =>
  journal(date, [
    { account: dr, debit: amount },
    { account: cr, credit: amount },
  ]);
/** What the return of a year says of earlier losses, or null. */
const said = async (year: number) => {
  const r = await run('get_cit_return', { year });
  return {
    found: r.issues.find((i: Any) => i.code === 'CIT_EARLIER_LOSSES') ?? null,
    figures: r.indicators,
  };
};
const BANK = '1121-02';
const IF_EXEMPT =
  'If this year is exempt from the tax, this may not hold: ask your accountant before you use it.';

test('setup: the approver token', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

test('a loss in the five years before, and not one from longer ago', async (t) => {
  await post([await pair('2026-03-10', BANK, '5113-05', '1000000000')]);
  const before = await said(2026);
  t.equal(before.found, null, 'no loss in the books: nothing');
  await post([
    await pair('2021-05-10', '64227', BANK, '50000000'),
    await pair('2027-03-10', BANK, '5113-05', '100000000'),
  ]);
  const { found, figures } = await said(2026);
  t.deepEqual(
    [found.years, found.balance],
    [[{ year: 2021, loss: '50000000.00' }], undefined]
  );
  t.equal(
    found.words.en,
    'Your books show a loss in earlier years: 2021 (50,000,000 đồng). This return takes none of it off. Before you pay, ask your accountant whether some of it can still be taken off ([C3a], appendix 03-2). What counts is the returns you filed for those years, not what the books show.'
  );
  t.ok(found.words.vi.includes('2021 (50.000.000 đồng)'), found.words.vi);
  t.notOk(/\{\w+\}/.test(JSON.stringify(found.words)), 'every place filled');
  t.equal(
    found.message,
    [found.words, ...found.rules].map((w: Any) => w.en).join(' '),
    'the agent reads all of it'
  );
  t.deepEqual(
    found.rules.map((w: Any) => w.en),
    [
      'The amount isn’t yours to choose. Each year with a profit has to take off all that its profit allows, for up to five years after the loss. The oldest loss usually goes first.',
      'Did you file a loss for 2021? This is the last return that can use it. What is left of it after that is gone.',
      'Did the return of a year after the loss show a profit, and take off less than it could? That part belongs to that year, not to this return. Ask your accountant about correcting that year’s return before you file this one.',
      IF_EXEMPT,
    ],
    'the last: a company can be exempt in its first three years'
  );
  for (const lang of ['en', 'vi', 'pl']) {
    const lines = found.rules.map((w: Any) => w[lang]);
    t.deepEqual(
      lines.map((w: string) => w.includes('2021')),
      [false, true, false, false],
      `${lang}: the oldest year of the five, once`
    );
    t.notOk(/\{\w+\}/.test(lines.join('')), `${lang}: every place filled`);
  }
  t.deepEqual(figures, before.figures, 'no figure changes');
  t.equal((await said(2027)).found, null, 'six years ago: too long');
});

test('a debit balance on 421 on 1 January, and the years beside it', async (t) => {
  await post([
    await pair('2024-05-10', '64227', BANK, '120000000'),
    await pair('2024-12-31', '4212', '64227', '120000000'),
  ]);
  const { found } = await said(2026);
  t.deepEqual(
    [found.balance, found.years],
    [
      { amount: '120000000.00', accounts: ['4212'], date: '2026-01-01' },
      [
        { year: 2021, loss: '50000000.00' },
        { year: 2024, loss: '120000000.00' },
      ],
    ],
    'the one of 2021 was never closed, so it isn’t on 421'
  );
  t.equal(
    found.words.en,
    'Your books show a loss from earlier years: 120,000,000 đồng on 4212 on 1 January. Losses before tax by year in the books: 2021 (50,000,000 đồng), 2024 (120,000,000 đồng). The amount on 4212 can already hold these losses, so don’t add it to them. This return takes none of it off. Before you pay, ask your accountant how much can still be taken off ([C3a], appendix 03-2). What counts is the returns you filed for those years, not these amounts.'
  );
  t.ok(found.words.pl.includes('na 4212 na 1 stycznia. '), found.words.pl);
  t.ok(found.words.vi.includes('vào ngày 01/01. '), found.words.vi);
  await post([await pair('2025-01-01', '4211', '4212', '120000000')]);
  t.deepEqual(
    (await said(2026)).found.balance.accounts,
    ['4211'],
    'moved to the years before: the same amount there'
  );
});

test('a larger profit since: no balance, and the years are named', async (t) => {
  await post([
    await pair('2025-04-10', BANK, '5113-05', '300000000'),
    await pair('2025-12-31', '5113-05', '4212', '300000000'),
    await pair('2025-12-31', '821', '3334', '400000000'),
  ]);
  const { found } = await said(2026);
  t.deepEqual(
    [found.balance, found.years],
    [
      undefined,
      [
        { year: 2021, loss: '50000000.00' },
        { year: 2024, loss: '120000000.00' },
      ],
    ],
    'closed or not; before tax, so 2025 is no loss'
  );
});

test('an exempt year is spoken of also when the year before is above the limit', async (t) => {
  await post([await pair('2025-06-10', BANK, '5113-05', '2000000000')]);
  const { found } = await said(2026);
  t.equal(found.rules.length, 4);
  t.ok(found.message.endsWith(IF_EXEMPT), found.message);
});

test('a loss this year: nothing to take off', async (t) => {
  await post([await pair('2026-09-10', '64227', BANK, '2000000000')]);
  const { found } = await said(2026);
  t.equal(found, null);
});

closeTestFyo(fyo, __filename);
