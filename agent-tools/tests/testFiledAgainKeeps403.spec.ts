/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 403: a return that is made again with the same [37] or [38] keeps what
 * it took in. What came up since then is what the next return names, not what
 * was settled before. The sum is the same either way; the document isn't.
 * With and without customs papers. Amounts in million đồng.
 */
import test from 'tape';
import { money } from '../finance/tax/common';
import type { FiledReturn, FiledRow } from '../vat/filedReturns';
import { importsMoved } from '../vat/filedLater';
import { company, MONTHLY } from './carCompany381';
import { importOf, KINDS } from './importTwice403';
import { Any, closeAll } from './vatCompany287';
import { Company, fileSaid as file } from './vatFiled403';

type Figures = Record<string, number>;
const AGAIN: Record<string, string> = {
  // By August's last day, 21 September 2026, and after it.
  resent: '2026-09-18',
  supplementary: '2026-09-25',
};

/** What a return names: [period, for [38], for [37]], and VAT on imports. */
async function says(c: Company, period: string) {
  const { ret } = await c.read(period);
  const of = (code: RegExp) =>
    (ret.issues as Any[]).filter((x) => code.test(x.code));
  return {
    later: of(/^FILED_LATER$/).flatMap((x) =>
      x.periods.map((p: Any) => [
        p.period,
        Number(p.favour) / 1e6,
        Number(p.against) / 1e6,
      ])
    ),
    imports: of(/^IMPORT_VAT_(LEFT_OUT|IN_22|WHICH_RETURN)$/).length,
  };
}

const start = async (t: test.Test) => {
  const c = await company(MONTHLY);
  const save = async (period: string, f: Figures, more: Any = {}) => {
    const on = period === '2026-08' ? { filedOn: '2026-09-12' } : {};
    const r = await file(c, period, f, { ...on, ...more });
    t.equal(r.status, 200, `${period} recorded ${r.payload?.error ?? ''}`);
  };
  return { c, save };
};
const bill = (c: Company, vat: number) =>
  c.buy([[vat * 10, 1, '6422']], '2026-07-20');

for (const kind of KINDS)
  for (const [again, filedOn] of Object.entries(AGAIN)) {
    const name = `403 again, ${kind}, ${again}`;
    const more = { kind: again, record: 2, filedOn };

    test(`${name}: [38] of an import stays its own`, async (t) => {
      for (const [now, left] of [
        [10, 7],
        [12, 5],
        [17, 0],
      ]) {
        const { c, save } = await start(t);
        await importOf(c, kind, 1, '2026-07-10');
        await save('2026-07', { '40': 0, '43': 0, '24a': 0 });
        const f = { '40': 0, '24a': 0 };
        await save('2026-08', { ...f, '43': 10, '38': 10 });
        await bill(c, 7);
        await save('2026-08', { ...f, '43': now, '38': now }, more);
        t.deepEqual(
          await says(c, '2026-09'),
          {
            later: [
              ...(left ? [['2026-07', left, 0]] : []),
              // The [22] that goes on is of the first one.
              ...(again === 'supplementary' && now > 10
                ? [['2026-08', now - 10, 0]]
                : []),
            ],
            imports: 0,
          },
          `[38] is ${now}: what is left is of the bill`
        );
        await closeAll();
      }
      t.end();
    });

    test(`${name}: [38] of a bill stays its own`, async (t) => {
      const { c, save } = await start(t);
      await c.buy([[10, 1, '6422']], '2026-07-02');
      await save('2026-07', { '40': 0, '43': 1, '24a': 0 });
      await bill(c, 7);
      await save('2026-08', { '40': 0, '43': 8, '38': 7 });
      await importOf(c, kind, 1, '2026-07-10');
      const f = { '40': 0, '43': 8, '24a': 0, '38': 7 };
      await save('2026-08', f, more);
      const { later, imports } = await says(c, '2026-09');
      t.deepEqual(later, [], 'the bill is settled');
      t.equal(imports, 1, 'the import is named');
      await closeAll();
      t.end();
    });

    test(`${name}: [37] of an import stays its own`, async (t) => {
      const { c, save } = await start(t);
      const its = await importOf(c, kind, 1, '2026-07-10');
      await save('2026-07', { '40': 0, '43': 10, '24a': 10 });
      await its.cancel();
      const f = { '40': 0, '43': 0, '24a': 0, '37': 10 };
      await save('2026-08', f);
      await c.sell(7, '2026-07-21');
      await save('2026-08', f, more);
      t.deepEqual(await says(c, '2026-09'), {
        later: [['2026-07', 0, 7]],
        imports: 0,
      });
      await closeAll();
      t.end();
    });
  }

const AFTER = { kind: 'supplementary', filedOn: '2026-10-25' };
/** July and August recorded, and September with [38] for what was late. */
const september = (f: Figures) => ({ '40': 0, '24a': 0, '43': f['38'], ...f });

