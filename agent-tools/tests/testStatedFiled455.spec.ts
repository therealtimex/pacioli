/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
/**
 * Issue 455: [37] or [38] that the owner stated, once the return is recorded as
 * filed: the return goes on with the line, as filed, and the tax calendar never
 * falls back to a figure without it, on whatever day it is asked.
 */
import test from 'tape';
import { parseCalendarDate } from 'utils/dates';
import { vatFiledPage } from '../vat/setVatFiled';
import { closeAll } from './vatCompany287';
import { save } from './vatFiled403';
import { begin } from './vatPart427';
import { at } from './vatReturnMoment';

type Any = any;
const NOW = '2027-01-19T05:00:00.000Z';
const MONTHS: Any = {
  '2026-08': [410, 110, []],
  '2026-09': [100, 100, []],
  '2026-10': [100, 100, []],
  '2026-11': [100, 15, []],
  '2026-12': [100, 3000, []],
};
const EVE = '2027-01-04';
const FILED = '2027-01-05';
const TODAY = '2027-01-19';
const LINE = 50000;
const now = <T>(act: () => Promise<T>) => at<T>(NOW, act);
const dong = (x: number) => String(Math.round(Math.max(x, 0)));

const state = async (c: Any, period: string, lines: Any) => {
  const got = await now<Any>(() =>
    save(c, undefined, { vatLines: { period, lines } })
  );
  if (got.status !== 200) throw new Error(JSON.stringify(got.payload));
};
/** The record's form: Pacioli's own figures, with these [37] and [38]. */
const record = (c: Any, period: string, v37: number, v38 = 0, more: Any = {}) =>
  now(async () => {
    const page = (await vatFiledPage(c.fyo, period)) as Any;
    const net = Number(page.now.net) + v37 - v38;
    const own = { '40': dong(net), '43': dong(-net) };
    const got = await save(c, {
      ...{ period, kind: 'first', filedOn: FILED },
      figures: { ...own, '37': dong(v37), '38': dong(v38) },
      ...{ shown: own, ...more },
    });
    if (got.status !== 200) throw new Error(JSON.stringify(got.payload));
  });
const pay = async (c: Any, date: string, amount: number) => {
  const vat = c.fyo.pesa(amount);
  const doc = c.fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: parseCalendarDate(date),
    accounts: [
      { account: c.acc('33311'), debit: vat, credit: c.fyo.pesa(0) },
      { account: c.acc('1121'), debit: c.fyo.pesa(0), credit: vat },
    ],
  });
  await doc.sync();
  await doc.submit();
};
const read = async (c: Any, period: string) => {
  const page = await now<Any>(() => c.read('get_vat_return', { period }));
  const line = (id: string) => page.indicators.find((x: Any) => x.id === id);
  const of = (id: string) => Number(line(id)?.value ?? 0);
  return { page, of, line, net: of('40') - of('43') };
};
const calendar = async (c: Any, period: string, asOf: string) => {
  const got = await now<Any>(() =>
    c.read('get_tax_calendar', { asOf, horizon: '13weeks' })
  );
  const row = [...got.obligations, ...got.credits].find(
    (x: Any) => x.label === `VAT ${period}`
  );
  return {
    amount: Number(row?.amount ?? 0),
    method: row?.method,
    ask: (row?.ask ?? []).join(' '),
    ties: got.ties.every((x: Any) => x.ties),
  };
};

for (const [line, sign] of [
  ['37', 1],
  ['38', -1],
] as const)
  test(`stated [${line}], then recorded as filed`, async (t) => {
    const c = (await begin('old', MONTHS)) as Any;
    for (const p of ['2026-08', '2026-09', '2026-10'])
      await c.record(p, [0, 300]);
    await c.update();
    const [NOV, DEC] = ['2026-11', '2026-12'];
    const plain = (await read(c, DEC)).net;
    const other = line === '37' ? '38' : '37';
    for (const p of [NOV, DEC])
      await state(c, p, { [line]: String(LINE), [other]: null });
    const stated = await calendar(c, DEC, EVE);
    // November's is in December's [22] in the calendar.
    t.equal(stated.amount, plain + 2 * sign * LINE, 'stated');
    const nov = (await read(c, NOV)).net;

    const lines = [line === '37' ? LINE : 0, line === '38' ? LINE : 0];
    await record(c, NOV, lines[0], lines[1]);
    const next = await read(c, DEC);
    t.equal(next.net, stated.amount, 'the next goes on from its [43]');
    t.equal((await calendar(c, DEC, TODAY)).amount, next.net, 'both do');
    await record(c, DEC, lines[0], lines[1]);

    for (const [p, net] of [
      [NOV, nov],
      [DEC, stated.amount],
    ] as [string, number][]) {
      const its = await read(c, p);
      t.equal(its.of(line), LINE, `${p}: the return has the line`);
      t.equal(its.of(other), 0, `${p}: and not the other`);
      t.equal(its.net, net, `${p}: [40] or [43] with it`);
      const filed = its.page.filed.figures;
      t.equal(Number(filed['40']) - Number(filed['43']), net, `${p}: as filed`);
      t.equal(its.line(line).source, 'recorded', `${p}: and says from where`);
      t.notOk(
        its.page.notFilled.some((x: Any) => ['37', '38'].includes(x.ids[0])),
        `${p}: not as missing in the books`
      );
      const choice =
        its.page.choices[line === '37' ? 'adjustmentDown' : 'adjustmentUp'];
      t.equal(
        choice.says,
        `[${line}] is 50000.00 đồng, as on the return that is recorded as filed on 5 January 2027. The owner stated 50000.00 for it on 19 January 2027, before the return was recorded.`
      );
      for (const day of [EVE, FILED, TODAY]) {
        const x = await calendar(c, p, day);
        t.equal(x.amount, net, `${p}: the calendar as of ${day}`);
        t.ok(x.ties, `${p}: it ties to the books on ${day}`);
        t.equal(x.method, 'filedReturn');
        t.notOk(x.ask.includes('as stated by the owner'), 'its why');
      }
    }

    // Paid in part, and then all of it: what is due never changes with that.
    const due = stated.amount;
    for (const part of [due - 100000, 100000]) {
      await now(() => pay(c, '2027-01-06', part));
      t.equal((await read(c, DEC)).net, due, `${part} paid: the return`);
      const { amount, ties } = await calendar(c, DEC, TODAY);
      t.ok(ties, `${part} paid: ties`);
      t.equal(
        amount,
        due,
        `${part} paid: the calendar still says what was due`
      );
    }
    const jan = await now<Any>(() =>
      c.read('get_vat_return', { period: '2027-01' })
    );
    t.equal(
      Number(jan.indicators.find((x: Any) => x.id === '22').value),
      0,
      'and nothing goes on to January'
    );
    t.end();
  });

