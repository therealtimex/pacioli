/**
 * The answer of create_allocation_schedule: the schedule as
 * get_allocation_schedules has it today, not at its end. Finding BS of
 * v0.4.65's customer check: on 20 December it said that all 12 months had
 * ended. One that starts after today is given as at that day.
 *
 * Synthetic (shared rule 9), each case in a company of its own.
 */
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { pinClock } from 'tests/pinClock';
import { approvalsPostingGate } from '../postingGate';
import { allocationCompany } from './allocationCompany';
import { Any } from './fa3Company';
import { returnsCompany } from './returnsCompany';

pinClock('2026-12-20T10:00:00+07:00');

const tokenBefore = process.env.PACIOLI_APPROVER_TOKEN;
let n = 0;
type Company = Awaited<ReturnType<typeof allocationCompany>>;
const inCompany = (
  title: string,
  now: string,
  run: (t: test.Test, c: Company) => Promise<void>
) =>
  test(title, async (t) => {
    pinClock(now);
    const fyo = getTestFyo({ postingGate: approvalsPostingGate });
    try {
      await run(t, await allocationCompany(fyo, `bs-${++n}`));
    } finally {
      await fyo.close();
    }
  });

/** 12,000,000 on 242 at a date, in 12 months; the tool's answer. */
const create = async (c: Company, date: string, opening?: string) => {
  const sourceName = await c.je(date, [
    { account: '242', debit: '12000000' },
    { account: '1121-07', credit: '12000000' },
  ]);
  return (await c.write('create_allocation_schedule', {
    code: 'INS-2026',
    kind: 'Prepaid Expense',
    ...(opening
      ? { openingDate: opening, total: '12000000' }
      : { sourceType: 'JournalEntry', sourceName }),
    balanceAccount: '242',
    targetAccount: '6422',
    months: 12,
  })) as Any;
};
/** The answer is what the list says as at the same day. */
const asListed = async (t: test.Test, c: Company, answer: Any) => {
  const { asOf, ...schedule } = answer;
  const { schedules } = await c.read('get_allocation_schedules', { asOf });
  t.deepEqual(schedules, [schedule], `the list as at ${String(asOf)}`);
};
const said = (a: Any) => [a?.asOf, a?.monthsEnded, a?.scheduledToDate];

inCompany(
  'a new schedule is answered as at today',
  '2026-12-20T10:00:00+07:00',
  async (t, c) => {
    const answer = await create(c, '2026-03-05');
    t.deepEqual(
      said(answer),
      ['2026-12-20', 9, '9000000.00'],
      'March to November, not 12 months'
    );
    t.deepEqual(
      [answer.monthly, answer.posted, answer.remaining],
      ['1000000.00', '0.00', '12000000.00']
    );
    await asListed(t, c, answer);
  }
);

inCompany(
  'today is the company’s day',
  '2026-11-30T20:00:00Z',
  async (t, c) => {
    const answer = await create(c, '2026-03-05');
    t.deepEqual(
      said(answer),
      ['2026-12-01', 9, '9000000.00'],
      '1 December in Vietnam: November has ended'
    );
  }
);

inCompany(
  'a source dated after today: as at its day',
  '2026-12-20T10:00:00+07:00',
  async (t, c) => {
    const answer = await create(c, '2026-12-28');
    t.deepEqual(said(answer), ['2026-12-28', 0, '0.00']);
    await asListed(t, c, answer);
  }
);

inCompany(
  'an opening after today: as at the opening',
  '2026-12-20T10:00:00+07:00',
  async (t, c) => {
    const answer = await create(c, '2026-12-05', '2026-12-31');
    t.deepEqual(said(answer), ['2026-12-31', 0, '0.00']);
    await asListed(t, c, answer);
  }
);

test('one that takes over after a return dated later: as at the return', async (t) => {
  pinClock('2026-12-20T10:00:00+07:00');
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const c = await returnsCompany(fyo, false);
  const bill = await c.invoice('2026-03-05', 6);
  await c.plan('OLD', bill, { total: '3000000' });
  await c.giveBack(bill, '2026-12-28', 2);
  const answer = await c.plan('NEW', bill, {
    total: '4000000',
    startMonth: '2026-12',
  });
  t.equal(answer?.asOf, '2026-12-28', 'the list has it from then');
  const { asOf, ...schedule } = answer;
  const { schedules } = await c.at(asOf);
  t.deepEqual(
    schedules.filter((s: Any) => s.schedule === 'NEW'),
    [schedule]
  );
  await fyo.close();
});

test('restore the token', (t) => {
  if (tokenBefore === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = tokenBefore;
  t.end();
});
