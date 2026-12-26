/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 319: the schedules of a bill on an account for costs paid in advance:
 * its months' approvals, closed months, and never more than the bill.
 * Synthetic (shared rule 9).
 */
import test from 'tape';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { getApprovalTool } from '../tools/approvals';
import { allocationSchedules } from 'models/allocations/allocations';
import {
  Any,
  closeAll,
  Company,
  JE,
  LINE,
  make,
  PI,
  TOKEN,
} from './vatCompany287';

const lock = async (c: Company, lockDate: string) => {
  const r = (await handleApprovalsRequest(
    {
      method: 'POST',
      id: 'period-lock',
      query: {},
      body: {
        lockDate,
        approverId: 'Chủ',
        approverKind: 'human',
        reason: 'closed',
      },
      headers: { authorization: `Bearer ${TOKEN}` },
    } as Any,
    { getFyo: () => c.fyo } as Any
  )) as Any;
  if (r.status !== 200) throw new Error(JSON.stringify(r));
};
/** A posted bill of 12 million on 242. */
const posted = async (c: Company, date: string, rate = '12000000') => {
  const { name } = await c.bill({
    date,
    items: [{ ...LINE, rate, account: '242' }],
  });
  await c.post(PI, name);
  return name as string;
};
const spread = (c: Company, code: string, sourceName: string, more: Any = {}) =>
  c.write('create_allocation_schedule', {
    code,
    kind: 'Prepaid Expense',
    sourceType: PI,
    sourceName,
    balanceAccount: '242',
    targetAccount: '6422',
    months: 12,
    ...more,
  });
const draft = (c: Company, month: string) =>
  c.write('create_draft_allocations', { month });
const amounts = (out: Any) => out.lines.map((l: Any) => Number(l.amount));
const monthsOf = async (c: Company, name: string) => {
  const asked = await c.write('request_approval', { schemaName: JE, name });
  const approval = await c.read('get_approval', { id: asked.approval.id });
  return approval.allocationMonths as Any[];
};
const refusal = (p: Promise<Any>) =>
  p.then(
    () => null,
    (e: Any) => e
  );

