/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 403: VAT on imports in the [22] of a later return, by the tax
 * calendar's rule of what each month was filed and paid with, and what a
 * month takes back. Synthetic companies, amounts in million đồng.
 */
import { importVatEffect } from 'models/baseModels/Tax/importVat';
import test from 'tape';
import { parseUnits } from '../decimal';
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';
import { importVatOf } from '../vat/importVat';
import { importVatIssues } from '../vat/importVatReturn';
import {
  creditAfter,
  importVatBefore,
  takenBackIn,
} from '../vat/importVatBefore';
import { company, MONTHLY } from './carCompany381';
import { Any, closeAll } from './vatCompany287';

const M = 1e6;
type Company = Awaited<ReturnType<typeof company>>;

const customs = async (c: Company, date: string, vat: number) => {
  await c.entry(date, [
    ['1331', vat],
    ['33312', -vat],
  ]);
  await c.entry(date, [
    ['33312', vat],
    ['1121', -vat],
  ]);
};
const back = (c: Company, date: string, vat: number) =>
  c.entry(date, [
    ['33312', vat],
    ['1331', -vat],
  ]);
const pay = (c: Company, date: string, vat: number) =>
  c.entry(date, [
    ['33311', vat],
    ['1121', -vat],
  ]);
const own = (c: Company, date: string, vat: number) =>
  c.buy([[vat * 10, 1, '6422']], date);

/**
 * [22], [40] and [43]; what is said of [22]; and what isn't on the return.
 * Without [43] given no amount is named where it can depend on it
 * (testImportVatAsk43): `38` and `missing` are what [43] = 0 gives then.
 */
async function read(c: Company, period: string, more: Any = {}) {
  const run = async (args: Any) => {
    const r = (await invokeAgentTool(c.fyo, 'get_vat_return', args))
      .result as Any;
    const of = (code: string) => r.issues.find((i: Any) => i.code === code);
    return {
      r,
      in22: of('IMPORT_VAT_IN_22'),
      off: of('IMPORT_VAT_NOT_ON_RETURN'),
    };
  };
  const { r, in22, off } = await run({ period, ...more });
  const given =
    in22?.asks43 || off?.asks43
      ? await run({ period, carriedForwardIn: '0', ...more })
      : null;
  const said = [
    [/^\[22\] has VAT paid at customs/, 'has'],
    [/^\[22\] has VAT on imports .* customs isn’t paid for/, 'soon'],
    [/Give your agent \[43\] of the return you filed/, '43'],
    [/^The books have (\d+)\.00 of VAT paid at customs/, 'books'],
    [/neither in \[24\] nor in \[22\].* (\d+)\.00 at most, in \[38\]/, '38'],
  ] as [RegExp, string][];
  const words = (issue: Any, which = said) =>
    which.flatMap(([re, name]) => {
      const m = issue && re.exec(issue.message);
      return m ? [m[1] ? `${name} ${Number(m[1]) / M}` : name] : [];
    });
  const names = given ? given.off : off;
  return {
    figures: ['22', '40', '43'].map(
      (id) => Number(r.indicators.find((i: Any) => i.id === id).value) / M
    ),
    in22: [
      ...words(in22),
      ...(in22 && given ? words(given.in22, said.slice(-1)) : []),
    ],
    missing: names ? Number(names.amount) / M : 0,
  };
}

test('403: a later [22] after months that were paid as shown', async (t) => {
  const c = await company(MONTHLY);
  for (const [date, vat] of [
    ['2026-08-05', 50],
    ['2026-09-05', 60],
    ['2026-10-05', 20],
    ['2026-11-05', 70],
  ] as [string, number][])
    await c.sell(vat, date);
  await customs(c, '2026-08-10', 33);
  await pay(c, '2026-09-18', 50);
  await pay(c, '2026-10-18', 60);
  let r = await read(c, '2026-11');
  t.deepEqual(r.figures, [13, 57, 0], 'the figures stay the books’');
  t.deepEqual(r.in22, ['has', '43', '38 33'], '13 is in it, 33 to deduct');
  // The second half stays, or nothing would say 33 any more.
  r = await read(c, '2026-11', { carriedForwardIn: '0' });
  t.deepEqual(
    [r.figures[1], r.in22],
    [70, ['books 33', '38 33']],
    '[43] given'
  );
  r = await read(c, '2026-11', {
    carriedForwardIn: '0',
    adjustmentUp: String(33 * M),
  });
  t.deepEqual([r.figures[1], r.in22], [37, []], 'and [38]: nothing more');
  await closeAll();
  t.end();
});

