/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 403: the owner's record of filed VAT returns: who may save one, what
 * is asked, which records count, and what the next return takes from them.
 * Synthetic companies, amounts in million đồng.
 */
import test from 'tape';
import { invokeAgentTool } from '../invoke';
import type { VatFilingKind } from 'models/regionalModels/vn/VatReturnFiling';
import { filedReturns } from '../vat/filedReturns';
import { setVatFiled, vatFiledPage } from '../vat/setVatFiled';
import { company, dong, MONTHLY } from './carCompany381';
import { knexOf } from './dbFailures';
import { Any, closeAll } from './vatCompany287';
import { Company, customs, file, save } from './vatFiled403';

const M = 1e6;

const read = async (c: Company, period: string, more: Any = {}) => {
  const r = (
    await invokeAgentTool(c.fyo, 'get_vat_return', { period, ...more })
  ).result as Any;
  const row = (id: string) => r.indicators.find((i: Any) => i.id === id);
  return {
    r,
    v: (id: string) => Number(row(id).value) / M,
    source: row('22').source,
    issue: (code: string) => r.issues.find((i: Any) => i.code === code),
    codes: r.issues.map((i: Any) => i.code) as string[],
  };
};

test('403: [43] as filed is the next [22], and its imports are told', async (t) => {
  // finance-architect's case: July's 30 at customs is on no return, its 40 is
  // paid as shown, so [22] of August is 0.
  const c = await company(MONTHLY);
  await c.sell(40, '2026-07-05');
  await customs(c, '2026-07-10', 30);
  await c.entry('2026-08-15', [
    ['33311', 40],
    ['1121', -40],
  ]);
  await c.sell(50, '2026-08-20');
  const page = (await vatFiledPage(c.fyo, '2026-07')) as Any;
  t.deepEqual(
    [page.record, page.ended, page.only43, page.dueOn],
    [null, true, false, '2026-08-20']
  );
  t.deepEqual(page.now.asks, { '24a': true, '37': null, '38': null });
  t.equal(Number(page.now.net) / M, 40);
  const x = await file(c, '2026-07', { '40': 40, '43': 0, '24a': 0 });
  t.equal(x.status, 200, String(x.payload.error ?? ''));
  const aug = await read(c, '2026-08');
  t.equal(aug.source, 'filed');
  t.deepEqual([aug.v('22'), aug.v('40')], [0, 50], 'no figure moves by itself');
  t.match(
    aug.issue('IMPORT_VAT_IN_22').message,
    /The returns you filed leave out 30000000\.00 .* in \[38\] of this return/
  );
  t.equal(aug.issue('IMPORT_VAT_IN_22').asks43, undefined, 'nothing is asked');
  // Filed with it instead: nothing is left.
  const y = await file(
    c,
    '2026-07',
    { '40': 10, '43': 0, '24a': 30 },
    { kind: 'resent', record: Number(page.record?.record ?? 1) }
  );
  t.equal(y.status, 200, String(y.payload.error ?? ''));
  t.equal((await read(c, '2026-08')).issue('IMPORT_VAT_IN_22'), undefined);
  await closeAll();
  t.end();
});

test('403: a credit as filed goes on, whatever the books say', async (t) => {
  const c = await company(MONTHLY);
  await c.buy([[500, 1, '6422']], '2026-07-05');
  t.equal((await read(c, '2026-08')).v('22'), 50, 'from the books');
  t.equal((await file(c, '2026-07', { '40': 0, '43': 45 })).status, 200);
  const aug = await read(c, '2026-08');
  t.deepEqual([aug.source, aug.v('22'), aug.v('43')], ['filed', 45, 45]);
  t.equal(
    (await read(c, '2026-08', { carriedForwardIn: dong(7) })).v('22'),
    7,
    'what is given on the call stays above it'
  );
  t.equal((await read(c, '2026-09')).v('22'), 50, 'not two months later');
  await closeAll();
  t.end();
});

