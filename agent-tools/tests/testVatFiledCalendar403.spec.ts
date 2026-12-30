/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 403: the tax calendar goes by the returns that the owner recorded as
 * filed: what a month owes, the credit into the next one, and the tie to the
 * ledger. Synthetic companies, amounts in million đồng.
 */
import test from 'tape';
import { taxCalendar } from '../finance/taxCalendar';
import { closeAll, Any } from './vatCompany287';
import { company, MONTHLY } from './carCompany381';
import { knexOf } from './dbFailures';
import { Company, customs, file, pay, save } from './vatFiled403';

const M = 1e6;
const read = async (c: Company, asOf: string) => {
  const got = JSON.parse(
    JSON.stringify(
      await taxCalendar(
        { fyo: c.fyo } as Any,
        { horizon: '13weeks', asOf } as Any
      )
    )
  );
  const item = (period: string) =>
    [...got.obligations, ...got.credits].find(
      (o: Any) => o.id === `vn-vat-${period}`
    );
  const tie = got.ties.find((x: Any) => x.queue === 'vn-vat');
  return {
    got,
    item,
    tie,
    due: (...periods: string[]) =>
      periods.map((p) => Number(item(p)?.amount ?? 0) / M),
  };
};

test('403: a month owes what was filed, with or without the VAT', async (t) => {
  for (const [v40, v24a, sep, left] of [
    [17, 33, 20, false],
    [50, 0, 20, true],
  ] as [number, number, number, boolean][]) {
    const c = await company(MONTHLY);
    await c.sell(50, '2026-08-05');
    await customs(c, '2026-08-10', 33);
    await c.sell(20, '2026-09-05');
    let r = await read(c, '2026-10-05');
    t.ok(r.item('2026-08').importVat, 'no record: more than one amount');
    t.ok(r.tie.ties);
    const x = await file(c, '2026-08', { '40': v40, '43': 0, '24a': v24a });
    t.equal(x.status, 200, String(x.payload.error ?? ''));
    r = await read(c, '2026-10-05');
    const aug = r.item('2026-08');
    t.deepEqual(r.due('2026-08', '2026-09'), [v40, sep], `${v40} filed`);
    t.equal(aug.method, 'filedReturn');
    t.equal(aug.importVat, undefined, 'one amount');
    t.equal(
      !!r.item('2026-09').importVat,
      left,
      'what no return has can still lower the next one'
    );
    t.ok(r.tie.ties, `ties: ${JSON.stringify(r.tie)}`);
    await pay(c, '2026-09-18', v40);
    r = await read(c, '2026-10-05');
    t.equal(Number(r.item('2026-08')?.unpaid ?? 0), 0, 'paid');
    t.ok(r.tie.ties, `ties: ${JSON.stringify(r.tie)}`);
    await closeAll();
  }
  t.end();
});

test('403: the credit goes on as filed, through months without a record', async (t) => {
  const c = await company(MONTHLY);
  await c.buy([[500, 1, '6422']], '2026-07-05');
  await c.sell(10, '2026-08-05');
  await c.sell(60, '2026-09-05');
  let r = await read(c, '2026-10-05');
  t.deepEqual(r.due('2026-07', '2026-08', '2026-09'), [-50, -40, 20]);
  t.equal((await file(c, '2026-07', { '40': 0, '43': 45 })).status, 200);
  r = await read(c, '2026-10-05');
  t.deepEqual(r.due('2026-07', '2026-08', '2026-09'), [-45, -35, 25]);
  t.match(r.item('2026-07').ask.join(' '), /5000000\.00 more VAT was filed/);
  t.equal(Number(r.tie.filed) / M, 5, 'what the books don’t have');
  t.ok(r.tie.ties, JSON.stringify(r.tie));
  // A record only for the month after: the books until then.
  t.equal((await file(c, '2026-08', { '40': 0, '43': 41 })).status, 200);
  r = await read(c, '2026-10-05');
  t.deepEqual(r.due('2026-07', '2026-08', '2026-09'), [-45, -41, 19]);
  t.ok(r.tie.ties, JSON.stringify(r.tie));
  // The running month too.
  r = await read(c, '2026-09-25');
  t.deepEqual(r.due('2026-08', '2026-09'), [-41, 19]);
  t.ok(r.tie.ties, JSON.stringify(r.tie));
  // For a day before the filing too: it is what was filed (issue 455).
  r = await read(c, '2026-08-10');
  t.deepEqual(r.due('2026-07'), [-45]);
  t.ok(r.tie.ties, JSON.stringify(r.tie));
  // But the month that still ran on that day has no return yet.
  r = await read(c, '2026-07-20');
  t.deepEqual(r.due('2026-07'), [-50]);
  await closeAll();
  t.end();
});