test('403: a return that was filed with it in [22] used it up', async (t) => {
  const c = await company(MONTHLY);
  await c.sell(50, '2026-08-05');
  await customs(c, '2026-08-10', 33);
  await pay(c, '2026-09-15', 50);
  await c.sell(20, '2026-10-05');
  await c.sell(70, '2026-11-05');
  const oct = await read(c, '2026-10');
  t.deepEqual(oct.figures, [33, 0, 13]);
  t.deepEqual(oct.in22, ['has', '43', '38 33']);
  const nov = await read(c, '2026-11');
  t.deepEqual(nov.figures, [13, 57, 0]);
  t.deepEqual(nov.in22, ['has', '43', '38 13'], 'October took 20 of it');
  await closeAll();
  t.end();
});

test('403: paid with that VAT added: nothing is left to say', async (t) => {
  const c = await company(MONTHLY);
  await c.sell(50, '2026-08-05');
  await customs(c, '2026-08-10', 33);
  await pay(c, '2026-09-18', 17);
  await own(c, '2026-09-20', 5);
  for (const period of ['2026-09', '2026-10'])
    t.deepEqual((await read(c, period)).in22, [], period);
  t.deepEqual((await read(c, '2026-10')).figures, [5, 0, 5]);
  const given = await read(c, '2026-10', { carriedForwardIn: String(5 * M) });
  t.deepEqual(given.in22, [], 'nor with [43] given: August’s return had it');
  await closeAll();
  t.end();
});

test('403: a car over the limit beside it, its entry posted or not', async (t) => {
  for (const who of ['plain', 'car', 'posted']) {
    const c = await company(MONTHLY);
    const bill = await c.buy([[who === 'plain' ? 1600 : 2000]]);
    if (who !== 'plain') await c.answer(bill, [2000], { filed: null });
    if (who === 'posted')
      await c.entry(
        '2026-08-31',
        [
          ['2111', 40],
          ['1331', -40],
        ],
        [bill]
      );
    await c.sell(200, '2026-08-10');
    await customs(c, '2026-08-12', 33);
    await pay(c, '2026-09-18', 40);
    await own(c, '2026-09-20', 50);
    const r = await read(c, '2026-10');
    t.equal(r.figures[0], 83, `${who}: 50 of its own, and 33`);
    t.deepEqual(r.in22, ['has', '43', '38 33'], `${who}: the 33 is named`);
  }
  await closeAll();
  t.end();
});

test('403: what is taken back comes off once, whatever [22] went down by', async (t) => {
  // September books 12 and takes back August's 10: always 2 between them.
  for (const [credit, i22] of [
    [40, 30],
    [4, 0],
    [0, 0],
  ]) {
    const c = await company(MONTHLY);
    await customs(c, '2026-08-10', 10);
    if (credit > 10) await own(c, '2026-08-11', credit - 10);
    else await c.sell(10 - credit, '2026-08-12');
    await customs(c, '2026-09-10', 12);
    await back(c, '2026-09-20', 10);
    const r = await read(c, '2026-09');
    t.deepEqual(
      [r.figures[0], r.missing, r.in22],
      [i22, 2, []],
      `a credit of ${credit}`
    );
    const given = await read(c, '2026-09', {
      carriedForwardIn: String(credit * M),
    });
    t.deepEqual(
      [given.figures[0], given.missing],
      [credit, 2],
      '[43] given: it goes down by nothing'
    );
  }
  await closeAll();
  t.end();
});