test('recorded with another line than was stated, and taken back', async (t) => {
  const c = (await begin('old', MONTHS)) as Any;
  for (const p of ['2026-08', '2026-09', '2026-10'])
    await c.record(p, [0, 300]);
  await c.update();
  const NOV = '2026-11';
  const plain = (await read(c, NOV)).net;
  await state(c, NOV, { '37': '50000', '38': null });
  await record(c, NOV, 70000, 20000);
  const its = await read(c, NOV);
  t.deepEqual([its.of('37'), its.of('38')], [70000, 20000], 'as filed');
  t.equal(its.net, plain + 50000, 'and so its [43]');
  t.match(
    its.page.choices.adjustmentDown.says,
    /^\[37\] is 70000\.00 đồng, as on the return.* The owner stated 50000\.00/
  );
  await now(async () => {
    const { record: of } = (await vatFiledPage(c.fyo, NOV)) as Any;
    await save(c, { period: NOV, kind: 'undone', record: of.record });
  });
  const back = await read(c, NOV);
  t.equal(back.of('37'), 50000, 'no record any more: as stated');
  t.equal(back.line('37').source, 'stated');
  t.equal((await calendar(c, NOV, TODAY)).amount, plain + 50000);
  t.end();
});

test('never stated, and filed with it: the return has it too', async (t) => {
  const c = (await begin('old', MONTHS)) as Any;
  for (const p of ['2026-08', '2026-09', '2026-10'])
    await c.record(p, [0, 300]);
  await c.update();
  const before = await read(c, '2026-11');
  await record(c, '2026-11', 50000);
  const its = await read(c, '2026-11');
  t.equal(its.of('37'), 50000);
  t.equal(its.net, before.net + 50000, 'as filed');
  t.equal(its.line('37').source, 'recorded');
  const asked = await now<Any>(() =>
    c.read('get_vat_return', { period: '2026-11', adjustmentDown: '7000' })
  );
  const its37 = asked.indicators.find((x: Any) => x.id === '37');
  t.deepEqual(
    [Number(its37.value), its37.source],
    [7000, 'stated'],
    'a figure in the question goes before it'
  );
  const now19 = await calendar(c, '2026-11', TODAY);
  t.equal(now19.amount, before.net + 50000);
  t.ok(now19.ties, 'and the calendar ties to the books');
  t.equal(
    (await calendar(c, '2026-11', EVE)).amount,
    before.net + 50000,
    'and for a day before the filing'
  );
  await record(c, '2026-12', 0);
  const dec = await read(c, '2026-12');
  t.equal(dec.line('37').source, 'not stated: 0', 'filed without: as before');
  t.end();
});

test('a quarter, the same', async (t) => {
  const c = (await begin('new', MONTHS, {
    taxFilingFrequency: { stretches: [{ from: '2026-07', months: 3 }] },
  })) as Any;
  const Q4 = '2026-Q4';
  await state(c, Q4, { '37': '50000', '38': null });
  const stated = (await read(c, Q4)).net;
  t.equal((await calendar(c, Q4, EVE)).amount, stated, 'stated');
  await record(c, Q4, 50000);
  t.equal((await read(c, Q4)).net, stated, 'recorded: the return');
  for (const day of [EVE, FILED, TODAY])
    t.equal((await calendar(c, Q4, day)).amount, stated, `as of ${day}`);
  t.end();
});

test('close', async (t) => {
  await closeAll();
  t.end();
});