test('403 again: [38] of a later month’s bill stays its own', async (t) => {
  const { c, save } = await start(t);
  await c.buy([[10, 1, '6422']], '2026-07-02');
  await save('2026-07', { '40': 0, '43': 1, '24a': 0 });
  await save('2026-08', { '40': 0, '43': 1, '24a': 0 });
  await c.buy([[50, 1, '6422']], '2026-08-20');
  const f = september({ '38': 5, '43': 6 });
  await save('2026-09', f, { filedOn: '2026-10-12' });
  await bill(c, 5);
  await save('2026-09', f, { ...AFTER, record: 3 });
  t.deepEqual(
    (await says(c, '2026-10')).later,
    [['2026-07', 5, 0]],
    'August’s was settled; July’s came in since'
  );
  await closeAll();
  t.end();
});

test('403 again: an import that got its papers since keeps its [38]', async (t) => {
  const { c, save } = await start(t);
  const plain = await importOf(c, 'plain', 1, '2026-07-10');
  await save('2026-07', { '40': 0, '43': 0, '24a': 0 });
  const f = { '40': 0, '43': 10, '24a': 0, '38': 10 };
  await save('2026-08', f);
  await plain.cancel();
  await importOf(c, 'declared', 1, '2026-07-10');
  await bill(c, 10);
  const more = {
    kind: 'supplementary',
    record: 2,
    filedOn: '2026-09-25',
    first: 'customs',
  };
  await save('2026-08', f, more);
  t.deepEqual(await says(c, '2026-09'), {
    later: [['2026-07', 10, 0]],
    imports: 0,
  });
  await closeAll();
  t.end();
});

test('403 again: an import without papers keeps its [38] beside one with', async (t) => {
  const { c, save } = await start(t);
  await importOf(c, 'plain', 1, '2026-07-10');
  await save('2026-07', { '40': 0, '43': 0, '24a': 0 });
  const f = { '40': 0, '43': 10, '24a': 0, '38': 10 };
  await save('2026-08', f);
  await importOf(c, 'declared', 1, '2026-07-12');
  const more = { kind: 'supplementary', record: 2, filedOn: '2026-09-25' };
  await save('2026-08', f, more);
  const { ret } = await c.read('2026-09');
  t.deepEqual(
    (ret.issues as Any[])
      .map((x) => x.code)
      .filter((x) => /^IMPORT_VAT_(LEFT_OUT|IN_22)$/.test(x)),
    ['IMPORT_VAT_LEFT_OUT'],
    'only the one with papers is named'
  );
  await closeAll();
  t.end();
});

test('403 again: what is said of a part names the import that had it', async (t) => {
  const { c, save } = await start(t);
  await importOf(c, 'plain', 1, '2026-07-10');
  await save('2026-07', { '40': 0, '43': 0, '24a': 0 });
  const f = { '40': 0, '43': 10, '24a': 0, '38': 10 };
  await save('2026-08', f);
  await importOf(c, 'declared', 1, '2026-07-12');
  await importOf(c, 'plain', 2, '2026-07-14');
  const more = { kind: 'supplementary', record: 2, filedOn: '2026-09-25' };
  await save('2026-08', f, more);
  const { ret } = await c.read('2026-09');
  const of = (code: string) =>
    (ret.issues as Any[]).find((x) => x.code === code)?.message ?? '';
  t.match(of('IMPORT_VAT_LEFT_OUT'), /10000000\.00/, 'the one with papers');
  t.match(
    of('IMPORT_VAT_IN_22'),
    /named 20000000\.00 for \[38\] .*, and 10000000\.00 of it was filed there/,
    'the one that was settled was without papers'
  );
  await closeAll();
  t.end();
});

test('403 again: [38] of an import that was only asked about stays its own', async (t) => {
  const { c, save } = await start(t);
  await importOf(c, 'declared', 1, '2026-07-10');
  await importOf(c, 'declared', 2, '2026-07-12');
  // One of the two is on July's return, and Pacioli can't tell which.
  await save('2026-07', { '40': 0, '43': 10, '24a': 10 });
  const f = { '40': 0, '43': 20, '24a': 0, '38': 10 };
  await save('2026-08', f);
  await bill(c, 10);
  const more = { kind: 'supplementary', record: 2, filedOn: '2026-09-25' };
  await save('2026-08', f, more);
  const got = await says(c, '2026-09');
  t.deepEqual(got.later, [['2026-07', 10, 0]], 'the bill is named');
  await closeAll();
  t.end();
});

test('403 again: only what is left of an import counts for an exact amount', async (t) => {
  for (const [again, filedOn] of Object.entries(AGAIN)) {
    const { c, save } = await start(t);
    await importOf(c, 'declared', 1, '2026-07-10');
    await save('2026-07', { '40': 0, '43': 0, '24a': 0 });
    const f = { '40': 0, '24a': 0 };
    await save('2026-08', { ...f, '43': 4, '38': 4 });
    await bill(c, 7);
    // 6 more: the rest of the import, not 6 of 10 of anything.
    const more = {
      kind: again,
      record: 2,
      filedOn,
      first: 'customs',
    };
    await save('2026-08', { ...f, '43': 10, '38': 10 }, more);
    t.deepEqual(
      await says(c, '2026-09'),
      {
        later: [
          ['2026-07', 7, 0],
          ...(again === 'supplementary' ? [['2026-08', 6, 0]] : []),
        ],
        imports: 0,
      },
      `${again}: what is left is the bill`
    );
    await closeAll();
  }
  t.end();
});