test('403: booked and undone in its own month: [22] stays', async (t) => {
  for (const [label, before, want] of [
    ['none like it before', 7, 37],
    ['one like it before: it can be that one', 10, 30],
  ] as [string, number, number][]) {
    const c = await company(MONTHLY);
    await own(c, '2026-08-11', 30);
    await customs(c, '2026-08-10', before);
    await customs(c, '2026-09-10', 10);
    await back(c, '2026-09-20', 10);
    await c.sell(50, '2026-09-25');
    const r = await read(c, '2026-09');
    t.deepEqual(r.figures, [want, 50 - want, 0], label);
    const got = (
      await invokeAgentTool(c.fyo, 'get_tax_calendar', {
        asOf: '2026-10-10',
        horizon: '13weeks',
      })
    ).result as Any;
    const item = got.obligations.find((o: Any) => o.id === 'vn-vat-2026-09');
    // It shows the highest: August's own 7 can be on no return.
    t.deepEqual(
      [item.amount, item.importVat?.byTheReturn ?? item.amount].map(
        (x) => Number(x) / M
      ),
      [20, 50 - want],
      `${label}: the calendar as well`
    );
  }
  await closeAll();
  t.end();
});

test('403: taken back after a return had it: the calendar too', async (t) => {
  for (const who of ['plain', 'car'])
    for (const [off, due] of [
      [33, 83],
      [10, 60],
    ]) {
      const c = await company(MONTHLY);
      const bill = await c.buy([[who === 'car' ? 2000 : 1600]]);
      if (who === 'car') await c.answer(bill, [2000], { filed: null });
      await c.sell(200, '2026-08-10');
      await customs(c, '2026-08-12', 33);
      await pay(c, '2026-09-15', 7);
      await own(c, '2026-09-20', 50);
      await c.sell(100, '2026-10-10');
      await back(c, '2026-10-20', off);
      const name = `${who}, ${off} back`;
      t.equal((await read(c, '2026-10')).figures[1], due, `${name}: return`);
      for (const day of ['2026-10-25', '2026-11-05'])
        t.equal((await c.calendar(day)).due('2026-10'), due, `${name}: ${day}`);
      const got = (
        await invokeAgentTool(c.fyo, 'get_tax_calendar', {
          asOf: '2026-11-05',
          horizon: '13weeks',
        })
      ).result as Any;
      const item = got.obligations.find((o: Any) => o.id === 'vn-vat-2026-10');
      t.notOk(/was taken back/.test(JSON.stringify(item)), 'nothing to add');
      // The next month starts from there: nothing goes down twice.
      await c.sell(20, '2026-11-10');
      t.equal((await c.calendar('2026-12-05')).due('2026-11'), 20, name);
    }
  await closeAll();
  t.end();
});

test('403: a part taken back in its own month: the next [22] has all of the rest', async (t) => {
  // August's [22] of 30 goes down by the 10, so its credit is 20.
  const c = await company(MONTHLY);
  await own(c, '2026-07-06', 30);
  await customs(c, '2026-08-10', 40);
  await back(c, '2026-08-20', 10);
  await c.sell(110, '2026-09-05');
  t.deepEqual((await read(c, '2026-08')).figures, [20, 0, 20]);
  const r = await read(c, '2026-09');
  t.deepEqual(r.figures, [60, 50, 0]);
  // 60 less the credit of 20. But only 30 are paid and still in the books: 40
  // would be too much if August was filed with its own credit of 30.
  t.deepEqual(r.in22, ['has', '43', '38 30'], 'the lower of the two');
  await closeAll();
  t.end();
});

