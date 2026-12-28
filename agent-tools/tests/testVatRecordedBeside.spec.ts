/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * What an earlier version showed for a period, beside the return that the
 * owner recorded as filed: its figures are said, not a version's.
 * Synthetic companies, amounts in thousands.
 */
import test from 'tape';
import { Any, closeAll } from './vatCompany287';
import { recordedCompany } from './vatRecorded';
import { updatedAt, waitsAt } from './vatReturnMoment';

const CHANGED = 'VAT_ON_1331_WAS_IN_22';

const parts = (x: Any) =>
  x && [
    x.as,
    ...[x.filed, x.now].map((n) => [Number(n[40]) / 1e3, Number(n[43]) / 1e3]),
  ];

test('sales that 0.4.42 left out, by what was recorded', async (t) => {
  const own = async (filed?: [number, number, Any?]) => {
    const c = await recordedCompany();
    await c.sale('2026-10-05', 100);
    await updatedAt(c.fyo);
    if (filed) await c.filed('2026-10', ...filed);
    return (await c.read('2026-10')).changes;
  };
  const none = await own();
  t.equal(none.effect, 'tooLittle', 'nothing recorded: as before');
  t.equal(none.recorded, undefined);
  t.match(none.message, /isn't a record of what was filed/);

  t.equal(await own([100, 0]), undefined, 'filed with them: nothing to say');
  // [37] 20 of an earlier period, which Pacioli's own return doesn't have.
  t.equal(await own([120, 0, { '37': 0.02 }]), undefined, 'and with a [37]');

  const without = await own([0, 0]);
  t.deepEqual(parts(without.recorded), ['before', [0, 0], [100, 0]]);
  t.match(without.message, /recorded this return as filed, with 0/);
  t.match(without.message, /100000(\.00)? too little VAT was declared/);
  t.doesNotMatch(without.message, /0\.4\.42|If this return isn't filed/);

  const part = await own([60, 0]);
  t.deepEqual(parts(part.recorded), ['other', [60, 0], [100, 0]]);
  t.doesNotMatch(part.message, /too little|0\.4\.42/, 'no amount is known');
  t.match(part.message, /Compare these invoices with the return/);
  t.end();
});

test('[22] with VAT counted twice, by what was recorded', async (t) => {
  // October 300 to carry on; November's [22] was 600 up to 0.4.77.
  const own = async (filed?: [number, number]) => {
    const c = await recordedCompany();
    await c.bill('2026-10-05', 300);
    await c.sale('2026-11-05', 50);
    await waitsAt(c.fyo);
    if (filed) await c.filed('2026-11', ...filed);
    const { issues } = await c.read('2026-11');
    return issues.find((i: Any) => i.code === CHANGED);
  };
  const none = await own();
  t.deepEqual([none.before, none.now].map(Number), [600_000, 300_000]);
  t.match(none.message, /ask the owner/);
  t.equal(await own([0, 250]), undefined, 'filed with the right one');
  const high = await own([0, 550]);
  t.deepEqual(parts(high.recorded), ['before', [0, 550], [0, 250]]);
  t.match(high.message, /counted 300000(\.00)? of VAT on unpaid bills twice/);
  t.match(high.message, /recorded this return as filed/);
  t.doesNotMatch(high.message, /ask the owner|still to be filed/);
  t.end();
});

test('the next month names the return where it began', async (t) => {
  const OLDER = 'FILED_WITH_OLDER_22';
  const c = await recordedCompany();
  await c.bill('2026-09-05', 300);
  for (const m of ['10', '11']) await c.sale(`2026-${m}-05`, 50);
  // Another notice, which comes before those about records.
  await c.saleWithoutVat('2026-11-07');
  await waitsAt(c.fyo);
  const older = (r: Any) => r.issues.filter((i: Any) => i.code === OLDER);
  const calendar = async () =>
    older(
      await c.calendar({ asOf: '2026-12-28', vatFrequency: 'monthly' })
    ).map((i: Any) => i.period);
  t.deepEqual(older(await c.read('2026-11')), [], 'nothing recorded');
  await c.filed('2026-10', 0, 550);

  const november = await c.read('2026-11');
  const [first] = november.issues;
  t.deepEqual(
    [first.code, first.period, first.before, first.now].map(String),
    [OLDER, '2026-10', '600000.00', '300000.00'],
    'first of all, October'
  );
  t.ok(
    november.issues.some((i: Any) => i.code === 'SALES_WITHOUT_VAT_CATEGORY'),
    'before another one'
  );
  t.match(first.message, /300000\.00 of VAT on unpaid bills twice/, 'and why');
  t.match(first.message, /Look at the return for 2026-10 first/);
  t.deepEqual(await calendar(), ['2026-10'], 'the calendar too');
  t.deepEqual(older(await c.read('2026-10')), [], 'not on its own page');

  await c.filed('2026-11', 0, 500);
  t.deepEqual(
    older(await c.read('2026-12')).map((i: Any) => i.period),
    ['2026-10'],
    'two months later still October, where it began'
  );
  t.end();
});

test('nothing is named where it was filed with another figure', async (t) => {
  for (const [on, what] of [
    [250, 'the right one'],
    [400, 'one that no version showed'],
  ] as const) {
    const c = await recordedCompany();
    await c.bill('2026-10-05', 300);
    await c.sale('2026-11-05', 50);
    await waitsAt(c.fyo);
    await c.filed('2026-11', 0, on);
    if (on === 250) await c.sale('2026-11-06', 20);
    const { issues } = await c.read('2026-12');
    const codes = issues.map((i: Any) => i.code);
    t.ok(codes.includes('FILED_22_NOT_BOOKS'), `${what}: the books differ`);
    t.notOk(codes.includes('FILED_WITH_OLDER_22'), 'for another reason');
  }
  t.end();
});

test('close', closeAll);
