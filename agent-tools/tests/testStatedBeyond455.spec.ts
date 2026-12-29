/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
/**
 * Issue 455: a stated [37] or [38] beyond the credit, paid or not. A part of it
 * is tax then, and only the rest goes on to the next return.
 */
import test from 'tape';
import { closeAll } from './vatCompany287';
import { save } from './vatFiled403';
import { begin } from './vatPart427';
import { at } from './vatReturnMoment';

type Any = any;
const NOW = '2027-01-08T05:00:00.000Z';
const NOV = '2026-11';
const DEC = '2026-12';
const MONTHS: Any = {
  '2026-08': [410, 110, []],
  '2026-09': [100, 100, []],
  '2026-10': [100, 100, []],
  [NOV]: [100, 15, []],
  [DEC]: [100, 600, []],
};

const state = (
  c: Any,
  period: string,
  lines: Any,
  { asNamed, ...more }: Any = {}
) =>
  at<Any>(NOW, () =>
    save(c, undefined, { vatLines: { period, lines, asNamed }, ...more })
  );
const pageOf = async (c: Any, period: string, more: Any = {}) => {
  const page = await at<Any>(NOW, () =>
    c.read('get_vat_return', { period, ...more })
  );
  const of = (id: string) =>
    Number(page.indicators.find((x: Any) => x.id === id)?.value ?? 0);
  return { page, of, toPay: of('40') };
};
/** By period: to pay, or below zero the credit. */
const calendarOf = async (c: Any) => {
  const { obligations, credits, ties } = await at<Any>(NOW, () =>
    c.read('get_tax_calendar', { asOf: '2027-01-08', horizon: '13weeks' })
  );
  const rowOf = (period: string) =>
    [...obligations, ...credits].find((x: Any) => x.label === `VAT ${period}`);
  return Object.assign((period: string) => Number(rowOf(period)?.amount ?? 0), {
    tie: (ties as Any[]).find((x) => x.queue === 'vn-vat'),
    asks: (period: string): string => (rowOf(period)?.ask ?? []).join(' '),
  });
};
const netOf = async (c: Any, period: string) => {
  const { of } = await pageOf(c, period);
  return of('40') - of('43');
};

const pay = async (c: Any, date: string, vnd: number) => {
  const doc = c.fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: new Date(`${date}T03:00:00Z`),
  });
  await doc.append('accounts', {
    account: c.acc('33311'),
    debit: c.fyo.pesa(vnd),
  });
  await doc.append('accounts', {
    account: c.acc('1121'),
    credit: c.fyo.pesa(vnd),
  });
  await doc.sync();
  await doc.submit();
};

/** More than the credit covers: a part is tax, the rest goes on, or doesn't. */
for (const isRecorded of [true, false])
  for (const paid of [0, 1.5, 9]) {
    const w = `${isRecorded ? 'with' : 'without'} records, paid ${paid * 100}`;
    test(`stated lines: beyond the credit, ${w}`, async (t) => {
      const c = (await begin('old', MONTHS)) as Any;
      if (isRecorded)
        for (const p of ['2026-08', '2026-09', '2026-10'])
          await c.record(p, [0, 300]);
      await c.update();
      if (paid) await at<Any>(NOW, () => pay(c, '2026-12-20', paid * 100000));
      const first = await calendarOf(c);
      t.ok(first.tie.ties, `${w}: ties at first`);
      const page = { nov: await netOf(c, NOV), dec: await netOf(c, DEC) };
      for (const [d, u] of [
        [900, 0],
        [900, 100],
        [100, 900],
        [385, 0],
      ]) {
        const what = `${w}: [37] ${d}, [38] ${u}`;
        const x = await state(c, NOV, { '37': `${d}000`, '38': `${u}000` });
        t.equal(x.status, 200, `${what}: saved`);
        const calendar = await calendarOf(c);
        const nov = page.nov + (d - u) * 1000;
        t.equal(await netOf(c, NOV), nov, `${what}: the page`);
        t.equal(calendar(NOV), nov, `${what}: the calendar`);
        t.ok(calendar.tie.ties, `${what}: ties ${calendar.tie.difference}`);
        t.equal(await netOf(c, DEC), page.dec, `${what}: December’s page`);
        // The page's [22] is from the books: November isn't recorded. The
        // calendar goes on from October's record, and has the amount then.
        const { message = '' } =
          (await pageOf(c, DEC)).page.issues.find(
            (i: Any) => i.code === 'STATED_NOT_IN_22'
          ) ?? {};
        // Only where December would be another one, going on from November.
        const on = await pageOf(c, DEC, {
          carriedForwardIn: String((await pageOf(c, NOV)).of('43')),
        });
        const by = on.of('40') - on.of('43') - page.dec;
        const way = `here can be too ${by > 0 ? 'low' : 'high'}.`;
        t.equal(message !== '', by !== 0, `${what}: said there, or not`);
        t.ok(!by || message.includes(way), `${what}: and which way`);
        const asks = calendar.asks(DEC);
        t.equal(
          asks.includes('For 2026-11 you stated'),
          !isRecorded && by !== 0,
          `${what}: in the calendar only where it isn’t in`
        );
        // Only a credit goes on, and only from one return to the next.
        const less = Math.min(nov, 0) - page.nov;
        t.equal(
          calendar(DEC),
          first(DEC) + (isRecorded ? less : 0),
          `${what}: December in the calendar`
        );
      }
      t.end();
    });
  }