test('403: what a month takes back comes off [38] once', async (t) => {
  const seen = async (c: Company, period: string) => {
    const [books, given] = [
      await read(c, period),
      await read(c, period, { carriedForwardIn: '0' }),
    ];
    return [books.in22, books.missing, given.in22, given.missing];
  };
  // August is filed and paid as shown, so its 33 at customs are in no return.
  for (const [of, left] of [
    [33, 0],
    [13, 20],
  ]) {
    const c = await company(MONTHLY);
    await c.sell(40, '2026-08-10');
    await customs(c, '2026-08-12', 33);
    await pay(c, '2026-09-15', 40);
    await back(c, '2026-10-05', of);
    // [43] is asked for once, beside what is taken back.
    const some = (...ask: string[]) =>
      left ? ['has', ...ask, `38 ${left}`] : [];
    const given = left ? [`books ${left}`, `38 ${left}`] : [];
    t.deepEqual(
      await seen(c, '2026-10'),
      [some(), -of, given, -of],
      `${of} back`
    );
    t.deepEqual(
      await seen(c, '2026-11'),
      [some('43'), 0, given, 0],
      'and after it'
    );
  }
  // 44 were never paid at customs: they were not in what can be deducted.
  let c = await company(MONTHLY);
  await c.sell(40, '2026-08-10');
  await customs(c, '2026-08-12', 26);
  await pay(c, '2026-09-15', 40);
  await c.entry('2026-09-10', [
    ['1331', 44],
    ['33312', -44],
  ]);
  await back(c, '2026-10-05', 44);
  const all = [['has', '43', '38 26'], 0, ['books 26', '38 26'], 0];
  t.deepEqual(await seen(c, '2026-10'), all, 'an unpaid one: the 26 stay');
  t.deepEqual(await seen(c, '2026-11'), all);
  // What is paid in September is September's own, whichever import it pays.
  c = await company(MONTHLY);
  await c.sell(40, '2026-08-10');
  await c.entry('2026-08-12', [
    ['1331', 92],
    ['33312', -92],
  ]);
  await pay(c, '2026-09-15', 40);
  await customs(c, '2026-09-20', 30);
  const { in22, missing } = await read(c, '2026-09', { carriedForwardIn: '0' });
  t.deepEqual([in22, missing], [[], 30], 'and not in [38] as well');
  // Taken back and booked in one month: off what it adds, so not off [38].
  c = await company(MONTHLY);
  await c.sell(40, '2026-08-10');
  await customs(c, '2026-08-12', 33);
  await pay(c, '2026-09-15', 40);
  await back(c, '2026-10-05', 33);
  await customs(c, '2026-10-20', 50);
  const oct = await read(c, '2026-10', { carriedForwardIn: '0' });
  const of38 = Number(/38 (\d+)/.exec(oct.in22.join())?.[1] ?? 0);
  t.equal(oct.missing + of38, 50, `${oct.missing} and ${of38}: 50 are left`);
  await closeAll();
  t.end();
});

test('403: of what is taken back only what no return had comes off', async (t) => {
  // August is paid with its 33 added; September as shown, so its 20 are left.
  let c = await company(MONTHLY);
  await c.sell(40, '2026-08-10');
  await customs(c, '2026-08-12', 33);
  await pay(c, '2026-09-15', 7);
  await c.sell(40, '2026-09-10');
  await customs(c, '2026-09-12', 20);
  await pay(c, '2026-10-15', 40);
  const given = { carriedForwardIn: '0' };
  t.deepEqual((await read(c, '2026-11', given)).in22, ['books 20', '38 20']);
  await back(c, '2026-11-05', 10);
  t.deepEqual((await read(c, '2026-11')).in22, ['has', '38 10']);
  await back(c, '2026-11-06', 10);
  const nov = await read(c, '2026-11', given);
  t.deepEqual([nov.in22, nov.missing], [[], -20], 'the 33 are not offered');
  t.deepEqual((await read(c, '2026-11')).in22, [], 'nor off the books');
  // A part taken back in its own month, and then more is paid: 30 and 15.
  c = await company(MONTHLY);
  await own(c, '2026-07-06', 30);
  await customs(c, '2026-08-10', 40);
  await back(c, '2026-08-20', 10);
  await customs(c, '2026-09-10', 15);
  const sep = await read(c, '2026-09', given);
  t.deepEqual(
    [sep.in22, sep.missing],
    [['books 30', '38 30'], 15],
    '45 in all'
  );
  await closeAll();
  t.end();
});

test('403: the entries that are named are still in the books', async (t) => {
  const c = await company(MONTHLY);
  await customs(c, '2026-08-12', 26);
  await c.entry('2026-09-10', [
    ['1331', 44],
    ['33312', -44],
  ]);
  const named = async () =>
    (
      (await invokeAgentTool(c.fyo, 'get_vat_return', { period: '2026-10' }))
        .result as Any
    ).issues.find((i: Any) => i.code === 'IMPORT_VAT_IN_22').entries.length;
  t.equal(await named(), 2, 'also the one that customs isn’t paid for');
  await back(c, '2026-10-05', 44);
  t.equal(await named(), 1, 'not the one that was taken back');
  await closeAll();
  t.end();
});