test('403 again: with less than before, it is read as new', async (t) => {
  const { c, save } = await start(t);
  await importOf(c, 'declared', 1, '2026-07-10');
  await save('2026-07', { '40': 0, '43': 0, '24a': 0 });
  const f = { '40': 0, '24a': 0 };
  await save('2026-08', { ...f, '43': 10, '38': 10 });
  await bill(c, 7);
  await save(
    '2026-08',
    { ...f, '43': 7, '38': 7 },
    { kind: 'supplementary', record: 2, filedOn: '2026-09-25', first: 'bills' }
  );
  const { later, imports } = await says(c, '2026-09');
  t.notOk(
    later.some(([period]) => period === '2026-07'),
    'just the bill’s 7: it was for the bill'
  );
  t.equal(imports, 1, 'the import is named');
  await closeAll();
  t.end();
});

// August's [38] is 10 for July's import; then a bill for July with 7 comes in,
// and August is recorded again: what September names of the bill, the import.
const AGAINS: [again: number[], of: [bill: number, rest: number]][] = [
  [[10], [7, 0]],
  // A mistake, and back: the record with the same amount says what it was for.
  [
    [7, 10],
    [7, 0],
  ],
  [
    [0, 10],
    [7, 0],
  ],
  // Less, and not just the bill's: as much of the import as fits.
  [[9.9], [7, 0.1]],
  [[8], [7, 2]],
  // The owner says so, also where it is exactly the bill's.
  [[7], [7, 3]],
];
for (const kind of KINDS)
  test(`403 again, ${kind}: recorded once or twice more`, async (t) => {
    for (const [again, [ofBill, rest]] of AGAINS) {
      const { c, save } = await start(t);
      await importOf(c, kind, 1, '2026-07-10');
      await save('2026-07', { '40': 0, '43': 0, '24a': 0 });
      await save('2026-08', { '40': 0, '43': 10, '24a': 0, '38': 10 });
      await bill(c, 7);
      let record = 1;
      for (const x of again)
        await save(
          '2026-08',
          { '40': 0, '43': x, '24a': 0, '38': x },
          {
            kind: 'supplementary',
            record: (record += 1),
            filedOn: '2026-09-25',
            first: 'customs',
          }
        );
      const { ret } = await c.read('2026-09');
      const issues = ret.issues as Any[];
      const july = issues
        .flatMap((x) => (x.code === 'FILED_LATER' ? x.periods : []))
        .find((x: Any) => x.period === '2026-07');
      const left = issues.find((x) => x.code === 'IMPORT_VAT_LEFT_OUT');
      const in22 = issues.find((x) => x.code === 'IMPORT_VAT_IN_22');
      t.deepEqual(
        [
          Number(july?.favour ?? 0) / 1e6,
          Number(left?.amount ?? in22?.in38 ?? 0) / 1e6,
        ],
        [ofBill, rest],
        `[38] 10, then ${again.join(', then ')}`
      );
      await closeAll();
    }
    t.end();
  });

test('403 again: with less, just an import that is new is taken for it', async (t) => {
  const { c, save } = await start(t);
  await c.buy([[10, 1, '6422']], '2026-07-02');
  await save('2026-07', { '40': 0, '43': 1, '24a': 0 });
  await bill(c, 12);
  await save('2026-08', { '40': 0, '43': 13, '24a': 0, '38': 12 });
  await importOf(c, 'plain', 1, '2026-07-10');
  await save(
    '2026-08',
    { '40': 0, '43': 11, '24a': 0, '38': 10 },
    {
      kind: 'supplementary',
      record: 2,
      filedOn: '2026-09-25',
      first: 'customs',
    }
  );
  const { later, imports } = await says(c, '2026-09');
  t.deepEqual(
    later.filter(([period]) => period === '2026-07'),
    [['2026-07', 12, 0]]
  );
  t.equal(imports, 0, 'the import is settled');
  await closeAll();
  t.end();
});

test('403 again: the same [37] is the same with a car’s part in it', (t) => {
  // [37] is 10 for an import that was taken back. Then the owner answers for a
  // car: 3 of [37] is for it, and 7 more is named for July.
  const row = (number: number, snapshot: Any) =>
    ({
      number,
      figures: { '37': '10000000' },
      snapshot: { named: [], imports: '0', car37: '0', ...snapshot },
    } as unknown as FiledRow);
  const rows = [
    row(1, { importsBack: '10000000' }),
    row(2, {
      importsBack: '10000000',
      car37: '3000000',
      named: [{ period: '2026-07', favour: '0', against: '7000000' }],
    }),
  ];
  const filed = {
    period: '2026-08',
    from: '2026-08-01',
    to: '2026-08-31',
    first: rows[0],
    last: rows[1],
    rows,
    standing: rows,
  } as unknown as FiledReturn;
  const { back } = importsMoved(filed, { all: [filed], leftOut: [] });
  t.equal(money(back), '7000000.00', 'the other 7 are still the import’s');
  t.end();
});