test('403: who saves it, and what is refused', async (t) => {
  const c = await company(MONTHLY);
  await c.sell(40, '2026-07-05');
  const count = async () =>
    ((await c.fyo.db.getAllRaw('VatReturnFiling')) as Any[]).length;
  const shown = { '40': dong(40), '43': '0' };
  const good = {
    period: '2026-07',
    kind: 'first',
    filedOn: '2026-08-10',
    figures: { '40': dong(40), '43': '0' },
    shown,
  };
  for (const [why, vatFiled, more, status, re] of [
    ['a Delegate', good, { approverKind: 'delegate' }, 403, /only the owner/],
    [
      '[43] left out',
      { ...good, figures: { '40': '1' } },
      {},
      400,
      /Give \[43\]/,
    ],
    [
      'not whole đồng',
      { ...good, figures: { '43': '1.5' } },
      {},
      400,
      /whole đồng/,
    ],
    [
      'others than shown',
      { ...good, shown: { ...shown, '40': '1' } },
      {},
      409,
      /Look at the difference/,
    ],
    [
      'nothing shown',
      { ...good, shown: null },
      {},
      409,
      /Look at the difference/,
    ],
    [
      'no record to follow',
      { ...good, kind: 'supplementary', record: 1 },
      {},
      400,
      /./,
    ],
    [
      'before the period ended',
      { ...good, filedOn: '2026-07-30' },
      {},
      400,
      /./,
    ],
    [
      'a quarter for a monthly company',
      { ...good, period: '2026-Q3' },
      {},
      400,
      /./,
    ],
  ] as [string, Any, Any, number, RegExp][]) {
    const x = await save(c, vatFiled, more);
    t.notEqual(x.status, 200, `${why}: refused`);
    if (x.status !== status)
      t.comment(`${why}: ${x.status} ${x.payload.error}`);
    t.match(String(x.payload.error), re, why);
    t.equal(await count(), 0, `${why}: nothing is saved`);
  }
  const x = await save(c, good);
  t.equal(x.status, 200, String(x.payload.error ?? ''));
  t.equal(await count(), 1);
  const again = await save(c, good);
  t.notEqual(again.status, 200, 'the first one only once');
  await closeAll();
  t.end();
});

test('403: supplementary, corrected, taken back', async (t) => {
  const c = await company(MONTHLY);
  await c.buy([[500, 1, '6422']], '2026-07-05');
  const now = async () => {
    const [x] = (await filedReturns(c.fyo)).all;
    return x
      ? [x.first.number, x.last.number, (await read(c, '2026-08')).v('22')]
      : [(await read(c, '2026-08')).v('22')];
  };
  const add = async (
    kind: string,
    record: number,
    v43: number,
    filedOn: string
  ) => {
    const x = await file(
      c,
      '2026-07',
      { '40': 0, '43': v43 },
      { kind, record, filedOn }
    );
    t.equal(x.status, 200, `${kind}: ${String(x.payload.error ?? '')}`);
  };
  t.equal((await file(c, '2026-07', { '40': 0, '43': 50 })).status, 200);
  t.deepEqual(await now(), [1, 1, 50]);
  await add('supplementary', 1, 44, '2026-09-05');
  t.deepEqual(await now(), [1, 2, 50], 'the next [22] stays the first one’s');
  await add('corrected', 1, 48, '2026-08-20');
  t.deepEqual(await now(), [3, 2, 48], 'a typing mistake in the first');
  for (const [record, want] of [
    [2, [3, 3, 48]],
    [3, [50]],
  ] as [number, number[]][]) {
    const x = await save(c, { period: '2026-07', kind: 'undone', record });
    t.equal(x.status, 200, `back: ${String(x.payload.error ?? '')}`);
    t.deepEqual(await now(), want, `${record} taken back`);
  }
  const rows = (await c.fyo.db.getAllRaw('VatReturnFiling')) as Any[];
  t.equal(rows.length, 5, 'every row stays');
  await closeAll();
  t.end();
});

test('403: a row changed outside Pacioli doesn’t count', async (t) => {
  for (const [field, value] of [
    ['figures', JSON.stringify({ '43': dong(90) })],
    ['period', '2026-06'],
    ['filedOn', '2026-08-01'],
    ['snapshot', '{"v":1}'],
    ['approverId', 'Ai khác'],
  ]) {
    const c = await company(MONTHLY);
    await c.buy([[500, 1, '6422']], '2026-07-05');
    t.equal((await file(c, '2026-07', { '40': 0, '43': 45 })).status, 200);
    const [row] = (await c.fyo.db.getAllRaw('VatReturnFiling')) as Any[];
    await (
      await knexOf(c.fyo)
    )('VatReturnFiling')
      .where({ name: row.name })
      .update({ [field]: value });
    const got = await filedReturns(c.fyo);
    t.deepEqual(
      [got.all.length, got.leftOut],
      [
        0,
        // Moved to another month, it is missing in its own.
        (field === 'period' ? ['2026-06', '2026-07'] : ['2026-07']).map(
          (period) => ({ period, why: 'mismatch' })
        ),
      ],
      field
    );
    t.equal(
      (await read(c, '2026-08')).v('22'),
      50,
      `${field}: the books again`
    );
    await closeAll();
  }
  t.end();
});