test('403: taken back while an earlier month was still unpaid', async (t) => {
  // wo1's case: August's 40 is paid on 12 October, so the 33 were in no return.
  for (const who of ['plain', 'car']) {
    const c = await company(MONTHLY);
    const bill = await c.buy([[who === 'car' ? 2000 : 1600]]);
    if (who === 'car') await c.answer(bill, [2000], { filed: null });
    await c.sell(200, '2026-08-10');
    await customs(c, '2026-08-12', 33);
    await own(c, '2026-09-20', 50);
    await back(c, '2026-10-05', 33);
    await pay(c, '2026-10-12', 40);
    const r = await read(c, '2026-11');
    t.deepEqual(r.figures, [50, 0, 50], `${who}: September's 50`);
    t.deepEqual(r.in22, [], `${who}: nothing is left to deduct`);
  }
  await closeAll();
  t.end();
});

test('403: taken off a credit that never had it: give [43]', async (t) => {
  // August's 40 isn't paid at customs, and 10 of it goes back.
  const c = await company(MONTHLY);
  await own(c, '2026-07-06', 30);
  await c.entry('2026-08-10', [
    ['1331', 40],
    ['33312', -40],
  ]);
  await back(c, '2026-08-20', 10);
  const said = async (more: Any = {}) => {
    const r = (
      await invokeAgentTool(c.fyo, 'get_vat_return', {
        period: '2026-08',
        ...more,
      })
    ).result as Any;
    const i = r.issues.find((x: Any) => x.code === 'IMPORT_VAT_NOT_ON_RETURN');
    return [i.unpaid, /depends on \[43\] of the return/.test(i.message)];
  };
  t.deepEqual(await said(), [undefined, true], '[22] is 20, not 30');
  t.deepEqual(
    await said({ carriedForwardIn: String(30 * M) }),
    ['30000000.00', false],
    'and once it is given, no more'
  );
  await closeAll();
  t.end();
});

test('403: more taken back than there is credit', (t) => {
  const x = (m: number) => parseUnits(String(m))!;
  const after = (back: number, imported: number, left: number, of: number) => {
    const r = creditAfter(
      x(back),
      { imported: x(imported), left: x(left) },
      x(of)
    );
    return [r.off, r.imported, r.lowered].map((v) => Number(v / x(1)));
  };
  t.deepEqual(after(33, 40, 40, 63), [33, 7, 0], 'in no return: from that');
  t.deepEqual(after(33, 10, 10, 63), [33, 0, 23], '23 was in one');
  t.deepEqual(after(33, 0, 0, 20), [20, 0, 20], 'no more than the credit');
  t.deepEqual(after(33, 0, 0, -5), [0, 0, 0], 'none');
  t.deepEqual(after(33, 0, 33, 50), [33, 0, 0], 'behind tax that is unpaid');
  t.deepEqual(after(33, 0, -5, 50), [33, 0, 33], 'more was off before');
  t.end();
});

test('403: what a month took back was not in its return', async (t) => {
  // September's [22] has 30 of August's 40: 20 to pay, or 50 without it.
  for (const [paid, left] of [
    [20, 20],
    [50, 50],
  ]) {
    const c = await company(MONTHLY);
    await customs(c, '2026-08-10', 40);
    await c.sell(50, '2026-09-05');
    await back(c, '2026-09-20', 10);
    t.deepEqual((await read(c, '2026-09')).figures, [30, 20, 0]);
    await pay(c, '2026-10-15', paid);
    await customs(c, '2026-10-20', 20);
    const r = await read(c, '2026-11');
    t.deepEqual(r.figures, [left, 0, left], `${paid} paid`);
    t.deepEqual(r.in22, ['has', '43', `38 ${left}`], `${paid} paid`);
  }
  await closeAll();
  t.end();
});

