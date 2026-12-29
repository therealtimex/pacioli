/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
/**
 * Issue 455: a later return says that its [22] is without a stated [37] or [38]
 * only where that is so: what Pacioli names comes from the books.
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

const book = async (
  c: Any,
  date: string,
  to: string,
  from: string,
  vnd: number
) => {
  const doc = c.fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: new Date(`${date}T03:00:00Z`),
  });
  await doc.append('accounts', { account: c.acc(to), debit: c.fyo.pesa(vnd) });
  await doc.append('accounts', {
    account: c.acc(from),
    credit: c.fyo.pesa(vnd),
  });
  await doc.sync();
  await doc.submit();
};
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
      [0, -300],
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

/** Another reason why the books' [22] isn't the last [43]: not said of this. */
test('stated lines: a refund in between, and two months', async (t) => {
  const make = async (records: string[], months = MONTHS) => {
    const c = (await begin('old', months)) as Any;
    for (const p of records) await c.record(p, [0, 300]);
    await c.update();
    await at<Any>('2026-12-10T05:00:00.000Z', () =>
      c.sale('2026-08-10', 3, 'Chính')
    );
    return c;
  };
  const said = async (c: Any) =>
    (
      (await pageOf(c, DEC)).page.issues.find(
        (i: Any) => i.code === 'STATED_NOT_IN_22'
      )?.message ?? ''
    )
      .match(/For \S+ you stated \d+|and \d+|too \w+/g)
      ?.join(', ') ?? '';
  const c = await make(['2026-08', '2026-09', '2026-10']);
  await at<Any>('2026-12-11T05:00:00.000Z', () =>
    book(c, '2026-11-20', '1121', '1331', 200000)
  );
  for (const [amount, words] of [
    ['300000', ''],
    ['350000', 'For 2026-11 you stated 350000, too low'],
    ['250000', 'For 2026-11 you stated 250000, too high'],
  ]) {
    await state(c, NOV, { '37': amount });
    t.equal(await said(c), words, `with a refund, ${amount} of 300000`);
  }
  const two = await make(['2026-08', '2026-09']);
  for (const [period, lines, words] of [
    ['2026-10', { '37': '300000' }, ''],
    [NOV, { '37': '50000' }, 'For 2026-11 you stated 50000, too low'],
    // It was named for October already, and stated there.
    [NOV, { '37': '300000' }, 'For 2026-11 you stated 300000, too low'],
    [
      NOV,
      { '37': '0', '38': '40000' },
      'For 2026-11 you stated 0, and 40000, too high',
    ],
    [
      '2026-10',
      { '37': null, '38': null },
      'For 2026-11 you stated 0, and 40000, too high',
    ],
    // Stated a month later than it was named first.
    [NOV, { '37': '300000', '38': '0' }, ''],
  ] as [string, Any, string][]) {
    await state(two, period, lines);
    t.equal(await said(two), words, `${period}: ${JSON.stringify(lines)}`);
  }
  // November pays more than any credit there is: nothing goes on to December.
  const paid = await make(['2026-08', '2026-09'], {
    ...MONTHS,
    [NOV]: [100, 900, []],
  });
  await state(paid, '2026-10', { '37': '50000' });
  t.match(
    (await pageOf(paid, NOV)).page.issues.find(
      (i: Any) => i.code === 'STATED_NOT_IN_22'
    )?.message,
    /too high/,
    'said where the credit goes'
  );
  t.equal(await said(paid), '', 'and not after a month that used it up');
  t.end();
});

test('close', async (t) => {
  await closeAll();
  t.end();
});
