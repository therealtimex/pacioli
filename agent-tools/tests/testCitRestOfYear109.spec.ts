/**
 * issue 109 F (task vn11; the verifier's S2): what is still short of the 80%
 * when the rest of a year's tax is booked and paid in the next year's first
 * quarter, by hand figures: known once the owner saved it as that year's
 * `priorYearInQ1`, and no figure while the books can't tell. Synthetic data.
 */
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { setCitReturnChoices } from '../citReturnChoices';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-cit-rest-of-year-01';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const who = { agentId: 'rest-agent', reason: 'rest of the year test' };
const owner = {
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};
let seq = 0;
const k = (label: string) => `rest-${label}-${++seq}`;
const run = async (
  tool: string,
  input: Record<string, unknown>
): Promise<Any> => (await invokeAgentTool(fyo, tool, input)).result;

async function book(date: string, debit: string, credit: string, sum: string) {
  const je = await run('create_draft_journal_entry', {
    idempotencyKey: k('je'),
    ...who,
    date,
    lines: [
      { account: debit, debit: sum },
      { account: credit, credit: sum },
    ],
  });
  const name = (je.name ?? je.draft?.name) as string;
  const req = await run('request_batch_approval', {
    idempotencyKey: k('req'),
    ...who,
    documents: [{ schemaName: 'JournalEntry', name }],
  });
  await decideBatch(
    fyo,
    req.batch.id,
    { decision: 'approve', ...owner },
    APPROVER_TOKEN
  );
  await run('submit_batch', {
    idempotencyKey: k('sb'),
    ...who,
    batchId: req.batch.id,
  });
  return name;
}
const setAside = (date: string, sum: string) => book(date, '821', '3334', sum);
const pay = (date: string, sum: string) => book(date, '3334', '1121-02', sum);
const saveRest = (year: string, priorYearInQ1: string | null) =>
  setCitReturnChoices(fyo, { year, priorYearInQ1, ...owner } as Any);
const read = async (year: number, annualFinalised = '20000000') => {
  const r = await run('get_cit_quarters', { year, annualFinalised });
  const i = r.issues.find((x: Any) => x.code === 'CIT_PROVISIONAL_SHORT');
  const y = r.yearTotals;
  return {
    r,
    i,
    // by the day, after it, what is still short, what can't be named.
    seen: [y.paidByDeadline, y.paidLate, y.stillShort, i?.otherPaid ?? null],
  };
};