test('403: a new import of the amount that was taken back', async (t) => {
  // It isn't the undoing of that: a đồng more or less must not matter.
  for (const again of [33, 34])
    for (const month of ['09', '10']) {
      const c = await company(MONTHLY);
      await own(c, '2026-08-01', 100);
      await customs(c, '2026-08-10', 33);
      await back(c, '2026-09-20', 33);
      await customs(c, `2026-${month}-25`, again);
      await back(c, '2026-10-26', 10);
      const name = `${again} in month ${month}`;
      t.equal((await read(c, '2026-09')).figures[0], 100, `${name}: September`);
      t.equal(
        (await read(c, '2026-10')).figures[0],
        month === '09' ? 90 + again : 90,
        `${name}: October`
      );
    }
  await closeAll();
  t.end();
});

test('403: customs pays a part back', async (t) => {
  const c = await company(MONTHLY);
  await customs(c, '2026-08-10', 33);
  await c.entry('2026-08-20', [
    ['1121', 10],
    ['33312', -10],
  ]);
  t.equal((await read(c, '2026-08')).missing, 23, 'that part isn’t paid now');
  await closeAll();
  t.end();
});

test('403: an opening books nothing', async (t) => {
  const c = await company(MONTHLY);
  const doc = c.fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Opening Entry',
    date: dateFromISO('2026-08-01'),
    accounts: [
      { account: c.acc('1331'), debit: c.fyo.pesa(40 * M) },
      { account: c.acc('33312'), credit: c.fyo.pesa(40 * M) },
    ],
  } as Any) as Any;
  await doc.sync();
  await doc.submit();
  const vat = await importVatOf(c.fyo, '2026-08-31');
  t.deepEqual([vat?.booked, vat?.unpaidOn('2026-08-31')], [[], []]);
  await closeAll();
  t.end();
});

test('403: a refund and a car: off what [22] has without the car', async (t) => {
  const c = await company(MONTHLY);
  const bill = await c.buy([[2000]]);
  await c.answer(bill, [2000], { filed: null });
  await c.entry('2026-09-10', [
    ['1121', 190],
    ['1331', -190],
  ]);
  const r = (
    await invokeAgentTool(c.fyo, 'get_vat_return', {
      period: '2026-09',
    })
  ).result as Any;
  const said = r.issues.find((i: Any) => i.code === 'VAT_OFF_1331_IN_PERIOD');
  t.deepEqual(
    [said.takenOff22, said.beyond22].map((x) => Number(x) / M),
    [160, 30],
    '200, less 40 for the car; 30 is more than that'
  );
  await closeAll();
  t.end();
});

test('403: a template is refused in Vietnam only', async (t) => {
  const c = await company(MONTHLY);
  const rows = [{ account: c.acc('33312'), rate: 10 }] as Any;
  const settings = c.fyo.singles.SystemSettings as Any;
  t.equal(await importVatEffect(c.fyo, rows), 'adds');
  const was = settings.countryCode;
  settings.countryCode = 'in';
  try {
    t.equal(await importVatEffect(c.fyo, rows), null, 'an account 33312 there');
  } finally {
    settings.countryCode = was;
  }
  await closeAll();
  t.end();
});

test('403: which entry was undone', (t) => {
  const x = (m: number) => parseUnits(String(m))!;
  const off = (opening: boolean, ...parts: [string, number][]) =>
    Number(
      takenBackIn(
        parts.map(([date, m], k) => ({ entry: `JV-${k}`, date, amount: x(m) })),
        '2026-09-01',
        '2026-09-30',
        opening
      ) / x(1)
    );
  const [put, undone]: [string, number][] = [
    ['2026-09-10', 40],
    ['2026-09-20', -40],
  ];
  t.equal(off(false, put, undone), 0, 'the month’s own');
  t.equal(off(true, put, undone), 40, 'or one in the opening');
  t.equal(off(false, ['2026-08-10', 40], put, undone), 40, 'or August’s');
  t.equal(off(false, ['2026-09-21', 40], undone), 40, 'not one booked later');
  t.equal(off(false, put, undone, ['2026-09-25', -40]), 40, 'once for each');
  t.equal(off(false, put, ['2026-09-20', -33]), 33, 'another amount');
  t.equal(off(false, put, undone, ['2026-10-02', -40]), 0, 'its days only');
  t.end();
});

