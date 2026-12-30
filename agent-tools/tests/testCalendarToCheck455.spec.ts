/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
/**
 * The tax calendar calls no month paid, and no credit just a credit, while its
 * VAT return asks about an amount for [37] or [38] that isn't in it (the
 * bookkeeper's check of v0.4.88).
 */
import test from 'tape';
import { isStatedOpen } from '../vat/namedLines';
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
const billsOf = async (c: Any): Promise<string[]> =>
  (
    (await c.fyo.db.getAllRaw('PurchaseInvoice', { fields: ['name'] })) as Any[]
  ).map((x) => x.name);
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
/** What the owner's brief and the board's summary say of November's VAT. */
const packsOn = async (c: Any) => {
  const said: Any[] = [];
  for (const [tool, args] of [
    ['get_owner_brief', { asOf: '2026-12-16' }],
    ['get_board_summary', { month: '2026-12' }],
  ] as const) {
    const r = await at<Any>(NOW, () => c.read(tool, args));
    said.push({
      tool,
      due: r.lines
        .filter((l: Any) => /^tax\.(due|later)\[/.test(l.id))
        .filter((l: Any) => l.detail.period.from === `${NOV}-01`)
        .map((l: Any) => l.sentence.en),
      asks: r.unknowns
        .map((u: Any) => u.sentence)
        .filter((x: Any) => x.en.includes('VAT return needs review')),
    });
  }
  return said;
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
      // [38] can only lower the tax, and a large credit covers [37].
      const isOwed = line === '37' && Number(plain.amount) + 300_000 > 0;
      t.equal(/The last day to pay was 2\d December 2026/.test(en), isOwed);
      t.equal(/Hạn nộp là ngày 2\d\/12\/2026/.test(vi), isOwed);
      t.ok(en.includes(`see [${line}] on the VAT return for ${NOV}`), 'where');
      for (const { tool, due, asks } of await packsOn(c)) {
        t.deepEqual(due, [], `${String(tool)}: no tax of 0 to pay`);
        t.equal(asks.length, 1, `${String(tool)}: but not silent either`);
        t.ok(asks[0]?.en.includes(`see [${line}] on the VAT return`));
        t.ok(asks[0]?.vi.includes('Cần xem lại tờ khai GTGT'));
      }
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
      for (const { tool, due, asks } of await packsOn(c))
        t.deepEqual([due, asks], [[], []], `${String(tool)}: nothing then`);
      await at<Any>('2026-12-12T05:00:00.000Z', () =>
        line === '37'
          ? c.sale('2026-08-11', 2, 'Chính')
          : c.bill('2026-08-11', 2)
      );
      t.equal((await rowOf(c, NOV)).status, 'toCheck', 'more is named since');
      t.end();
    });

test('to check: a credit smaller than what [37] names', async (t) => {
  const c = (await begin('old', { ...MONTHS, [NOV]: [100, 585, []] })) as Any;
  for (const p of ['2026-08', '2026-09', '2026-10'])
    await c.record(p, [0, 300]);
  await c.update();
  const { amount } = await rowOf(c, NOV);
  await at<Any>('2026-12-10T05:00:00.000Z', () =>
    c.sale('2026-08-10', 3, 'Chính')
  );
  const row = await rowOf(c, NOV);
  t.equal(amount, '-200000.00', 'the case: 300 are named');
  t.equal(row.status, 'toCheck');
  t.match(row.toCheck?.words.en, /interest may be running/);
  t.end();
});

test('to check: the second open month asks nothing of its own', async (t) => {
  const c = (await begin('old', { ...MONTHS, [NOV]: [100, 15, []] })) as Any;
  for (const p of ['2026-08', '2026-09']) await c.record(p, [0, 300]);
  await c.update();
  await at<Any>('2026-12-10T05:00:00.000Z', () =>
    c.sale('2026-08-10', 3, 'Chính')
  );
  const [first, second] = [await rowOf(c, '2026-10'), await rowOf(c, NOV)];
  t.deepEqual(first.toCheck?.lines, ['37'], 'October has the question');
  t.deepEqual([second.status, second.toCheck], ['credit', undefined]);
  t.ok(
    second.ask.some((a: string) => a.includes('First file the return for')),
    'November says where the amount goes'
  );
  t.end();
});

for (const line of ['37', '38'] as const)
  test(`to check: more is stated for [${line}] than is named now`, async (t) => {
    const c = (await begin('old', { ...MONTHS, [NOV]: [15, 2000, []] })) as Any;
    for (const p of ['2026-08', '2026-09', '2026-10'])
      await c.record(p, [0, 300]);
    await c.update();
    const bills = await billsOf(c);
    await at<Any>('2026-12-10T05:00:00.000Z', () =>
      line === '37' ? c.sale('2026-08-10', 3, 'Chính') : c.bill('2026-08-10', 3)
    );
    await state(c, NOV, { [line]: '300000' });
    await book(
      c,
      '2026-12-15',
      '33311',
      '1121',
      Number((await rowOf(c, NOV)).unpaid)
    );
    t.equal((await rowOf(c, NOV)).status, 'paid', 'the case: stated and paid');
    // [37]: now more than August's credit, so it goes on August's own return.
    // [38]: that bill is cancelled.
    await at<Any>('2026-12-12T05:00:00.000Z', async () => {
      if (line === '37') return c.sale('2026-08-11', 2, 'Chính');
      const late = (await billsOf(c)).filter((x) => !bills.includes(x));
      t.equal(late.length, 1, 'the late bill');
      await (await c.fyo.doc.getDoc('PurchaseInvoice', late[0])).cancel();
    });
    const row = await rowOf(c, NOV);
    const { en = '', vi = '', pl = '' } = row.toCheck?.words ?? {};
    t.deepEqual([row.status, row.toCheck?.lines], ['toCheck', [line]]);
    t.ok(en.includes(`But the owner stated an amount for [${line}]`), en);
    t.notOk(en.includes('leaves out an amount'), 'the amount is in it');
    // Too much of [38] is too little tax; too much of [37] isn't.
    const isLate = line === '38';
    t.equal(en.includes('If the stated amount is too high, interest'), isLate);
    t.equal(vi.includes('Nếu số đã khai quá cao'), isLate);
    t.equal(pl.includes('Jeśli podana kwota jest za wysoka'), isLate);
    t.end();
  });

test('to check: what counts as answered', (t) => {
  const named = (more: Any = {}) => ({
    line: '37' as const,
    amounts: [{ period: '2026-08', amount: '300000' }],
    ...more,
  });
  const its = (value: string | null, more: Any = {}, now: Any = named()) =>
    ({ from: 'saved', value, since: null, namedNow: [now], ...more } as Any);
  for (const [name, choice, isOpen] of [
    ['all of it', its('300000'), false],
    ['0', its('0'), false],
    ['a part', its('1'), true],
    [
      'a question has no amount',
      its('300000', {}, named({ undecided: true })),
      true,
    ],
    ['the same, with 0', its('0', {}, named({ undecided: true })), true],
    ['changed since', its('0', { since: { more: [] } }), true],
    ['nothing stated', undefined, false],
    ['can’t be checked', { from: 'none', value: null }, true],
    [
      'saved, can’t be checked',
      its('300000', { saved: { unchecked: true } }),
      true,
    ],
  ] as [string, Any, boolean][])
    t.equal(isStatedOpen('37', choice), isOpen, name);
  t.end();
});

test('close', async (t) => {
  await closeAll();
  t.end();
});
