/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
/**
 * The tax calendar calls no month paid, and no credit just a credit, while its
 * VAT return asks about an amount for [37] or [38] that isn't in it (the
 * bookkeeper's check of v0.4.88).
 */
import test from 'tape';
import { closeAll } from './vatCompany287';
import { save } from './vatFiled403';
import { begin } from './vatPart427';
import { at } from './vatReturnMoment';

type Any = any;
const NOW = '2027-01-08T05:00:00.000Z';
const NOV = '2026-11';
const MONTHS: Any = {
  '2026-08': [410, 110, []],
  '2026-09': [100, 100, []],
  '2026-10': [100, 100, []],
  [NOV]: [100, 15, []],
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
/** A period's row, and in which list it stands. */
const rowOf = async (c: Any, period: string, asOf = '2027-01-08') => {
  const all = await at<Any>(NOW, () =>
    c.read('get_tax_calendar', { asOf, horizon: '13weeks' })
  );
  const find = (k: string) =>
    all[k].find((x: Any) => x.label === `VAT ${period}`);
  const row = find('obligations') ?? find('credits');
  return { ...row, list: find('credits') ? 'credits' : 'obligations' };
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
type Case = { name: string; november: Any; list: string; usual: string };
const CASES: Case[] = [
  // November's VAT on bills, then on sales; before it there is a credit.
  {
    name: 'all paid',
    november: [15, 2000, []],
    list: 'obligations',
    usual: 'paid',
  },
  {
    name: 'a credit',
    november: [100, 15, []],
    list: 'credits',
    usual: 'credit',
  },
];
for (const line of ['37', '38'] as const)
  for (const { name, november, list, usual } of CASES)
    test(`to check: ${name}, [${line}] named`, async (t) => {
      const c = (await begin('old', { ...MONTHS, [NOV]: november })) as Any;
      for (const p of ['2026-08', '2026-09', '2026-10'])
        await c.record(p, [0, 300]);
      await c.update();
      if (usual === 'paid')
        await book(
          c,
          '2026-12-15',
          '33311',
          '1121',
          Number((await rowOf(c, NOV)).unpaid)
        );
      const plain = await rowOf(c, NOV);
      t.deepEqual(
        [plain.status, plain.list, plain.toCheck],
        [usual, list, undefined],
        `nothing named: ${String(plain.amount)}`
      );
      await at<Any>('2026-12-10T05:00:00.000Z', () =>
        line === '37'
          ? c.sale('2026-08-10', 3, 'Chính')
          : c.bill('2026-08-10', 3)
      );
      const row = await rowOf(c, NOV);
      t.deepEqual(
        [row.status, row.amount, row.list, row.toCheck?.lines],
        ['toCheck', plain.amount, list, [line]],
        'the amount and its list stay'
      );
      t.equal(row.unpaid, '0.00', 'nobody has said that it is owed');
      t.equal(row.toCheck?.page, `/#/vat-return?period=${NOV}&to=lines`);
      const { en = '', vi = '' } = row.toCheck?.words ?? {};
      t.match(en, /The last day to pay was 2\d December 2026/);
      t.match(vi, /Hạn nộp là ngày 2\d\/12\/2026/);
      t.ok(en.includes(`see [${line}] on the VAT return for ${NOV}`), 'where');
      const inTime = await rowOf(c, NOV, '2026-12-16');
      t.equal(inTime.status, 'toCheck', 'before the last day too');
      t.notOk(/last day/.test(inTime.toCheck?.words.en), 'without interest');

      for (const [stated, isOpen] of [
        [0, false],
        [1, true],
        [299, true],
        [300, false],
        [301, false],
      ] as const) {
        await state(c, NOV, { [line]: `${stated}000` });
        const { status, amount, unpaid } = await rowOf(c, NOV);
        t.equal(
          status,
          Number(unpaid) > 0 ? 'overdue' : isOpen ? 'toCheck' : usual,
          `${stated} of 300 stated: ${String(amount)}, unpaid ${String(unpaid)}`
        );
      }
      // Decided, until the return names something else.
      await state(c, NOV, { [line]: '0' });
      t.equal((await rowOf(c, NOV)).status, usual, 'left out');
      await at<Any>('2026-12-12T05:00:00.000Z', () =>
        line === '37'
          ? c.sale('2026-08-11', 2, 'Chính')
          : c.bill('2026-08-11', 2)
      );
      t.equal((await rowOf(c, NOV)).status, 'toCheck', 'more is named since');
      t.end();
    });

test('close', async (t) => {
  await closeAll();
  t.end();
});
