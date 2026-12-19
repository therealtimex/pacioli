/**
 * Issue 237 round 2 (verifier r2 S3-1): a call attached to another record
 * that shares an entry's name never decides the entry's origin.
 *
 * A Vietnamese company keeping USD books (#128). Two journal entries
 * written outside the tools (origin unknown), identical. set_vnd_rates logs
 * its call as referenceType VndRate with referenceName the entry it rates:
 * the rated entry keeps its unknown origin and its UNSUPPORTED_MANUAL_JE
 * finding, as the other does.
 *
 * Synthetic names and amounts only (rule 9).
 */
import type { DocValueMap } from 'fyo/core/types';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { invokeAgentTool } from '../invoke';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026, currency: 'USD' });
const posted = async (date: string) => {
  const doc = fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: parseCalendarDate(date),
    accounts: [
      { account: accountName('642290'), debit: fyo.pesa(250) },
      { account: accountName('3388-05'), credit: fyo.pesa(250) },
    ],
  } as DocValueMap);
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  return doc.name as string;
};
const log = async () =>
  (
    await invokeAgentTool(fyo, 'get_control_findings', {
      fromDate: '2026-05-01',
      toDate: '2026-05-31',
    })
  ).result as Any;
const read = (l: Any) => ({
  classes: l.population.journalEntries.classes.filter((c: Any) => c.count),
  findings: l.findings
    .filter((f: Any) => f.rule === 'UNSUPPORTED_MANUAL_JE')
    .map((f: Any) => [f.subject[0].name, f.facts.origin]),
});

test('set_vnd_rates on an entry written outside the tools: it stays unknown, and a finding', async (t) => {
  const a = await posted('2026-05-12');
  const b = await posted('2026-05-13');
  const before = read(await log());
  t.deepEqual(
    before,
    {
      classes: [{ class: 'unknown', count: 2 }],
      findings: [
        [a, 'unknown'],
        [b, 'unknown'],
      ],
    },
    'before: both unknown, both findings'
  );
  await invokeAgentTool(fyo, 'set_vnd_rates', {
    idempotencyKey: 't237-vnd-rate-1',
    agentId: 't237-agent',
    reason: 'the bank rate on the day',
    rates: [
      {
        referenceType: 'JournalEntry',
        referenceName: b,
        rate: '25000',
        source: 'Sample bank, on the day',
      },
    ],
  });
  const calls = (await fyo.db.getAllRaw('AgentToolCall', {
    fields: ['referenceType', 'referenceName'],
    filters: { tool: 'set_vnd_rates' },
  })) as Any[];
  t.deepEqual(
    calls.map((c) => [c.referenceType, c.referenceName]),
    [['VndRate', b]],
    'the rate call is logged under VndRate with the entry’s name'
  );
  t.deepEqual(read(await log()), before, 'after: the same');
  t.end();
});

closeTestFyo(fyo, __filename);
