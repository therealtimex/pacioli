/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
/**
 * Issue 287 (task wo1): a journal entry draft that puts VAT on 133 in a
 * company that can't deduct it says so, with the way out, run to the end.
 * (A bill puts that VAT in its cost: testVatInCostNote287.spec.ts.)
 *
 * - Who: tax groups 1 and 2, households, landlords. Not groups 3 and 4, a
 *   micro-enterprise with no group on the day, or a company on Circular 133.
 * - Display only: what the approval signs and what posts are as without it.
 *
 * Synthetic: names, tax codes and figures are made up (shared rule 9).
 */
import test from 'tape';
import { decideApproval } from '../approvals';
import { vatNotDeductedNote } from '../vatNotDeducted';
import {
  Any,
  Company,
  JE,
  TOKEN,
  closeAll,
  group,
  make,
  status,
} from './vatCompany287';

const VAT_ON_133 = [
  { account: '6422', debit: '1000000' },
  { account: '1331', debit: '100000' },
  { account: '1111', credit: '1100000' },
];
const IN_COST = [
  { account: '6422', debit: '1100000' },
  { account: '1111', credit: '1100000' },
];
const entry = (c: Company, lines: Any[], date = '2026-08-05') =>
  c.write('create_draft_journal_entry', { date, lines });
const approve = async (c: Company, name: string) => {
  const asked = await c.write('request_approval', { schemaName: JE, name });
  await decideApproval(
    c.fyo,
    asked.approval.id,
    {
      decision: 'approve',
      approverId: 'Chủ',
      approverKind: 'human',
      reason: 'ok',
    },
    TOKEN
  );
  return asked.approval;
};

let two: Company;

test('#287: who it speaks to, and what it says', async (t) => {
  two = await make('micro', group(2));
  const cases: [string, Company, Any][] = [
    ['group 2', two, ['micro', 2, true]],
    ['group 1', await make('micro', group(1)), ['micro', 1, false]],
    ['group 3', await make('micro', group(3)), null],
    ['group 4', await make('micro', group(4)), null],
    ['no group set', await make('micro'), null],
    [
      'household on income',
      await make('household', status('taxableIncome')),
      ['household', null, true],
    ],
    [
      'household on revenue',
      await make('household', status('revenuePercent')),
      ['household', null, false],
    ],
    [
      'household, status not recorded',
      await make('household'),
      ['household', null, false],
    ],
    ['landlord', await make('landlord'), ['landlord', null, false]],
    ['Circular 133', await make(null), null],
  ];
  for (const [label, c, expected] of cases) {
    const n = (await entry(c, VAT_ON_133)).vatNotDeducted;
    t.deepEqual(n ? [n.who, n.group, n.incomeTax] : null, expected, label);
    if (n) t.equal(n.amount, '100000.00', `${label}: the VAT on 133`);
  }
});

test('#287: the day is the entry’s date', async (t) => {
  const c = await make('micro', group(3));
  await c.set(group(2, '2026-10-01'));
  const at = async (date: string) =>
    (await entry(c, VAT_ON_133, date)).vatNotDeducted?.date ?? null;
  t.equal(await at('2026-09-30'), null, 'while it deducts');
  t.equal(await at('2026-10-01'), '2026-10-01', 'from the day it stops');
});

test('#287: by what an entry leaves on 133', async (t) => {
  const d = await entry(two, VAT_ON_133);
  t.ok(d.vatNotDeducted);
  const again = await entry(two, IN_COST);
  t.notOk(again.vatNotDeducted, 'the way out has nothing more to say');
  await two.post(JE, again.name);
  t.deepEqual(await two.balances('133', '642'), { 133: 0, 642: 1100000 });
  for (const [label, lines] of [
    [
      'moved between two accounts under 133',
      [
        { account: '1332', debit: '100000' },
        { account: '1331', credit: '100000' },
      ],
    ],
    [
      'the correction itself',
      [
        { account: '6422', debit: '100000' },
        { account: '1331', credit: '100000' },
      ],
    ],
    [
      'another receivable than 133',
      [
        { account: '1388', debit: '100000' },
        { account: '1111', credit: '100000' },
      ],
    ],
  ] as [string, Any[]][])
    t.notOk((await entry(two, lines)).vatNotDeducted, label);
  const opening = await two.doc(JE, d.name);
  opening.entryType = 'Opening Entry';
  t.equal(await vatNotDeductedNote(opening), null, 'an opening entry');
});

test('#287: a recurring entry names its template', async (t) => {
  await two.write('create_recurring_template', {
    name: 'Tiền thuê',
    documentType: JE,
    body: { lines: VAT_ON_133 },
    frequency: 'monthly',
    dayOfMonth: 5,
    startDate: '2026-08-05',
  });
  const [d] = (await two.write('draft_due_recurring', { asOf: '2026-08-05' }))
    .drafted;
  const n = await two.note(JE, d.name);
  t.equal(n?.template, 'Tiền thuê');
  t.equal(d.warning, n?.message, 'the run’s answer says it');
});

test('#287: the approval shows it and signs nothing of it; approved, it posts first', async (t) => {
  const c = await make('micro', group(2));
  const e = await entry(c, VAT_ON_133);
  const approval = await approve(c, e.name);
  t.equal(approval.vatNotDeducted?.amount, '100000.00', 'on the approval');
  t.notOk(
    JSON.stringify(approval.snapshot).includes('vatNotDeducted'),
    'not in what is approved'
  );
  t.ok(
    approval.vatNotDeducted?.message.includes('let it post, then request'),
    'an approved entry can only post first'
  );
  try {
    await c.write('discard_draft', { schemaName: JE, name: e.name });
    t.fail('an approved entry was discarded: the advice is out of date');
  } catch (err) {
    t.equal((err as Any).details?.draftCode, 'DRAFT_IN_APPROVAL');
  }
  await c.write('submit_document', { schemaName: JE, name: e.name });
  t.equal(await c.note(JE, e.name), null, 'nothing once posted');
  await c.post(JE, e.name, 'cancel');
  await c.post(JE, (await entry(c, IN_COST)).name);
  t.deepEqual(await c.balances('133', '642', '111'), {
    133: 0,
    642: 1100000,
    111: -1100000,
  });
  const w = await entry(c, VAT_ON_133, '2026-08-09');
  const asks = await c.write('request_batch_approval', {
    documents: [{ schemaName: JE, name: w.name }],
  });
  t.deepEqual(
    asks.batch.vatsNotDeducted?.map((x: Any) => [x.name, x.amount]),
    [[w.name, '100000.00']],
    'in a batch’s answer'
  );
});

test('close', closeAll);