test('403: a refund asked for in [42] comes off the credit once', async (t) => {
  const c = await company(MONTHLY);
  await c.buy([[5000, 1, '6422']], '2026-07-05');
  await c.sell(10, '2026-08-05');
  await c.sell(20, '2026-09-05');
  const f = { '40': 0, '42': 400, '43': 100 };
  const x = await file(c, '2026-07', f);
  t.equal(x.status, 200, String(x.payload.error ?? ''));
  let r = await read(c, '2026-10-05');
  t.deepEqual(r.due('2026-07', '2026-08', '2026-09'), [-100, -90, -70]);
  t.ok(r.tie.ties, JSON.stringify(r.tie));
  await c.entry('2026-09-15', [
    ['1121', 400],
    ['1331', -400],
  ]);
  r = await read(c, '2026-10-05');
  t.deepEqual(r.due('2026-07', '2026-08', '2026-09'), [-100, -90, -70]);
  t.ok(r.tie.ties, JSON.stringify(r.tie));
  // What was asked for is used up: the next refund does lower the credit.
  await c.entry('2026-10-15', [
    ['1121', 30],
    ['1331', -30],
  ]);
  r = await read(c, '2026-10-25');
  t.deepEqual(r.due('2026-09', '2026-10'), [-70, -40]);
  t.ok(r.tie.ties, JSON.stringify(r.tie));
  await closeAll();
  t.end();
});

test('403: a supplementary return owes its own [40], the next [22] stays', async (t) => {
  const c = await company(MONTHLY);
  await c.sell(50, '2026-08-05');
  await c.sell(20, '2026-09-05');
  t.equal((await file(c, '2026-08', { '40': 45, '43': 0 })).status, 200);
  const x = await file(
    c,
    '2026-08',
    { '40': 50, '43': 0 },
    { kind: 'supplementary', record: 1, filedOn: '2026-10-02' }
  );
  t.equal(x.status, 200, String(x.payload.error ?? ''));
  t.deepEqual(
    (await read(c, '2026-10-01')).due('2026-08'),
    [50],
    'what was missing was to pay the day before too'
  );
  const r = await read(c, '2026-10-05');
  t.deepEqual(r.due('2026-08', '2026-09'), [50, 20]);
  t.ok(r.tie.ties, JSON.stringify(r.tie));
  await closeAll();
  t.end();
});

test('403: a refund beyond any credit stays to pay beside the record', async (t) => {
  const c = await company(MONTHLY);
  await c.buy([[150, 1, '6422']], '2026-07-05');
  await c.sell(17, '2026-07-20');
  await c.entry('2026-07-22', [
    ['1121', 10],
    ['1331', -10],
  ]);
  t.deepEqual((await read(c, '2026-10-05')).due('2026-07'), [12]);
  t.equal((await file(c, '2026-07', { '40': 2, '43': 0 })).status, 200);
  const r = await read(c, '2026-10-05');
  t.deepEqual(r.due('2026-07'), [12], '2 as filed, and the 10');
  t.match(r.item('2026-07').source, /and 10000000\.00 to pay back/);
  t.equal(r.tie.filed, undefined, 'filed as the books have it');
  t.ok(r.tie.ties, JSON.stringify(r.tie));
  await closeAll();
  t.end();
});

test('403: a refund that no recorded return asked for', async (t) => {
  // Within the credit as filed, it stays, and that is said; more is owed.
  for (const [refund, sep, says] of [
    [13, -50, true],
    [60, 10, false],
  ] as [number, number, boolean][]) {
    const c = await company(MONTHLY);
    await c.buy([[500, 1, '6422']], '2026-08-05');
    t.equal((await file(c, '2026-08', { '40': 0, '43': 50 })).status, 200);
    await c.entry('2026-09-15', [
      ['1121', refund],
      ['1331', -refund],
    ]);
    for (const day of ['2026-09-25', '2026-10-05']) {
      const r = await read(c, day);
      t.deepEqual(r.due('2026-09'), [sep], `${refund} on ${day}`);
      const said = r.got.issues.find(
        (i: Any) => i.code === 'REFUND_NOT_ON_RECORD'
      );
      t.equal(!!said, says, 'said');
      if (said) t.match(said.message, /13000000\.00 đồng .* stay as filed/);
      t.ok(r.tie.ties, JSON.stringify(r.tie));
    }
    await closeAll();
  }
  t.end();
});

