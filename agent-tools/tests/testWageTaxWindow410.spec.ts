/**
 * Issue 410: the list of 12 months begins in the middle of a quarter in two
 * months of three. What was withheld in that quarter before it counts too,
 * or the payment of the whole quarter pays a part of a later one.
 */
import test from 'tape';
import { taxCalendar } from '../finance/taxCalendar';
import { company, M, MONTHLY } from './carCompany381';
import { closeAll } from './vatCompany287';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type Books = Awaited<ReturnType<typeof company>>;

const monthOf = (i: number) =>
  `${2025 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
const lastDay = (month: string) =>
  new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0))
    .toISOString()
    .slice(0, 10);

async function queue(c: Books, key: string, asOf: string) {
  const got = JSON.parse(
    JSON.stringify(
      await taxCalendar(
        { fyo: c.fyo } as Any,
        { horizon: '13weeks', asOf } as Any
      )
    )
  );
  const open = got.obligations.filter(
    (o: Any) => o.id.startsWith(`${key}-`) && Number(o.unpaid)
  );
  return {
    open: open.map((o: Any) => [
      o.id.slice(key.length + 1),
      Number(o.unpaid) / M,
    ]),
    tie: got.ties.find((x: Any) => x.queue === key),
    overpaid: got.overpaid,
  };
}

test('410: wage tax paid by the quarter, seen on the last day of every month', async (t) => {
  const c = await company(MONTHLY);
  const quarterOf = (i: number) =>
    `${monthOf(i).slice(0, 4)}-Q${Math.floor((i % 12) / 3) + 1}`;
  for (let i = 0; i < 23; i++) {
    const month = monthOf(i);
    await c.entry(`${month}-25`, [
      ['6421', 100],
      ['3341', -95],
      ['3335', -5],
    ]);
    // Each quarter is paid in full on the 28th of the month after it.
    if (i >= 3 && i % 3 === 0)
      await c.entry(`${month}-28`, [
        ['3335', 15],
        ['1121', -15],
      ]);
  }
  for (let i = 11; i < 23; i++) {
    const { open, tie, overpaid } = await queue(
      c,
      'vn-pit',
      lastDay(monthOf(i))
    );
    t.deepEqual(
      open,
      [[quarterOf(i), 5 * ((i % 3) + 1)]],
      `${monthOf(i)}: this quarter so far, and nothing else`
    );
    t.ok(tie.ties, 'as the account says');
    t.deepEqual(overpaid, []);
  }
  await closeAll();
  t.end();
});

test('410: before and after each payment over the turn of the year', async (t) => {
  const c = await company(MONTHLY);
  for (let i = 0; i < 25; i++)
    await c.entry(`${monthOf(i)}-25`, [
      ['6421', 100],
      ['3341', -85],
      ['3335', -5],
      ['3383', -10],
    ]);
  const pay = (account: string, amount: number, day: string) =>
    c.entry(day, [
      [account, amount],
      ['1121', -amount],
    ]);
  for (const day of [
    '2025-04-28',
    '2025-07-28',
    '2025-10-28',
    '2026-01-28',
    '2026-04-28',
    '2026-07-28',
    '2026-11-02',
  ])
    await pay('3335', 15, day);
  for (let i = 0; i < 22; i++) await pay('3383', 10, lastDay(monthOf(i + 1)));
  const see = async (day: string) => [
    (await queue(c, 'vn-pit', day)).open,
    (await queue(c, 'vn-insurance', day)).open,
  ];
  const q = (x: string, amount: number) => [`2026-${x}`, amount];
  const jan = ['2027-Q1', 5];
  t.deepEqual(await see('2026-11-01'), [
    [q('Q3', 15), q('Q4', 5)],
    [q('10', 10)],
  ]);
  t.deepEqual(await see('2026-11-02'), [[q('Q4', 5)], [q('10', 10)]]);
  t.deepEqual(await see('2026-11-30'), [[q('Q4', 10)], [q('11', 10)]]);
  t.deepEqual(await see('2026-12-31'), [
    [q('Q4', 15)],
    [q('11', 10), q('12', 10)],
  ]);
  await pay('3383', 10, '2026-12-31');
  t.deepEqual(await see('2026-12-31'), [[q('Q4', 15)], [q('12', 10)]]);
  await pay('3383', 10, '2027-01-31');
  for (const day of ['2027-02-01', '2027-02-02'])
    t.deepEqual(
      await see(day),
      [[q('Q4', 15), jan], [['2027-01', 10]]],
      `${day}, not paid yet`
    );
  await pay('3335', 15, '2027-02-01');
  for (const day of ['2027-02-01', '2027-02-02'])
    t.deepEqual(await see(day), [[jan], [['2027-01', 10]]], `${day}, paid`);
  await closeAll();
  t.end();
});

test('410: insurance of a month booked late, over the first day of the list', async (t) => {
  const c = await company(MONTHLY);
  // By the payroll tool, whose call says the month it is for.
  const insurance = async (month: string, day: string) => {
    const doc = await c.entry(day, [
      ['6421', 100],
      ['3341', -90],
      ['3383', -10],
    ]);
    await c.fyo.db.insert('AgentToolCall', {
      name: `payroll-${month}`,
      tool: 'create_draft_vn_payroll_entry',
      status: 'completed',
      agentId: 'agent',
      reason: 'payroll',
      requestHash: month,
      request: JSON.stringify({ period: month }),
      response: '{}',
      referenceType: 'JournalEntry',
      referenceName: String(doc.name),
      attempts: 1,
      completedAt: new Date(`${day}T10:00:00Z`),
      created: new Date(`${day}T10:00:00Z`),
      modified: new Date(`${day}T10:00:00Z`),
      createdBy: 'Admin',
      modifiedBy: 'Admin',
    });
  };
  await insurance('2025-09', '2025-09-30');
  await c.entry('2025-10-20', [
    ['3383', 10],
    ['1121', -10],
  ]);
  await insurance('2025-10', '2025-11-03');
  await insurance('2025-11', '2025-11-30');
  const { open, tie } = await queue(c, 'vn-insurance', '2026-11-26');
  t.deepEqual(
    open,
    [
      ['2025-10', 10],
      ['2025-11', 10],
    ],
    'September is paid, October and November are not'
  );
  t.ok(tie.ties, 'as the account says');
  await closeAll();
  t.end();
});

test('close', async (t) => {
  await closeAll();
  t.end();
});
