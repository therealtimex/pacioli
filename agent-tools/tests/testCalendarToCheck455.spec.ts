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
const CASES: [string, Any, string, string][] = [
  // What the books have for November: sales' VAT less purchases'.
  ['nothing to pay', [100, 100, []], '0.00', 'obligations'],
  ['a credit', [100, 600, []], '-500000.00', 'credits'],
];
for (const line of ['37', '38'] as const)
  for (const [name, november, amount, list] of CASES)
    test(`to check: ${name}, [${line}] named`, async (t) => {
      const c = (await begin('old', { ...MONTHS, [NOV]: november })) as Any;
      for (const p of ['2026-08', '2026-09', '2026-10'])
        await c.record(p, [0, 300]);
      await c.update();
      const plain = await rowOf(c, NOV);
      t.ok(
        plain.status === undefined || ['paid', 'credit'].includes(plain.status),
        `nothing named: ${String(plain.status)}`
      );
      t.equal(plain.toCheck, undefined);
      await at<Any>('2026-12-10T05:00:00.000Z', () =>
        line === '37'
          ? c.sale('2026-08-10', 3, 'Chính')
          : c.bill('2026-08-10', 3)
      );
      const row = await rowOf(c, NOV);
      t.deepEqual(
        [row.status, row.amount, row.list, row.toCheck?.lines],
        ['toCheck', amount, list, [Number(line)]],
        'the amount and its list stay'
      );
      t.equal(row.unpaid, '0.00', 'nobody has said that it is owed');
      t.equal(row.toCheck.page, `/#/vat-return?period=${NOV}`);
      t.ok(
        /The last day to pay was 2\d December 2026/.test(row.toCheck.words.en),
        row.toCheck.words.en
      );
      t.ok(
        /Hạn nộp là ngày 2\d\/12\/2026/.test(row.toCheck.words.vi),
        row.toCheck.words.vi
      );
      const inTime = await rowOf(c, NOV, '2026-12-11');
      t.equal(inTime.status, 'toCheck', 'before the last day too');
      t.notOk(inTime.toCheck.words.en.includes('last day'), 'without interest');

      const usual = name === 'a credit' ? 'credit' : null;
      for (const [stated, open] of [
        [0, false],
        [1, true],
        [299, true],
        [300, false],
        [301, false],
      ] as const) {
        await state(c, NOV, { [line]: `${stated}000` });
        const { status, amount: now } = await rowOf(c, NOV);
        const what = `${stated} of 300 stated: ${String(status)}, ${String(
          now
        )}`;
        if (Number(now) > 0) t.equal(status, 'overdue', `${what}: to pay`);
        else if (open) t.equal(status, 'toCheck', what);
        else
          t.ok([usual ?? 'paid', undefined, 'credit'].includes(status), what);
      }
      // Decided, until the return names something else.
      await state(c, NOV, { [line]: '0' });
      t.notEqual((await rowOf(c, NOV)).status, 'toCheck', 'left out');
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