test('setup: approver token for this file', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

test('the verifier’s case: 14m set aside, 12m in time, 2m late, the last 6m in March', async (t) => {
  await setAside('2026-09-30', '7000000');
  await setAside('2026-12-31', '7000000');
  await pay('2026-10-30', '7000000');
  await pay('2027-01-29', '5000000');
  await pay('2027-02-10', '2000000');
  const a = await read(2026);
  t.deepEqual(
    a.seen,
    ['12000000.00', '2000000.00', '2000000.00', null],
    'nothing else was paid: 2m of the 16m is still short, for certain'
  );
  t.match(a.i.message, /leaves 2000000\.00 of it short/);

  await setAside('2027-03-20', '6000000');
  const last = await pay('2027-03-25', '6000000');
  const b = await read(2026);
  t.deepEqual(
    b.seen,
    ['12000000.00', '2000000.00', null, '6000000.00'],
    'all 20m is paid: no figure is said to be short'
  );
  t.notOk(/leaves/.test(b.i.message), 'nor in words');
  t.match(b.i.message, /Another 6000000\.00 was paid on 3334 in 2027/);
  t.match(
    b.i.message,
    /Since then 2000000\.00 was paid for what was set aside/
  );
  t.equal(b.r.yearTotals.restOfYear, null, 'nothing saved for 2027');

  await saveRest('2027', '6000000');
  const c = await read(2026);
  t.deepEqual(
    c.seen,
    ['12000000.00', '8000000.00', '0.00', null],
    'saved as an earlier year’s: the March payment counts, nothing is short'
  );
  t.match(c.i.message, /nothing is still short; interest may have run/);
  t.deepEqual(c.r.yearTotals.restOfYear, {
    amount: '6000000.00',
    paidByDeadline: '0.00',
    paidLate: '6000000.00',
  });
  t.deepEqual(
    c.r.ledger.payments
      .filter((p: Any) => p.name === last)
      .map((p: Any) => [p.settles, p.late]),
    [[{ restOfYear: '6000000.00' }, true]],
    'and is listed, with what it settles'
  );
  t.equal(c.i.shortfall, '4000000.00', 'short by 4m on the day, as before');
  t.equal(
    c.r.yearTotals.provisionalPaid,
    '14000000.00',
    'the quarters’ own total doesn’t move'
  );

  await saveRest('2027', '1000000');
  t.deepEqual(
    (await read(2026)).seen,
    ['12000000.00', '3000000.00', '1000000.00', null],
    'only 1m of it was for 2026: 1m is still short'
  );
  await saveRest('2027', '0');
  t.deepEqual(
    (await read(2026)).seen,
    ['12000000.00', '2000000.00', '2000000.00', null],
    'none of it, as the owner says'
  );
  await saveRest('2027', '6000000');
});

test('the lead’s pin: the new year’s own first quarter isn’t counted for the old year', async (t) => {
  // 2027's own Q1 tax, beside the 6m for 2026: 5m, paid in time in April.
  await setAside('2027-03-31', '5000000');
  const own = await pay('2027-04-20', '5000000');
  const a = await read(2026);
  t.deepEqual(
    a.seen,
    ['12000000.00', '8000000.00', '0.00', null],
    '2026 is as it was: 6m of the rest, not 11m'
  );
  t.notOk(
    a.r.ledger.payments.some((p: Any) => p.name === own),
    'the April payment isn’t listed for 2026'
  );
  const next = await run('get_cit_quarters', { year: 2027 });
  t.deepEqual(
    [next.priorYearInQ1.paid, next.quarters[0].paid],
    ['6000000.00', '5000000.00'],
    'it is 2027’s'
  );
  // Nothing saved: the same payments are named, and none is counted.
  await saveRest('2027', null);
  t.deepEqual((await read(2026)).seen, [
    '12000000.00',
    '2000000.00',
    null,
    '11000000.00',
  ]);
  // The owner says 2027's Q1 is all its own: 2m is still short for 2026.
  await saveRest('2027', '0');
  t.deepEqual((await read(2026)).seen, [
    '12000000.00',
    '2000000.00',
    '2000000.00',
    null,
  ]);
  await saveRest('2027', '6000000');
});

test('nothing late on the fourth quarter: 12m in time, 8m booked and paid in March', async (t) => {
  await setAside('2028-12-31', '12000000');
  await pay('2029-01-30', '12000000');
  await setAside('2029-03-20', '8000000');
  await pay('2029-03-25', '8000000');
  const a = await read(2028);
  t.deepEqual(a.seen, ['12000000.00', '0.00', null, '8000000.00']);
  t.match(a.i.message, /Another 8000000\.00 was paid/, 'the payment is named');
  await saveRest('2029', '8000000');
  t.deepEqual((await read(2028)).seen, [
    '12000000.00',
    '8000000.00',
    '0.00',
    null,
  ]);
});

test('the rest paid by the last day counts as in time; an older debt paid late doesn’t count as this year’s', async (t) => {
  await setAside('2030-12-31', '12000000');
  await pay('2031-01-30', '15000000');
  await setAside('2031-03-20', '8000000');
  await saveRest('2031', '8000000');
  const a = await read(2030);
  t.deepEqual(
    a.seen,
    ['15000000.00', '0.00', '1000000.00', null],
    '3m of the rest was paid on 30 January: 1m of the 16m is short'
  );
  // 2031 opens with nothing; 5m of 2030's rest is still owed at its end.
  await pay('2032-03-10', '6000000');
  await setAside('2031-12-31', '4000000');
  const b = await run('get_cit_quarters', {
    year: 2032,
    annualFinalised: '20000000',
  });
  t.deepEqual(
    [b.openingOwed.amount, b.openingOwed.paid],
    ['9000000.00', '6000000.00'],
    '2032 opens owing 9m'
  );
  await setAside('2032-12-31', '2000000');
  await pay('2033-03-10', '4000000');
  t.deepEqual(
    (await read(2032)).seen,
    ['0.00', '1000000.00', '15000000.00', null],
    '3m of the late 4m is the older debt: only 1m is for 2032'
  );
});

test('paid ahead in the year: the rest is owed less that, not counted twice', async (t) => {
  await pay('2033-06-01', '1000000'); // the last of the older debt
  await setAside('2034-12-30', '10000000');
  const ahead = await pay('2034-12-31', '14000000'); // 4m ahead
  await setAside('2035-03-20', '6000000');
  await pay('2035-03-25', '6000000'); // 2m of it is 2034's, 4m too much
  await saveRest('2035', '6000000');
  const a = await read(2034);
  t.deepEqual(a.seen, ['14000000.00', '2000000.00', '0.00', null]);
  t.deepEqual(
    a.r.ledger.payments
      .filter((p: Any) => p.name === ahead)
      .map((p: Any) => p.settles),
    [{ Q4: '10000000.00', ahead: '4000000.00' }],
    'money paid ahead in the year isn’t named as the rest of it'
  );
});

test('the year’s own tax paid late in full: nothing is short, whatever the next year pays', async (t) => {
  await setAside('2036-12-30', '4000000'); // uses up what was paid ahead
  await setAside('2037-12-31', '20000000');
  await pay('2038-02-20', '20000000');
  await setAside('2038-03-31', '5000000');
  await pay('2038-04-20', '5000000');
  const a = await read(2037);
  t.deepEqual(a.seen, ['0.00', '20000000.00', '0.00', null]);
  t.match(a.i.message, /nothing is still short; interest may have run/);
});

test('a household business gets no date from this decree', async (t) => {
  const due = async () => [
    // Issue 287: not given to a household, so no date either.
    (
      await run('get_vat_return', { period: '2026-Q4' }).catch((e) => {
        if (e.details?.reason !== 'VAT_RETURN_NOT_BY_DEDUCTION') throw e;
        return {} as Awaited<ReturnType<typeof run>>;
      })
    ).deadline?.dueOn ?? null,
    (
      await run('get_pit_return', {
        period: '2026-Q4',
        runs: [
          {
            period: '2026-10',
            payrollDate: '2026-10-31',
            region: 'I',
            employees: [{ code: 'NV001', grossPay: '40000000', dependants: 0 }],
          },
        ],
      })
    ).deadline?.dueOn ?? null,
  ];
  t.deepEqual(await due(), ['2027-02-01', '2027-02-01'], 'a company does');
  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  const was = (settings.get('organizationType') as string) ?? null;
  const become = async (type: string | null) => {
    await settings.set('organizationType', type);
    await settings.sync();
  };
  await become('household');
  t.deepEqual(await due(), [null, null], 'Art. 10(9): Decree 68/2026 instead');
  await become(was);
});

test('cleanup', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});

closeTestFyo(fyo, __filename);