test('319: each month’s approval says what it spreads, and who approved the bill', async (t) => {
  const c = await make('tt133');
  const bill = await posted(c, '2026-01-05');
  await spread(c, 'S1', bill);
  const jan = await draft(c, '2026-01');
  t.deepEqual(amounts(jan), [1000000]);
  const [one] = await monthsOf(c, jan.journalEntry.name);
  t.equal(
    one.words.en,
    `This entry posts 1,000,000 to ${c.acc(
      '6422'
    )} for month 1 of 12; the schedule's total is 12,000,000. It spreads ${bill}, which put 12,000,000 on ${c.acc(
      '242'
    )}.`
  );
  t.match(
    one.words.vi,
    /^Bút toán này ghi 1\.000\.000 vào .* cho tháng thứ 1 trong 12 tháng; tổng số của lịch phân bổ là 12\.000\.000\./
  );
  t.match(
    one.words.pl,
    /^Ten zapis księguje 1.000.000 na konto .* za miesiąc 1 z 12; suma/
  );
  t.deepEqual(
    [one.sourceApproval.approverId, one.sourceApproval.requestReason],
    ['Chủ', 'test'],
    'the bill’s approval'
  );
  t.notOk(one.earlierYear || one.above);
  await c.post(JE, jan.journalEntry.name);

  const apr = await draft(c, '2026-04');
  t.deepEqual(amounts(apr), [3000000], 'three months at once');
  const [three] = await monthsOf(c, apr.journalEntry.name);
  t.match(
    three.words.en,
    /^This entry posts 3,000,000 to .* for months 2 to 4 of 12 \(/,
    three.words.en
  );
  t.equal(
    (await allocationSchedules(c.fyo))[0].months,
    12,
    'nothing about the schedule was changed'
  );
});

test('319: schedules never spread more than their bill', async (t) => {
  const c = await make('tt133');
  const bill = await posted(c, '2026-01-05');
  await spread(c, 'S1', bill, { total: '10000000', months: 10 });
  const [part] = await monthsOf(
    c,
    (
      await draft(c, '2026-01')
    ).journalEntry.name
  );
  t.match(
    part.words.en,
    /, which put 12,000,000 on .*; its schedules cover 10,000,000 of that\.$/
  );
  t.match(
    String((await refusal(spread(c, 'S2', bill)))?.message),
    /is required: S1 already spreads some/
  );
  t.match(
    String(
      (await refusal(spread(c, 'S2', bill, { total: '2000001' })))?.message
    ),
    /more than is left/
  );
  await spread(c, 'S2', bill, { total: '2000000', months: 2 });
  t.match(
    String((await refusal(spread(c, 'S3', bill, { total: '1' })))?.message),
    /nothing left to spread after S1, S2/
  );
  let states = await c.read('get_allocation_schedules', { asOf: '2026-01-31' });
  t.notOk(states.aboveSource || states.billsWithoutSchedule);

  // An older version let this in: both draft on, and it is said.
  await c.fyo.doc
    .getNewDoc('AllocationSchedule', {
      name: 'OLD',
      kind: 'Prepaid Expense',
      sourceType: PI,
      sourceName: bill,
      total: c.fyo.pesa(4000000),
      startMonth: '2026-02',
      months: 4,
      balanceAccount: c.acc('242'),
      targetAccount: c.acc('6422'),
    } as Any)
    .sync();
  states = await c.read('get_allocation_schedules', { asOf: '2026-02-28' });
  t.deepEqual(
    states.aboveSource.map((x: Any) => [
      x.schedules,
      Number(x.has),
      Number(x.spread),
      Number(x.above),
    ]),
    [[['OLD', 'S1', 'S2'], 12000000, 16000000, 4000000]]
  );
  const feb = await draft(c, '2026-02');
  const old = (await monthsOf(c, feb.journalEntry.name)).find(
    (m) => m.schedule === 'OLD'
  );
  t.ok(old.above);
  t.ok(
    old.words.en.endsWith(
      `With S1, S2, 16,000,000 are spread from ${bill}, which has 12,000,000 on ${c.acc(
        '242'
      )}.`
    ),
    old.words.en
  );
});

test('319: closed months of an earlier year need the accountant’s answer', async (t) => {
  const c = await make('tt133');
  const bill = await posted(c, '2025-10-05');
  await lock(c, '2025-12-31');
  const no = await refusal(spread(c, 'S1', bill));
  t.equal(no?.details?.reason, 'EARLIER_YEAR_CLOSED', String(no?.message));
  t.match(no.message, /^3,000,000 of this belongs to 2025, which is closed/);
  t.equal(
    await refusal(
      spread(c, 'LATER', bill, { startMonth: '2026-01', total: '1' })
    ),
    null,
    'from an open month on: nothing asked'
  );
  await spread(c, 'S1', bill, { total: '11999988', earlierYear: 'thisYear' });

  const dec = await draft(c, '2025-12');
  t.equal(dec.journalEntry, null, 'nothing into a closed month');
  t.equal(dec.closed.takenBy, '2026-01');
  t.match(dec.closed.words.en, /The draft for 2026-01 takes/);
  const jan = await draft(c, '2026-01');
  const s1 = (await monthsOf(c, jan.journalEntry.name)).find(
    (m) => m.schedule === 'S1'
  );
  t.equal(Number(s1.amount), 3999996, 'October to January');
  t.equal(
    s1.earlierYear.en,
    '2,999,997 of this belongs to 2025, which is closed. Ask your accountant before you approve.'
  );
  await c.post(JE, jan.journalEntry.name);
  const feb = (await monthsOf(
    c,
    (
      await draft(c, '2026-02')
    ).journalEntry.name
  )) as Any[];
  t.notOk(
    feb.some((m) => m.earlierYear),
    'February has nothing of 2025'
  );
});

/** The accountant's entry: an earlier year's part goes to its profit. */
const toEarlierProfit = async (c: Company, amount: string) => {
  const { name } = await c.write('create_draft_journal_entry', {
    date: '2026-01-10',
    userRemark: 'earlier year',
    lines: [
      { account: '4211', debit: amount },
      { account: '242', credit: amount },
    ],
  });
  await c.post(JE, name as string);
};
const month = async (c: Company, m: string) => {
  const d = await draft(c, m);
  if (d.journalEntry) await c.post(JE, d.journalEntry.name);
  return d;
};

for (const date of ['2025-10-05', '2026-01-05'])
  test(`319: the rest after the accountant, a bill of ${date}`, async (t) => {
    const c = await make('tt133');
    const bill = await posted(c, date);
    await lock(c, '2025-12-31');
    const no = await refusal(spread(c, 'S1', bill, { startMonth: '2025-10' }));
    t.equal(no?.details?.reason, 'EARLIER_YEAR_CLOSED', String(no?.message));
    t.match(
      String(no.message),
      /with the same source: total 9000000\.00, months 9, startMonth 2026-01\.$/
    );
    await toEarlierProfit(c, '3000000');
    await spread(c, 'S1', bill, no.details.rest);
    const jan = await draft(c, '2026-01');
    t.deepEqual(amounts(jan), [1000000]);
    const [one] = await monthsOf(c, jan.journalEntry.name);
    t.match(one.words.en, /; its schedules cover 9,000,000 of that\.$/);
    t.notOk(one.earlierYear || one.above);
    await c.post(JE, jan.journalEntry.name);
    let now = await c.read('get_allocation_schedules', { asOf: '2026-01-31' });
    t.ok(now.ties && !now.billsWithoutSchedule, 'January agrees');
    for (const m of ['2026-05', '2026-09']) await month(c, m);
    now = await c.read('get_allocation_schedules', { asOf: '2026-09-30' });
    t.ok(now.ties, 'and September');
    t.equal(Number(now.ledger[0].ledger), 0, '242 ends at 0');
  });

for (const closed of [null, '2025-11-30'])
  test(`319: January first, 2025 ${
    closed ? 'closed to November' : 'open'
  }`, async (t) => {
    const c = await make('tt133');
    const bill = await posted(c, '2025-10-05');
    if (closed) await lock(c, closed);
    await spread(c, 'S1', bill);
    const jan = await draft(c, '2026-01');
    t.deepEqual(amounts(jan), [4000000]);
    const words = {
      en: '3,000,000 of this belongs to 2025, which is still open. Discard this draft, and draft 2025-12 first.',
      vi: 'Trong đó 3.000.000 thuộc năm 2025 chưa khóa sổ. Hãy bỏ bản nháp này và lập phân bổ cho tháng 12/2025 trước.',
    };
    const told = jan.lines[0].earlierYear;
    t.deepEqual(
      [Number(told.amount), told.yearEnd, told.words.en, told.words.vi],
      [3000000, '2025-12-31', words.en, words.vi],
      'the draft says it'
    );
    await c.write('discard_draft', {
      schemaName: JE,
      name: jan.journalEntry.name,
    });
    const again = await draft(c, '2026-01');
    const [m] = await monthsOf(c, again.journalEntry.name);
    t.equal(
      m.earlierYear.en,
      '3,000,000 of this belongs to 2025, which is still open. Reject this request, and ask your agent to discard the draft and draft 2025-12 first.',
      'and the approval, with what the approver can do'
    );
    // The way it names, to its end.
    const [asked] = (await c.fyo.db.getAllRaw('AgentApproval', {
      fields: ['name'],
      filters: { referenceName: again.journalEntry.name },
    })) as Any[];
    await decideApproval(
      c.fyo,
      asked.name,
      {
        decision: 'reject',
        approverId: 'Chủ',
        approverKind: 'human',
        reason: 'December first',
      },
      TOKEN
    );
    await c.write('discard_draft', {
      schemaName: JE,
      name: again.journalEntry.name,
    });
    t.deepEqual(amounts(await month(c, '2025-12')), [3000000]);
    t.deepEqual(amounts(await month(c, '2026-01')), [1000000]);
  });

test('319: December first, then January: nothing to say', async (t) => {
  const c = await make('tt133');
  await spread(c, 'S1', await posted(c, '2025-10-05'));
  t.deepEqual(amounts(await month(c, '2025-12')), [3000000]);
  const jan = await draft(c, '2026-01');
  t.deepEqual(amounts(jan), [1000000]);
  t.notOk(jan.lines[0].earlierYear);
});

test('319: a month before the bill waits for the bill’s month', async (t) => {
  const c = await make('tt133');
  const bill = await posted(c, '2026-03-05');
  await spread(c, 'S1', bill, { startMonth: '2026-01' });
  const jan = await draft(c, '2026-01');
  t.equal(jan.journalEntry, null, '242 has nothing yet');
  t.equal(jan.beforeSource[0].takenBy, '2026-03');
  t.equal(
    jan.beforeSource[0].words.en,
    `Nothing is drafted for S1 for 2026-01: ${bill} is dated 2026-03-05. The draft for 2026-03 takes it.`
  );
  const mar = await month(c, '2026-03');
  t.deepEqual(amounts(mar), [3000000]);
  t.notOk(mar.beforeSource || mar.lines[0].earlierYear);
  const now = await c.read('get_allocation_schedules', { asOf: '2026-03-31' });
  t.ok(now.ties);
});

test('319: months of an open year before the bill are asked about', async (t) => {
  const c = await make('tt133');
  const bill = await posted(c, '2026-01-05');
  const no = await refusal(spread(c, 'S1', bill, { startMonth: '2025-10' }));
  t.equal(no?.details?.reason, 'EARLIER_YEAR_BEFORE_SOURCE');
  t.ok(
    String(no.message).startsWith(
      `3,000,000 of this belongs to 2025, before ${bill} (2026-01-05). Ask the Human, who asks the accountant: it may have to be booked in 2025 as an accrued cost (335 in Vietnam).`
    ),
    no.message
  );
  t.ok(
    String(no.message).includes(
      `If not, the accountant books it in 2025 (debit the cost, credit 335 in Vietnam) and takes it off again in 2026-01, ${bill}'s month (debit 335, credit 242).`
    ),
    no.message
  );
  t.deepEqual(no.details.rest, {
    total: '9000000.00',
    months: 9,
    startMonth: '2026-01',
  });
  // The accountant's way, to its end.
  const o = await make('tt133');
  const its = await posted(o, '2026-01-05');
  const entry = async (date: string, debit: string, credit: string) => {
    const { name } = await o.write('create_draft_journal_entry', {
      date,
      userRemark: 'accrued',
      lines: [
        { account: debit, debit: '3000000' },
        { account: credit, credit: '3000000' },
      ],
    });
    await o.post(JE, name as string);
  };
  await entry('2025-12-31', '6422', '335');
  await entry('2026-01-31', '335', '242');
  await spread(o, 'R', its, no.details.rest);
  t.deepEqual(amounts(await month(o, '2026-01')), [1000000]);
  const now = await o.read('get_allocation_schedules', { asOf: '2026-01-31' });
  t.ok(now.ties && Number(now.ledger[0].ledger) === 8000000, 'and it agrees');

  const all = await refusal(
    spread(c, 'S1', bill, { startMonth: '2025-10', months: 3 })
  );
  t.notOk(all.details.rest || /schedule for the rest/.test(all.message));

  await spread(c, 'S1', bill, {
    startMonth: '2025-10',
    earlierYear: 'thisYear',
  });
  t.equal((await draft(c, '2025-12')).journalEntry, null, 'not into 2025');
  const jan = await draft(c, '2026-01');
  t.deepEqual(amounts(jan), [4000000]);
  t.equal(
    jan.lines[0].earlierYear.words.en,
    `3,000,000 of this belongs to 2025, before ${bill}. Ask your accountant before you approve.`
  );
});

test('319: an opening says what it is part of', async (t) => {
  const c = await make('tt133');
  const bill = await posted(c, '2026-01-05');
  await month(c, '2026-01');
  await spread(c, 'S1', bill, {
    openingDate: '2026-01-31',
    total: '11000000',
    months: 11,
    startMonth: '2026-02',
  });
  const [one] = await monthsOf(
    c,
    (
      await draft(c, '2026-02')
    ).journalEntry.name
  );
  t.ok(
    one.words.en.endsWith(
      `It spreads 11,000,000 of what was on ${c.acc(
        '242'
      )} on 2026-01-31, from ${bill}.`
    ),
    one.words.en
  );
});

test('319: closed months of the same year are caught up without asking', async (t) => {
  const c = await make('tt133');
  const bill = await posted(c, '2026-01-05');
  await lock(c, '2026-03-31');
  await spread(c, 'S1', bill);
  t.equal((await draft(c, '2026-03')).closed.takenBy, '2026-04');
  t.deepEqual(amounts(await draft(c, '2026-04')), [4000000]);
});

for (const first of ['draft', 'lock'] as const)
  test(`319: a draft in a month that is closed (${first} first)`, async (t) => {
    const c = await make('tt133');
    const bill = await posted(c, '2025-10-05');
    if (first === 'lock') {
      await lock(c, '2025-12-31');
      await spread(c, 'S1', bill, { earlierYear: 'thisYear' });
      t.equal((await draft(c, '2025-12')).journalEntry, null);
      t.deepEqual(amounts(await draft(c, '2026-01')), [4000000]);
      return;
    }
    await spread(c, 'S1', bill);
    const dec = await draft(c, '2025-12');
    t.deepEqual(amounts(dec), [3000000]);
    await lock(c, '2025-12-31');
    const jan = await draft(c, '2026-01');
    t.deepEqual(amounts(jan), [1000000]);
    const [held] = jan.draftsInClosedMonths;
    t.deepEqual(
      [held.name, Number(held.amount), held.schedules],
      [dec.journalEntry.name, 3000000, ['S1']]
    );
    t.match(held.words.en, /Discard it, and the draft of 2026-01/);
    for (const x of [held.name, jan.journalEntry.name])
      await c.write('discard_draft', { schemaName: JE, name: x });
    const again = await draft(c, '2026-01');
    t.deepEqual(amounts(again), [4000000], 'as the words say');
    t.notOk(again.draftsInClosedMonths);
  });

test('319: a bill on 242 that no schedule spreads is named', async (t) => {
  const c = await make('tt133');
  const old = await posted(c, '2026-01-05');
  const states = async (asOf: string) =>
    c.read('get_allocation_schedules', { asOf });
  const named = async (asOf: string) =>
    ((await states(asOf)).billsWithoutSchedule ?? []).map((b: Any) => b.name);
  t.deepEqual(await named('2026-01-31'), [old]);
  t.deepEqual(await named('2025-12-31'), [], 'not before its date');
  // Spread by hand, all of it: the account explains nothing more.
  const entry = await c.write('create_draft_journal_entry', {
    date: '2026-02-28',
    lines: [
      { account: '6422', debit: '12000000' },
      { account: '242', credit: '12000000' },
    ],
  });
  await c.post(JE, entry.name);
  t.deepEqual(await named('2026-02-28'), []);
  const bill = await posted(c, '2026-03-05');
  t.deepEqual(await named('2026-03-31'), [bill], 'only the later one');
  const check = await c.read('get_period_close_check', {
    fromDate: '2026-03-01',
    toDate: '2026-03-31',
  });
  t.deepEqual(
    check.billsWithoutSchedule.map((b: Any) => b.name),
    [bill],
    'month end has it'
  );
  await spread(c, 'S1', bill);
  t.deepEqual(await named('2026-03-31'), []);
});

test('319: get_approval names what it reads for them', (t) => {
  for (const field of [
    'prepaidLines',
    'allocationMonths',
    'earlierYear',
    'sourceApproval',
  ])
    t.ok(getApprovalTool.description.includes(`\`${field}\``), field);
  t.end();
});

test('close', closeAll);