/** What Pacioli names comes from the books, so [22] has it already. */
for (const line of ['37', '38'] as const)
  test(`stated lines: ${line} as named, less and more`, async (t) => {
    const c = (await begin('old', MONTHS)) as Any;
    for (const p of ['2026-08', '2026-09', '2026-10'])
      await c.record(p, [0, 300]);
    await c.update();
    await at<Any>('2026-12-10T05:00:00.000Z', () =>
      line === '37' ? c.sale('2026-08-10', 3, 'Chính') : c.bill('2026-08-10', 3)
    );
    const dec = await netOf(c, DEC);
    for (const [amount, by] of [
      [300, 0],
      [250, -50],
      [350, 50],
    ]) {
      const what = `[${line}] ${amount} of 300`;
      await state(c, NOV, { [line]: `${amount}000` });
      const { message = '' } =
        (await pageOf(c, DEC)).page.issues.find(
          (i: Any) => i.code === 'STATED_NOT_IN_22'
        ) ?? {};
      const more = (line === '37' ? by : -by) * 1000;
      t.equal(await netOf(c, DEC), dec, `${what}: the page stays`);
      const calendar = await calendarOf(c);
      t.equal(calendar(DEC), dec + more, `${what}: the calendar goes on`);
      if (!by) t.equal(message, '', `${what}: nothing to say`);
      else
        t.match(
          message,
          more > 0 ? /doesn’t have exactly that.*too low/ : /exactly.*too high/,
          `${what}: said`
        );
      t.notOk(calendar.asks(DEC).includes('For 2026-11 you'), `${what}: there`);
    }
    t.end();
  });

test('stated lines: when December no longer says so', async (t) => {
  const c = (await begin('new', MONTHS)) as Any;
  const said = async () => {
    const { issues } = (await pageOf(c, DEC)).page;
    return [
      issues.some((i: Any) => i.code === 'STATED_NOT_IN_22'),
      (await calendarOf(c)).asks(DEC).includes('you stated'),
    ];
  };
  t.deepEqual(await said(), [false, false], 'nothing is stated');
  await state(c, NOV, { '37': '0', '38': '0' });
  t.deepEqual(await said(), [false, false], 'a stated 0 changes nothing');
  await state(c, NOV, { '37': '5000', '38': null });
  t.deepEqual(await said(), [true, true]);
  await state(c, DEC, { '37': '7000', '38': null });
  t.deepEqual(await said(), [true, true], 'also beside its own');
  await state(c, NOV, { '37': null, '38': null });
  t.deepEqual(await said(), [false, false], 'taken back');
  await state(c, NOV, { '37': '5000', '38': null });
  const { page } = await pageOf(c, DEC, { carriedForwardIn: '9000' });
  t.notOk(
    page.issues.some((i: Any) => i.code === 'STATED_NOT_IN_22'),
    '[22] is given: it isn’t from the books'
  );
  // The company files by quarters since: what a month has counts nowhere.
  await c.set({
    taxFilingFrequency: { stretches: [{ from: '2026-07', months: 3 }] },
  });
  const quarter = (await pageOf(c, '2026-Q4')).page.issues;
  t.match(
    quarter.find((i: Any) => i.code === 'STATED_FOR_OTHER_PERIOD')?.message,
    /^For 2026-11 you stated 5000\.00 in \[37\]\. .* For 2026-12 you stated/,
    'the quarter says it of both months'
  );
  await state(c, '2026-Q4', { '37': '5000', '38': null });
  t.notOk(
    (await pageOf(c, '2026-Q4')).page.issues.some((i: Any) =>
      /^STATED_/.test(i.code)
    ),
    'stated there: nothing more to say'
  );
  t.end();
});

test('close', async (t) => {
  await closeAll();
  t.end();
});