test('403: a row deleted or moved outside Pacioli is seen', async (t) => {
  type Knex = Awaited<ReturnType<typeof knexOf>>;
  const table = 'VatReturnFiling';
  const at = (n: number) => ({ name: String(n).padStart(9, '0') });
  const swap = async (db: Knex, a: number, b: number) => {
    await db(table).where(at(a)).update({ name: 'x' });
    await db(table).where(at(b)).update(at(a));
    await db(table).where({ name: 'x' }).update(at(b));
  };
  const cases: [string, VatFilingKind, (db: Knex) => Promise<unknown>][] = [
    ['one taken back', 'undone', (db) => db(table).where(at(2)).del()],
    ['a corrected one', 'corrected', (db) => db(table).where(at(2)).del()],
    ['one sent again', 'resent', (db) => db(table).where(at(2)).del()],
    ['the first', 'resent', (db) => db(table).where(at(1)).del()],
    ['all of them', 'resent', (db) => db(table).del()],
    ['two rows change places', 'resent', (db) => swap(db, 1, 2)],
    [
      'one goes to another month',
      'undone',
      (db) => db(table).where(at(2)).update({ period: '2026-06' }),
    ],
  ];
  for (const [what, kind, change] of cases) {
    const c = await company(MONTHLY);
    await c.buy([[500, 1, '6422']], '2026-07-05');
    t.equal((await file(c, '2026-07', { '40': 0, '43': 45 })).status, 200);
    const next =
      kind === 'undone'
        ? await save(c, { period: '2026-07', kind, record: 1 })
        : await file(
            c,
            '2026-07',
            { '40': 0, '43': 44 },
            { kind, filedOn: '2026-08-20', record: 1 }
          );
    t.equal(next.status, 200, String(next.payload.error ?? kind));
    t.deepEqual((await filedReturns(c.fyo)).leftOut, [], 'as saved');
    await change(await knexOf(c.fyo));
    const got = await filedReturns(c.fyo);
    t.equal(got.all.length, 0, `${what}: no record counts`);
    t.deepEqual(
      got.leftOut.find((x) => x.period === '2026-07'),
      { period: '2026-07', why: 'mismatch' },
      `${what}: and it is said`
    );
    t.equal((await read(c, '2026-08')).v('22'), 50, `${what}: the books`);
    t.equal(
      (await file(c, '2026-07', { '40': 0, '43': 46 })).status,
      200,
      'recorded again'
    );
    t.equal((await read(c, '2026-08')).v('22'), 46, `${what}: counts again`);
    await closeAll();
  }
  t.end();
});

test('403: nobody but the owner, also past the route', async (t) => {
  const c = await company(MONTHLY);
  await c.sell(50, '2026-08-05');
  for (const approverKind of ['delegate', 'human'] as const)
    try {
      await setVatFiled(
        c.fyo,
        {
          period: '2026-08',
          kind: 'first',
          filedOn: '2026-09-18',
          figures: { '40': dong(50), '43': '0' },
          shown: { '40': dong(50), '43': '0' },
        },
        { approverId: 'Chủ', approverKind, reason: 'test' }
      );
      t.equal(approverKind, 'human');
    } catch (e) {
      t.equal(approverKind, 'delegate', String(e));
    }
  await closeAll();
  t.end();
});

test('403: the page names the period before that has no record', async (t) => {
  const c = await company(MONTHLY);
  await c.sell(50, '2026-07-05');
  await c.sell(50, '2026-08-05');
  const before = async (p: string) => (await vatFiledPage(c.fyo, p)).before;
  t.equal(await before('2026-08'), '2026-07');
  t.equal(await before('2026-07'), null, 'nothing in the books before it');
  t.equal((await file(c, '2026-07', { '40': 50, '43': 0 })).status, 200);
  t.equal(await before('2026-08'), null);
  await closeAll();
  t.end();
});

test('403: the answer about a car goes by the recorded return', async (t) => {
  // 200 of input VAT, 40 of it above the limit; filed with [41] 200.
  const filed = { credit: dong(200), refund: '0' };
  for (const [why, given, status] of [
    ['not asked again', undefined, 200],
    ['the same figures', filed, 200],
    ['others', { ...filed, credit: dong(150) }, 409],
    ['not filed', null, 409],
  ] as [string, Any, number][]) {
    const c = await company(MONTHLY);
    const bill = await c.buy([[2000]]);
    // The first with 150 of it asked for as a refund: [41] is 200 all the same.
    const x = await file(
      c,
      '2026-08',
      given === undefined
        ? { '40': 0, '42': 150, '43': 50 }
        : { '40': 0, '43': 200 }
    );
    t.equal(x.status, 200, String(x.payload.error ?? ''));
    const y = await c.answer(
      bill,
      [2000],
      given === undefined ? {} : { filed: given }
    );
    if (status === 200) {
      t.equal(y.status, 200, `${why}: ${String(y.payload.error ?? '')}`);
      const [counts] = y.payload.vatCarLimitRequest.after.counts;
      t.equal(counts.line, '37', `${why}: [37] of a later return`);
      t.equal(Number(counts.amount) / 1e6, 40, `${why}: all of it`);
      const back = await save(c, {
        period: '2026-08',
        kind: 'undone',
        record: 1,
      });
      t.notEqual(back.status, 200, 'the record stays while the answer does');
    } else {
      t.notEqual(y.status, 200, `${why}: refused`);
      t.match(
        String(y.payload.error),
        /recorded as filed .* 200000000\.00/,
        why
      );
    }
    await closeAll();
  }
  t.end();
});

test('close', async (t) => {
  await closeAll();
  t.end();
});