test('403: a period without a return', async (t) => {
  const x = (m: number) => parseUnits(String(m))!;
  /** 33 booked on a day; `lost` has no return; what the others show. */
  const by = async (day: string, lost: string, shown: [number, number][]) => {
    const part = { entry: 'JV-1', date: day, amount: x(33) };
    const r = await importVatBefore(
      {
        booked: [part],
        deductible: [part],
        unpaidOn: () => [],
        careful: { deductible: [part], unpaidOn: () => [] },
        alone: () => true,
        notRepaid: () => x(0),
      },
      {
        periods: ['07', '08', '09'].map((m) => ({
          key: `2026-${m}`,
          from: `2026-${m}-01`,
          to: `2026-${m}-30`,
        })),
        read: async (key) => {
          const [amount, net22] = shown[Number(key.slice(6)) - 7];
          return key === lost ? null : { amount: x(amount), net22: x(net22) };
        },
        from: '2026-10-01',
        net22: x(33),
        payments: [],
        corrections: [],
        opening: false,
      }
    );
    return [r.unknown, Number(r.in22 / x(1)), Number(r.left / x(1))];
  };
  // Nothing sold: the credit goes on.
  const idle: [number, number][] = [
    [0, 0],
    [-33, 33],
    [-33, 33],
  ];
  t.deepEqual(await by('2026-07-10', '', idle), [null, 33, 33], 'none lost');
  t.deepEqual(
    (await by('2026-07-10', '2026-08', idle))[0],
    '2026-08',
    'its return could have had it: the amount can’t be told'
  );
  t.deepEqual(
    await by('2026-08-10', '2026-07', idle),
    [null, 33, 33],
    'nothing was booked by then: it can be told'
  );
  t.deepEqual(
    await by('2026-07-10', '2026-08', [
      [0, 0],
      [-33, 33],
      [7, 33],
    ]),
    [null, 0, 0],
    'all used up since: nothing is left to tell'
  );
  t.end();
});

test('403: what is said then, and when [22] went down', async (t) => {
  const c = await company(MONTHLY);
  await customs(c, '2026-08-10', 33);
  const x = (m: number) => parseUnits(String(m * M))!;
  const said = (more: Any) =>
    importVatIssues(c.fyo, {
      from: '2026-10-01',
      to: '2026-10-31',
      inputs: [c.acc('1331')],
      foreign: false,
      v22: x(33),
      v40: x(0),
      tie: x(0),
      from22: true,
      given43: false,
      given38: false,
      off22: x(0),
      before: () =>
        Promise.resolve({ in22: x(33), left: x(33), unknown: '2026-09' }),
      ...more,
    } as Any);
  const say = async (more: Any) =>
    (await said(more)).map((i) => i.message).join(' ');
  const ask = /^Ask your accountant whether the returns you filed have all/;
  const open = await say({});
  t.match(
    open,
    /can’t work out its return for 2026-09\. Give your agent \[43\]/
  );
  t.doesNotMatch(open, /\[38\]/, 'not before it is given');
  const [issue] = await said({});
  t.equal(issue.cannotTell, '2026-09');
  t.doesNotMatch(JSON.stringify(issue), /33000000/, 'no amount anywhere');
  t.match(
    await say({ from22: false, given43: true }),
    ask,
    '[43] given: that alone'
  );
  t.equal(
    await say({ from22: false, given43: true, given38: true }),
    '',
    'and [38]: nothing'
  );
  await customs(c, '2026-09-10', 12);
  const off = async () =>
    (
      (await invokeAgentTool(c.fyo, 'get_vat_return', { period: '2026-09' }))
        .result as Any
    ).issues.find((i: Any) => i.code === 'IMPORT_VAT_NOT_ON_RETURN').message;
  const asks = /depends on \[43\] of the return you filed/;
  t.doesNotMatch(await off(), asks, 'nothing taken back');
  await back(c, '2026-09-20', 33);
  t.match(await off(), asks, 'taken back: [43] first');
  await closeAll();
  t.end();
});

test('close', closeAll);