test('403: the same in the first month that is recorded', async (t) => {
  for (const [sale, v40, v43] of [
    [30, 0, 20],
    [70, 20, 0],
  ]) {
    const c = await company(MONTHLY);
    await c.buy([[500, 1, '6422']], '2026-08-05');
    await c.sell(sale, '2026-09-05');
    await c.entry('2026-09-15', [
      ['1121', 10],
      ['1331', -10],
    ]);
    t.equal((await file(c, '2026-09', { '40': v40, '43': v43 })).status, 200);
    const r = await read(c, '2026-10-25');
    t.deepEqual(r.due('2026-09'), [v40 - v43]);
    const said = r.got.issues.filter(
      (i: Any) => i.code === 'REFUND_NOT_ON_RECORD'
    );
    t.deepEqual(
      said.map((i: Any) => [i.period, i.amount]),
      [['2026-09', '10000000.00']]
    );
    t.ok(r.tie.ties, JSON.stringify(r.tie));
    await closeAll();
  }
  t.end();
});

test('403: import VAT in the credit of the books, and not on the record', async (t) => {
  const c = await company(MONTHLY);
  await c.buy([[500, 1, '6422']], '2026-08-05');
  await customs(c, '2026-09-05', 41);
  await customs(c, '2026-10-05', 9);
  await customs(c, '2026-11-05', 16);
  let r = await read(c, '2026-12-05');
  t.ok(r.tie.ties, JSON.stringify(r.tie));
  const x = await file(
    c,
    '2026-11',
    { '40': 15, '43': 0, '24a': 0 },
    { filedOn: '2026-12-04' }
  );
  t.equal(x.status, 200, String(x.payload.error ?? ''));
  r = await read(c, '2026-12-05');
  t.deepEqual(r.due('2026-11'), [15]);
  t.equal(Number(r.tie.importVat) / M, 66, 'on no return');
  t.ok(r.tie.ties, JSON.stringify(r.tie));
  await closeAll();
  t.end();
});

test('403: a supplementary return with another [43]', async (t) => {
  const c = await company(MONTHLY);
  await c.buy([[500, 1, '6422']], '2026-08-05');
  await c.sell(10, '2026-09-05');
  t.equal((await file(c, '2026-08', { '40': 0, '43': 50 })).status, 200);
  const x = await file(
    c,
    '2026-08',
    { '40': 0, '43': 44 },
    { kind: 'supplementary', record: 1, filedOn: '2026-10-02' }
  );
  t.equal(x.status, 200, String(x.payload.error ?? ''));
  const r = await read(c, '2026-10-05');
  // What goes on is the first one's; 44 changes [37] of the return being made.
  t.deepEqual(r.due('2026-08', '2026-09'), [-50, -40], 'from the first one');
  t.ok(r.tie.ties, JSON.stringify(r.tie));
  await closeAll();
  t.end();
});

test('403: what the calendar says without a record, or with a broken one', async (t) => {
  const c = await company(MONTHLY);
  await c.sell(50, '2026-08-05');
  await c.sell(20, '2026-09-05');
  const said = async (day: string) =>
    (await read(c, day)).got.issues
      .filter((i: Any) => /^FILED_/.test(i.code))
      .map((i: Any) => `${i.code} ${/2026-\d\d/.exec(i.message)?.[0]}`);
  t.deepEqual(await said('2026-09-05'), [], 'August isn’t due yet');
  t.deepEqual(await said('2026-10-05'), ['FILED_RETURN_NOT_RECORDED 2026-08']);
  t.equal((await file(c, '2026-08', { '40': 50, '43': 0 })).status, 200);
  t.deepEqual(await said('2026-10-05'), []);
  t.deepEqual(await said('2026-10-30'), ['FILED_RETURN_NOT_RECORDED 2026-09']);
  t.equal((await file(c, '2026-09', { '40': 20, '43': 0 })).status, 200);
  t.equal(
    (await save(c, { period: '2026-08', kind: 'undone', record: 1 })).status,
    200
  );
  t.deepEqual(await said('2026-10-30'), [], 'the last one is enough');
  await file(c, '2026-08', { '40': 50, '43': 0 });
  const knex = await knexOf(c.fyo);
  await knex('VatReturnFiling')
    .where({ period: '2026-08' })
    .update({ filedOn: '2026-09-02' });
  t.deepEqual(await said('2026-10-05'), ['FILED_RECORD_LEFT_OUT 2026-08']);
  await closeAll();
  t.end();
});

test('close', async (t) => {
  await closeAll();
  t.end();
});
