/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 403 (Vietnam): declared imports of a month whose return is over: on
 * it when its record says so, else named, and never in [22] before a return
 * had them. Million đồng; synthetic (shared rule 9).
 */
import test from 'tape';
import { pinClock } from 'tests/pinClock';
import { company, MONTHLY } from './carCompany381';
import { again, book, declare, numbered, slip } from './customsPapers403';
import { paperOf } from '../vat/customsRecords';
import { Any, closeAll } from './vatCompany287';
import { vatFiledPage } from '../vat/setVatFiled';
import { Company, customs, fileSaid as file } from './vatFiled403';

// August's and September's returns were due, October's is being made.
const CLOCK = '2026-11-05T03:00:00Z';
pinClock(CLOCK);

const read = async (c: Company, period: string) => {
  const { ret, line } = await c.read(period);
  return {
    of: ['22', '24', '40', '43'].map(line),
    says: ret.issues
      .filter(
        (i: Any) =>
          (String(i.code).startsWith('IMPORT_') &&
            // Said on every return that has such VAT.
            i.code !== 'IMPORT_DEDUCTED_IN_FULL') ||
          i.code === 'LEDGER_DIFFERS'
      )
      .map((i: Any) => [i.code, i.period, Number(i.amount) / 1e6]) as Any[],
  };
};
/** Cleared, booked and paid on one day. */
const imported = async (c: Company, n: number, day: string, vat: number) => {
  const entry = await c.entry(day, [
    ['1331', vat],
    ['33312', -vat],
  ]);
  const paid = await c.entry(day, [
    ['33312', vat],
    ['1121', -vat],
  ]);
  const d = await declare(c, n, day, [{ value: vat * 10, vat }]);
  await book(c, d, entry);
  await slip(c, d, `S${n}`, day, vat, paid);
  return d;
};
const sales = async (c: Company) => {
  await c.sell(50, '2026-08-20');
  await c.sell(50, '2026-09-20');
  await c.sell(50, '2026-10-20');
};
const saved = (t: test.Test, r: Any) =>
  t.equal(r.status, 200, JSON.stringify(r.payload?.error ?? ''));

test('435: unpaid VAT beside declared imports is only named', async (t) => {
  // August has 100 to pay, unpaid; September ends with 50 and an import's 60.
  const c = await company(MONTHLY);
  await c.sell(100, '2026-08-10');
  await c.buy([[500, 1, '6422']], '2026-09-10');
  await imported(c, 1, '2026-09-12', 60);
  const { ret, line } = await c.read('2026-10');
  const says = (code: string) =>
    ret.issues.some((i: Any) => i.code === code) as boolean;
  t.equal(line('22'), 0);
  t.ok(says('UNPAID_VAT_IN_22'), 'too low, and says so');
  t.notOk(says('UNPAID_VAT_NOT_IN_22'));
});

test('403: not recorded: on no return, and not in [22]', async (t) => {
  const c = await company(MONTHLY);
  await sales(c);
  await imported(c, 1, '2026-08-05', 60);
  const due = ['IMPORT_RETURN_NOT_RECORDED', '2026-08', 60];
  t.deepEqual(await read(c, '2026-08'), { of: [0, 0, 50, 0], says: [due] });
  t.deepEqual(await read(c, '2026-09'), { of: [0, 0, 50, 0], says: [due] });

  // Recorded with it: 10 is carried forward.
  saved(t, await file(c, '2026-08', { '40': 0, '43': 10, '24a': 60 }));
  t.deepEqual(await read(c, '2026-08'), { of: [0, 60, 0, 10], says: [] });
  t.deepEqual(await read(c, '2026-09'), { of: [10, 0, 40, 0], says: [] });
  t.deepEqual(await read(c, '2026-10'), { of: [0, 0, 50, 0], says: [] });
  await closeAll();
  t.end();
});

test('403: recorded without it, and with a part', async (t) => {
  const c = await company(MONTHLY);
  await sales(c);
  await imported(c, 1, '2026-08-05', 60);
  const silent = await file(c, '2026-08', { '40': 50, '43': 0 });
  t.equal(
    silent.status,
    400,
    '[24a] is asked for: 0 isn’t the same as silence'
  );
  saved(t, await file(c, '2026-08', { '40': 50, '43': 0, '24a': 0 }));
  const left = ['IMPORT_VAT_LEFT_OUT', '2026-08', 60];
  t.deepEqual(await read(c, '2026-08'), { of: [0, 0, 50, 0], says: [] });
  t.deepEqual(await read(c, '2026-09'), { of: [0, 0, 50, 0], says: [left] });
  await imported(c, 2, '2026-09-08', 7);
  t.deepEqual(await read(c, '2026-10'), {
    of: [0, 0, 50, 0],
    says: [['IMPORT_RETURN_NOT_RECORDED', '2026-09', 7], left],
  });
  await closeAll();

  const e = await company(MONTHLY);
  await sales(e);
  await imported(e, 1, '2026-08-05', 60);
  saved(t, await file(e, '2026-08', { '40': 30, '43': 0, '24a': 20 }));
  t.deepEqual(await read(e, '2026-09'), {
    of: [0, 0, 50, 0],
    says: [['IMPORT_VAT_WHICH_RETURN', '2026-08', 60]],
  });
  await closeAll();
  t.end();
});

/** Filed today, before the due day. */
const onDay = { filedOn: '2026-11-05' };
test('403: recorded before its due day: Pacioli’s own [24a] had it', async (t) => {
  const c = await company(MONTHLY);
  await c.sell(50, '2026-10-20');
  await imported(c, 1, '2026-10-05', 33);
  const { ret } = await c.read('2026-10');
  const is = (id: string) =>
    ret.indicators.find((i: Any) => i.id === id)?.value as string;
  t.deepEqual([is('23a'), is('24a')], ['330000000.00', '33000000.00']);
  t.notOk(ret.notFilled.some((x: Any) => x.ids.includes('24a')));
  const { now } = (await vatFiledPage(c.fyo, '2026-10')) as Any;
  t.deepEqual(
    [now.net, now.own24a, now.asks['24a']],
    ['17000000.00', '33000000.00', true]
  );

  const words = async () =>
    ((await c.read('2026-10')).ret.issues.find(
      (i: Any) => i.code === 'FILED_DIFFERS'
    )?.message ?? '') as string;
  saved(t, await file(c, '2026-10', { '40': 17, '43': 0, '24a': 33 }, onDay));
  t.equal(await words(), '', 'as Pacioli has it');
  t.equal((await c.read('2026-11')).line('22'), 0);
  await closeAll();

  const e = await company(MONTHLY);
  await e.sell(50, '2026-10-20');
  await imported(e, 1, '2026-10-05', 33);
  saved(t, await file(e, '2026-10', { '40': 50, '43': 0, '24a': 0 }, onDay));
  const said = (await e.read('2026-10')).ret.issues.find(
    (i: Any) => i.code === 'FILED_DIFFERS'
  );
  t.match(
    said.message,
    /the filed \[24a\] has 0\.00, and Pacioli’s own return had 33000000\.00\. That is the whole difference\.$/
  );
  t.equal(said.unexplained, '0.00', 'no typing mistake');
  t.deepEqual(
    (await read(e, '2026-11')).says,
    [['IMPORT_VAT_LEFT_OUT', '2026-10', 33]],
    'and it is named for the next one'
  );
  await closeAll();
  t.end();
});

test('403: a slip that was left out, then in [38] of the next return', async (t) => {
  for (const [in38, says] of [
    [33, []],
    [0, [['IMPORT_VAT_LEFT_OUT', '2026-08', 33]]],
    [15, [['IMPORT_VAT_LEFT_OUT', '2026-08', 18]]],
  ] as const) {
    const c = await company(MONTHLY);
    await c.sell(50, '2026-08-20');
    await c.sell(50, '2026-09-20');
    await imported(c, 1, '2026-08-05', 33);
    saved(t, await file(c, '2026-08', { '40': 50, '43': 0, '24a': 0 }));
    const { now } = (await vatFiledPage(c.fyo, '2026-09')) as Any;
    t.equal(now.asks['38'], '33000000.00', 'its [38] is asked for');
    saved(
      t,
      await file(c, '2026-09', {
        '40': 50 - in38,
        '43': 0,
        '24a': 0,
        '38': in38,
      })
    );
    const r = await read(c, '2026-10');
    t.deepEqual(r.says, says, `${in38} in [38]`);
    t.deepEqual((await read(c, '2026-07')).says, [], 'not July’s matter');
    const { ret } = await c.read('2026-10');
    t.notOk(
      ret.issues.some((i: Any) => i.code === 'IMPORT_VAT_IN_22'),
      'and it isn’t taken for another import'
    );
    if (in38 === 15) {
      const { message } = ret.issues.find(
        (i: Any) => i.code === 'IMPORT_VAT_LEFT_OUT'
      );
      t.match(
        message,
        /^Of 33000000.00 .* 2026-08, the return filed for 2026-09 has 15/
      );
      const then = (await vatFiledPage(c.fyo, '2026-10')) as Any;
      t.equal(then.now.asks['38'], '18000000.00', 'October is asked the rest');
      saved(
        t,
        await file(
          c,
          '2026-10',
          { '40': 0, '43': 18, '24a': 0, '38': 18 },
          { filedOn: '2026-11-05' }
        )
      );
      t.deepEqual((await read(c, '2026-11')).says, [], 'and all of it is had');
    }
    await closeAll();
  }
  t.end();
});

/** August left the import out, September has it in [38]. */
const taken = async (t: test.Test, c: Company) => {
  await c.sell(50, '2026-08-20');
  await c.sell(50, '2026-09-20');
  await c.sell(50, '2026-10-20');
  saved(t, await file(c, '2026-08', { '40': 50, '43': 0, '24a': 0 }));
  saved(t, await file(c, '2026-09', { '40': 17, '43': 0, '24a': 0, '38': 33 }));
};
const over = async (c: Company) =>
  (await c.read('2026-10')).ret.issues.find(
    (i: Any) => i.code === 'IMPORT_VAT_IN_22'
  )?.over;

const cancelAll = async (c: Company, d: Any) => {
  for (const schema of ['CustomsSlip', 'CustomsBooking'])
    for (const { name } of await c.fyo.db.getAllRaw(schema, {
      filters: { declaration: d.name, submitted: true, cancelled: false },
    }))
      await (await c.fyo.doc.getDoc(schema, name as string)).cancel();
  await d.load();
  await d.cancel();
};

test('403: papers entered again, of VAT that a filed return has', async (t) => {
  const cases: [string, (c: Company, d: Any) => Promise<unknown>][] = [
    ['the slip', (c, d) => again(c, d, {})],
    ['with another number', (c, d) => again(c, d, { slipNo: 'S9' })],
    [
      'all papers',
      async (c, d) => {
        await cancelAll(c, d);
        await imported(c, 1, '2026-08-05', 33);
      },
    ],
  ];
  for (const [why, change] of cases) {
    const c = await company(MONTHLY);
    const d = await imported(c, 1, '2026-08-05', 33);
    await taken(t, c);
    t.deepEqual((await read(c, '2026-10')).says, [], 'in [38]');
    await change(c, d);
    // Its old entry stays when all papers are new: that one isn't declared.
    const r = await read(c, '2026-10');
    t.notOk(
      r.says.some(([code]) => code === 'IMPORT_VAT_LEFT_OUT') &&
        (await over(c)),
      `${why}: never left out and too much`
    );
    if (why !== 'all papers') t.deepEqual(r.says, [], why);
    t.deepEqual(r.of, [0, 0, 50, 0], 'no figure of October has it');
    await closeAll();
  }
  t.end();
});

test('403: taken back in [37], then entered again', async (t) => {
  // Its entry was cancelled by mistake, and September's return took it back.
  for (const other of [0, 20]) {
    const c = await company(MONTHLY);
    await sales(c);
    if (other) await imported(c, 7, '2026-08-03', other);
    const entry = await c.entry('2026-08-05', [
      ['1331', 33],
      ['33312', -33],
    ]);
    const paid = await c.entry('2026-08-05', [
      ['33312', 33],
      ['1121', -33],
    ]);
    const d = await declare(c, 1, '2026-08-05', [{ value: 330, vat: 33 }]);
    await book(c, d, entry);
    await slip(c, d, 'S1', '2026-08-05', 33, paid);
    const had = 33 + other;
    saved(
      t,
      await file(c, '2026-08', {
        '40': Math.max(50 - had, 0),
        '43': Math.max(had - 50, 0),
        '24a': had,
      })
    );
    await cancelAll(c, d);
    for (const one of [paid, entry]) await one.cancel();
    t.deepEqual(
      (await read(c, '2026-09')).says[0],
      ['IMPORT_VAT_IN_22', undefined, 0],
      'too much, and of which import is known'
    );
    const carried = Math.max(had - 50, 0);
    saved(
      t,
      await file(c, '2026-09', {
        '37': 33,
        '40': 50 + 33 - carried,
        '43': 0,
        '24a': 0,
      })
    );
    t.deepEqual((await read(c, '2026-10')).says, [], 'taken back');
    await imported(c, 2, '2026-08-05', 33);
    t.deepEqual(
      (await read(c, '2026-10')).says,
      [['IMPORT_VAT_LEFT_OUT', '2026-08', 33]],
      `on no return any more, beside ${other}`
    );
    await closeAll();
  }
  t.end();
});

test('403: papers that come after the returns were recorded', async (t) => {
  const c = await company(MONTHLY);
  const entry = await c.entry('2026-08-05', [
    ['1331', 33],
    ['33312', -33],
  ]);
  const paid = await c.entry('2026-08-05', [
    ['33312', 33],
    ['1121', -33],
  ]);
  await taken(t, c);
  t.deepEqual((await read(c, '2026-10')).says, [], 'in [38], without papers');
  const d = await declare(c, 1, '2026-08-05', [{ value: 330, vat: 33 }]);
  t.deepEqual(
    (await read(c, '2026-10')).says,
    [['IMPORT_WAITS_FOR_ENTRY', undefined, 33]],
    'an entry isn’t taken for the declaration’s before somebody says so'
  );
  await book(c, d, entry);
  await slip(c, d, 'S1', '2026-08-05', 33, paid);
  const r = await read(c, '2026-10');
  t.deepEqual(r.says, [], 'and with them');
  t.deepEqual(r.of, [0, 0, 50, 0]);
  await closeAll();
  t.end();
});

test('403: only its entry goes: what a return had is too much', async (t) => {
  const c = await company(MONTHLY);
  const d = await imported(c, 1, '2026-08-05', 33);
  await taken(t, c);
  await again(c, d, null);
  t.deepEqual((await read(c, '2026-10')).says, [
    ['IMPORT_WAITS_FOR_SLIP', undefined, 33],
    ['IMPORT_VAT_IN_22', undefined, 0],
  ]);
  t.equal(await over(c), '33000000.00');
  await closeAll();
  t.end();
});

test('403: a record without [24a] isn’t one with 0', async (t) => {
  const c = await company(MONTHLY);
  await c.sell(50, '2026-08-20');
  // Straight from the bank: nothing shows yet that it is an import.
  const entry = await c.entry('2026-08-05', [
    ['1331', 33],
    ['1121', -33],
  ]);
  const { now } = (await vatFiledPage(c.fyo, '2026-08')) as Any;
  t.notOk(now.asks['24a'], 'nobody is asked for it');
  saved(t, await file(c, '2026-08', { '40': 17, '43': 0 }));
  const d = await declare(c, 1, '2026-08-05', [{ value: 330, vat: 33 }]);
  await book(c, d, entry);
  await slip(c, d, 'S1', '2026-08-05', 33, entry);
  const r = await read(c, '2026-09');
  t.deepEqual(r.says, [['IMPORT_VAT_NOT_SAID', '2026-08', 33]]);
  t.equal(
    ((await vatFiledPage(c.fyo, '2026-08')) as Any).then.asks['24a'],
    true,
    'and correcting the record asks for it'
  );
  await closeAll();
  t.end();
});

test('403: a [38] that is exactly one of the things named is that one', async (t) => {
  for (const [in38, says, late] of [
    [33, [], '10000000.00'],
    [10, [['IMPORT_VAT_LEFT_OUT', '2026-08', 33]], undefined],
    // Neither of the two: the late bill first.
    [20, [['IMPORT_VAT_LEFT_OUT', '2026-08', 23]], undefined],
  ] as const) {
    const c = await company(MONTHLY);
    await c.sell(50, '2026-08-20');
    await c.sell(50, '2026-09-20');
    await imported(c, 1, '2026-08-05', 33);
    saved(t, await file(c, '2026-08', { '40': 50, '43': 0, '24a': 0 }));
    await c.buy([[100, 1, '6422']], '2026-08-25');
    saved(
      t,
      await file(c, '2026-09', {
        ...{ '40': 50 - in38, '43': 0, '24a': 0, '38': in38 },
      })
    );
    t.deepEqual((await read(c, '2026-10')).says, says, `${in38} in [38]`);
    const { ret } = await c.read('2026-10');
    t.equal(
      ret.issues.find((i: Any) => i.code === 'FILED_LATER')?.periods[0].favour,
      late,
      'the late bill'
    );
    await closeAll();
  }
  t.end();
});

test('403: which thing a [38] was, where it can be more than one', async (t) => {
  for (const [undeclared, declared, left] of [
    // The owner says that it was the import, though the bill is named as well.
    [33, 0, 0],
    // And of two, that it was the one without papers.
    [33, 33, 33],
  ] as const) {
    const c = await company(MONTHLY);
    await c.sell(90, '2026-08-20');
    await c.sell(90, '2026-09-20');
    await customs(c, '2026-08-03', undeclared);
    if (declared) await imported(c, 1, '2026-08-05', declared);
    saved(t, await file(c, '2026-08', { '40': 90, '43': 0, '24a': 0 }));
    await c.buy([[100, 1, '6422']], '2026-08-25');
    saved(
      t,
      await file(c, '2026-09', { '40': 57, '43': 0, '24a': 0, '38': 33 })
    );
    t.equal(
      (await c.read('2026-10')).ret.issues.find(
        (i: Any) => i.code === 'FILED_LATER'
      )?.periods[0].favour,
      '10000000.00',
      'the late bill is named'
    );
    const { says } = await read(c, '2026-10');
    t.equal(
      says.reduce((all: number, x: Any) => all + Number(x[2]), 0),
      left,
      `the rest is named once: ${JSON.stringify(says)}`
    );
    await closeAll();
  }
  t.end();
});

test('403: only what isn’t had yet is named, of two in one month', async (t) => {
  const c = await company(MONTHLY);
  await c.sell(50, '2026-08-20');
  await c.sell(50, '2026-09-20');
  await imported(c, 1, '2026-08-05', 10);
  await imported(c, 2, '2026-08-06', 23);
  saved(t, await file(c, '2026-08', { '40': 50, '43': 0, '24a': 0 }));
  saved(t, await file(c, '2026-09', { '40': 35, '43': 0, '24a': 0, '38': 15 }));
  const [left, ...others] = (await c.read('2026-10')).ret.issues.filter(
    (i: Any) => i.code === 'IMPORT_VAT_LEFT_OUT'
  );
  t.deepEqual(others, []);
  t.equal(Number(left.amount) / 1e6, 18);
  t.equal(left.declarations.length, 1, 'the first one is had');
  t.match(left.message, /23,000,000|23000000/);
  await closeAll();
  t.end();
});

test('403: the bill that a declaration names is cancelled', async (t) => {
  const c = await company(MONTHLY);
  const bill = await c.buy([[100, 1, '1561', '']], '2026-08-04');
  const entry = await c.entry('2026-08-05', [
    ['1331', 33],
    ['33312', -33],
  ]);
  const d = await declare(c, 1, '2026-08-05', [
    { value: 330, vat: 33, of: [bill, 0, 100] },
  ]);
  await book(c, d, entry);
  const named = async () =>
    (await c.read('2026-08')).ret.issues.find(
      (i: Any) => i.code === 'IMPORT_BILL_CANCELLED'
    )?.message;
  t.equal(await named(), undefined);
  await bill.cancel();
  t.match(
    await named(),
    new RegExp(`names bill ${String(bill.name)}, which was cancelled`)
  );
  await closeAll();
  t.end();
});

test('403: both kinds of import in one [24a]', async (t) => {
  const c = await company(MONTHLY);
  await sales(c);
  await customs(c, '2026-08-03', 10);
  await imported(c, 1, '2026-08-05', 33);
  saved(t, await file(c, '2026-08', { '40': 7, '43': 0, '24a': 43 }));
  t.deepEqual((await read(c, '2026-09')).says, [], 'both were on it');
  await closeAll();
  t.end();
});

test('403: filed as shown, with one import that has no papers', async (t) => {
  const c = await company(MONTHLY);
  await c.sell(50, '2026-07-20');
  await imported(c, 1, '2026-07-05', 23);
  const [entry, paid] = [
    await c.entry('2026-07-15', [
      ['1331', 20],
      ['33312', -20],
    ]),
    await c.entry('2026-07-15', [
      ['33312', 20],
      ['1121', -20],
    ]),
  ];
  saved(t, await file(c, '2026-07', { '40': 27, '43': 0, '24a': 23 }));
  const says = async (period: string) =>
    ((await c.read(period)).ret.issues as Any[])
      .filter((x) => String(x.code).startsWith('IMPORT_'))
      .map((x) => [x.code, Number(x.amount) / 1e6]);
  const left = await says('2026-08');
  t.deepEqual(left, [['IMPORT_VAT_IN_22', 20]], 'the other one, no question');
  // Its papers come after August's [38] had it.
  await c.sell(50, '2026-08-20');
  saved(t, await file(c, '2026-08', { '38': 20, '40': 30, '43': 0, '24a': 0 }));
  t.deepEqual(await says('2026-09'), [], 'nothing is left');
  const d = await declare(c, 2, '2026-07-15', [{ value: 200, vat: 20 }]);
  await book(c, d, entry);
  await slip(c, d, 'S2', '2026-07-15', 20, paid);
  t.deepEqual(await says('2026-09'), [], 'nor asked, nor back in [37]');
  await closeAll();
  t.end();
});

test('403: more than its slips was filed: that is of imports without papers', async (t) => {
  // 23 with papers; 20 and 7 without. The accountant adds some by hand.
  for (const [by, left] of [
    [27, 0],
    [20, 7],
    [7, 20],
  ]) {
    const c = await company(MONTHLY);
    await c.sell(90, '2026-07-20');
    await imported(c, 1, '2026-07-05', 23);
    await customs(c, '2026-07-16', 7);
    const entry = await c.entry('2026-07-15', [
      ['1331', 20],
      ['33312', -20],
    ]);
    const paid = await c.entry('2026-07-15', [
      ['33312', 20],
      ['1121', -20],
    ]);
    const figures = { '40': 67 - by, '43': 0, '24a': 23 + by };
    saved(t, await file(c, '2026-07', figures));
    const says = async () =>
      ((await c.read('2026-08')).ret.issues as Any[])
        .filter((x) => String(x.code).startsWith('IMPORT_'))
        .map((x) => Number(x.amount) / 1e6);
    t.deepEqual(await says(), left ? [left] : [], `${by} by hand`);
    const d = await declare(c, 2, '2026-07-15', [{ value: 200, vat: 20 }]);
    await book(c, d, entry);
    await slip(c, d, 'S2', '2026-07-15', 20, paid);
    t.deepEqual(await says(), left ? [left] : [], 'the same with its papers');
    await closeAll();
  }
  t.end();
});

test('403: a return filed again with the same [24a] has the same slips', async (t) => {
  for (const kind of ['supplementary', 'resent']) {
    pinClock('2026-08-20T03:00:00Z');
    const c = await company(MONTHLY);
    await c.sell(50, '2026-07-20');
    await imported(c, 1, '2026-07-05', 10);
    saved(t, await file(c, '2026-07', { '40': 40, '43': 0, '24a': 10 }));
    if (kind === 'supplementary') pinClock(CLOCK);
    await imported(c, 2, '2026-07-06', 5);
    await c.buy([[20, 1, '6422']], '2026-07-21');
    const again = { '40': 38, '43': 0, '24a': 10 };
    const filedOn = kind === 'resent' ? '2026-08-20' : '2026-09-25';
    saved(t, await file(c, '2026-07', again, { kind, record: 1, filedOn }));
    t.deepEqual(
      (await read(c, '2026-08')).says,
      [['IMPORT_VAT_LEFT_OUT', '2026-07', 5]],
      `${kind}: the one that came since is named, and nothing is asked`
    );
    await closeAll();
  }
  pinClock(CLOCK);
  t.end();
});

/** What the return of a period names for [37] or [38], in all. */
const namedIn = async (c: Company, period: string) => {
  const { ret } = await c.read(period);
  return ret.issues
    .filter((i: Any) => /^(IMPORT_VAT_LEFT_OUT|FILED_LATER)$/.test(i.code))
    .flatMap((i: Any) =>
      i.periods
        ? i.periods.map((x: Any) => [
            x.period,
            Number(x.favour) / 1e6,
            Number(x.against) / 1e6,
          ])
        : [[i.code, Number(i.amount) / 1e6]]
    );
};

test('403: a [38] filed while Pacioli asked is of the slip it asked about', async (t) => {
  // [24a] of July fits neither slip nor both: which one it had is asked.
  // August has the other one in [38], and is made again; then the owner says.
  for (const again of [false, true]) {
    pinClock('2026-10-25T03:00:00Z');
    const c = await company(MONTHLY);
    await c.sell(50, '2026-07-20');
    await c.sell(50, '2026-08-20');
    await imported(c, 1, '2026-07-05', 6);
    await imported(c, 2, '2026-07-06', 6);
    const july = { '40': 44, '43': 0, '24a': 6 };
    saved(t, await file(c, '2026-07', july));
    t.deepEqual(
      (await read(c, '2026-08')).says.map((x) => x[0]),
      ['IMPORT_VAT_WHICH_RETURN'],
      'it is asked'
    );
    const august = { '40': 44, '43': 0, '24a': 0, '38': 6 };
    saved(t, await file(c, '2026-08', august));
    if (again) {
      await c.buy([[70, 1, '6422']], '2026-08-21');
      const more = { kind: 'supplementary', record: 2, filedOn: '2026-10-25' };
      saved(t, await file(c, '2026-08', { ...august, '40': 37 }, more));
    }
    const slips = [1, 2].map((n) => ({
      slip: paperOf(numbered(n), `S${n}`),
      vat: n === 1 ? '6000000' : '0',
    }));
    const answer = { kind: 'corrected', record: 1, slips };
    saved(t, await file(c, '2026-07', july, answer));
    t.deepEqual(
      await namedIn(c, '2026-09'),
      [],
      `August has the other one${again ? ', also made again' : ''}`
    );
    await closeAll();
  }
  pinClock(CLOCK);
  t.end();
});

test('403: [43] just as Pacioli has it, with an [24a] that is not', async (t) => {
  // [24a] was typed as 0, and [43] is as if it had the import: 33 too much
  // credit, the same on the second return. Only its late bill is new.
  pinClock('2026-08-12T03:00:00Z');
  const c = await company(MONTHLY);
  await c.buy([[1000, 1, '6422']], '2026-07-02');
  await imported(c, 1, '2026-07-10', 33);
  const first = { '40': 0, '43': 133, '24a': 0 };
  saved(t, await file(c, '2026-07', first, { filedOn: '2026-08-12' }));
  pinClock('2026-09-12T03:00:00Z');
  await c.buy([[70, 1, '6422']], '2026-07-20');
  const again = { '40': 0, '43': 140, '24a': 0 };
  const more = { kind: 'supplementary', record: 1, filedOn: '2026-09-12' };
  saved(t, await file(c, '2026-07', again, more));
  t.deepEqual(await namedIn(c, '2026-08'), [
    ['IMPORT_VAT_LEFT_OUT', 33],
    ['2026-07', 7, 0],
  ]);
  await closeAll();
  pinClock(CLOCK);
  t.end();
});

test('403: the return asks whether all of the VAT can be deducted', async (t) => {
  const c = await company(MONTHLY);
  await c.sell(50, '2026-10-20');
  await imported(c, 1, '2026-10-05', 33);
  await customs(c, '2026-10-06', 10);
  const full = async (period: string) =>
    ((await c.read(period)).ret.issues as Any[])
      .filter((x) => x.code === 'IMPORT_DEDUCTED_IN_FULL')
      .map((x) => x.message);
  pinClock('2026-11-10T03:00:00Z');
  const [message, ...more] = await full('2026-10');
  t.match(message, /^All 33000000\.00 of VAT paid at customs counts as deduct/);
  t.match(message, /passenger car over 1\.6 billion.*take it off \[25\]/);
  t.equal(more.length, 0, 'once, and not of the import without papers');
  t.deepEqual(await full('2026-11'), [], 'not where there is none');
  pinClock('2026-11-20T03:00:00Z');
  saved(t, await file(c, '2026-10', { '40': 17, '43': 0, '24a': 33 }));
  t.deepEqual(await full('2026-10'), [], 'nor once it is filed');
  pinClock(CLOCK);
  await closeAll();
  t.end();
});

test('403: on its due day a return can still be filed', async (t) => {
  const c = await company(MONTHLY);
  await sales(c);
  await imported(c, 1, '2026-10-05', 33);
  for (const [today, says] of [
    ['2026-11-20', []],
    ['2026-11-21', [['IMPORT_RETURN_NOT_RECORDED', '2026-10', 33]]],
  ] as const) {
    pinClock(`${today}T03:00:00Z`);
    t.deepEqual((await read(c, '2026-10')).says, says, today);
  }
  pinClock(CLOCK);
  await closeAll();
  t.end();
});

test('403: papers for VAT that a recorded [22] already had', async (t) => {
  // Entered in July, and on August's [22] with the books, paid by then or not.
  for (const paidOn of ['2026-07-05', '2026-08-10', '2026-09-10']) {
    const c = await company(MONTHLY);
    await sales(c);
    const entry = await c.entry('2026-07-05', [
      ['1331', 33],
      ['33312', -33],
    ]);
    const paid = await c.entry(paidOn, [
      ['33312', 33],
      ['1121', -33],
    ]);
    t.deepEqual((await read(c, '2026-08')).of, [33, 0, 17, 0]);
    const papers = () => declare(c, 1, '2026-07-05', [{ value: 330, vat: 33 }]);
    // Declared before the record too, as long as its entry isn't known.
    const before = paidOn === '2026-08-10' ? await papers() : null;
    saved(t, await file(c, '2026-08', { '40': 17, '43': 0, '24a': 0 }));

    const d = before ?? (await papers());
    await book(c, d, entry);
    await slip(c, d, 'S1', paidOn, 33, paid);
    const once = { of: [0, 0, 50, 0], says: [] };
    t.deepEqual(await read(c, '2026-09'), once, `paid on ${paidOn}`);
    t.deepEqual(await read(c, '2026-10'), once);
    t.deepEqual(
      (await c.read('2026-08')).ret.issues
        .filter((i: Any) => /IMPORT|FILED/.test(String(i.code)))
        .map((i: Any) => i.code),
      [],
      'nor is anything to correct in August'
    );
    if (paidOn < '2026-08') {
      saved(t, await file(c, '2026-07', { '40': 0, '43': 0, '24a': 0 }));
      t.deepEqual(await read(c, '2026-09'), once, 'July recorded later');
    }
    // Recorded again: what its [22] came from was at the first record.
    for (const [kind, record, filedOn] of [
      ['resent', 1, '2026-09-21'],
      // July's record is the second one, where there is one.
      ['supplementary', paidOn < '2026-08' ? 3 : 2, '2026-10-30'],
    ] as const) {
      const more = { kind, record, filedOn };
      saved(t, await file(c, '2026-08', { '40': 17, '43': 0, '24a': 0 }, more));
      t.deepEqual(await read(c, '2026-09'), once, `August ${kind}`);
    }
    await closeAll();
  }
  t.end();
});

test('403: filed without what [22] from the books had', async (t) => {
  // 40: what was filed; Pacioli's own of that day had 17.
  for (const [v40, says] of [
    [50, [['IMPORT_RETURN_NOT_RECORDED', '2026-07', 33]]],
    [40, [['IMPORT_VAT_WHICH_RETURN', '2026-07', 33]]],
  ] as const) {
    const c = await company(MONTHLY);
    await sales(c);
    const entry = await customs(c, '2026-07-05', 33);
    saved(t, await file(c, '2026-08', { '40': v40, '43': 0, '24a': 0 }));
    const d = await declare(c, 1, '2026-07-05', [{ value: 330, vat: 33 }]);
    await book(c, d, entry);
    await slip(c, d, 'S1', '2026-07-05', 33, entry);
    for (const period of ['2026-09', '2026-10'])
      t.deepEqual(
        await read(c, period),
        { of: [0, 0, 50, 0], says },
        `${v40} filed: named in ${period}`
      );
    if (v40 === 40) {
      t.match(
        (await c.read('2026-10')).ret.issues.find(
          (i: Any) => i.code === 'IMPORT_VAT_WHICH_RETURN'
        ).message,
        /^Pacioli can’t tell whether the return filed for 2026-08 has 33000000\.00 of VAT paid at customs for 2026-07 in its \[22\]: .* Open the return for 2026-07 and record it as filed, with its \[24a\], also when it is 0\. /
      );
      // Filed again with it: now that return has it.
      saved(
        t,
        await file(
          c,
          '2026-08',
          { '40': 17, '43': 0, '24a': 0 },
          { kind: 'supplementary', record: 1, filedOn: '2026-10-30' }
        )
      );
      t.deepEqual((await read(c, '2026-10')).says, [], 'on August’s');
    } else {
      saved(t, await file(c, '2026-07', { '40': 0, '43': 0, '24a': 0 }));
      const left = [['IMPORT_VAT_LEFT_OUT', '2026-07', 33]];
      t.deepEqual((await read(c, '2026-09')).says, left, 'for [38]');
      const f = { '40': 17, '43': 0, '24a': 0, '38': 33 };
      saved(t, await file(c, '2026-09', f));
      t.deepEqual((await read(c, '2026-10')).says, [], 'and there it is');
    }
    await closeAll();
  }
  t.end();
});

test('403: the record of the import’s own month ends the question on [22]', async (t) => {
  // What was filed for August; for July, its [24a] and [43]; then the VAT
  // that is still named, and whether September's [38] can have it.
  for (const [v40, v24a, v43, left] of [
    [17.000001, 33, 33, false],
    [50.000001, 0, 0, true],
    [51, 0, 0, true],
    [40, 33, 33, false],
  ] as const) {
    const c = await company(MONTHLY);
    await sales(c);
    const entry = await customs(c, '2026-07-05', 33);
    saved(t, await file(c, '2026-08', { '40': v40, '43': 0, '24a': 0 }));
    const d = await declare(c, 1, '2026-07-05', [{ value: 330, vat: 33 }]);
    await book(c, d, entry);
    await slip(c, d, 'S1', '2026-07-05', 33, entry);
    const why = `August ${v40}, July [24a] ${v24a}`;
    saved(t, await file(c, '2026-07', { '40': 0, '43': v43, '24a': v24a }));
    t.deepEqual(
      (await read(c, '2026-09')).says,
      left ? [['IMPORT_VAT_LEFT_OUT', '2026-07', 33]] : [],
      why
    );
    if (left) {
      const f = { '40': 17, '43': 0, '24a': 0, '38': 33 };
      saved(t, await file(c, '2026-09', f));
      t.deepEqual((await read(c, '2026-10')).says, [], `${why}, then [38]`);
    }
    await closeAll();
  }
  t.end();
});

test('403: VAT on no return isn’t unpaid VAT', async (t) => {
  const unpaid = async (c: Any, period: string) =>
    (await c.read(period)).ret.issues
      .filter((i: Any) => i.code === 'UNPAID_VAT_IN_22')
      .map((i: Any) => Number(i.amount) / 1e6);
  const c = await company(MONTHLY);
  await sales(c);
  const entry = await customs(c, '2026-07-05', 33);
  saved(t, await file(c, '2026-08', { '40': 17, '43': 0, '24a': 0 }));
  const d = await declare(c, 1, '2026-07-05', [{ value: 330, vat: 33 }]);
  await book(c, d, entry);
  await slip(c, d, 'S1', '2026-07-05', 33, entry);
  t.deepEqual((await read(c, '2026-08')).of, [33, 0, 17, 0], 'as it was filed');
  for (const p of ['2026-08', '2026-09'])
    t.deepEqual(await unpaid(c, p), [], p);
  await closeAll();
  const none = await company(MONTHLY);
  await sales(none);
  await imported(none, 1, '2026-07-05', 33);
  t.deepEqual(await unpaid(none, '2026-08'), [], 'nothing recorded');
  await closeAll();
  // What is unpaid is still said, and only that.
  const owes = await company(MONTHLY);
  await owes.sell(70, '2026-07-10');
  await sales(owes);
  await customs(owes, '2026-08-07', 100);
  const before = await unpaid(owes, '2026-09');
  t.ok(before.length, 'VAT of July is unpaid');
  await imported(owes, 1, '2026-07-05', 33);
  t.deepEqual(await unpaid(owes, '2026-09'), before, 'the same with an import');
  await closeAll();
  t.end();
});

test('403: entered after the record, with a day before it: not in its [22]', async (t) => {
  const c = await company(MONTHLY);
  await sales(c);
  saved(t, await file(c, '2026-08', { '40': 50, '43': 0, '24a': 0 }));
  await imported(c, 1, '2026-07-05', 33);
  t.deepEqual((await read(c, '2026-09')).says, [
    ['IMPORT_RETURN_NOT_RECORDED', '2026-07', 33],
  ]);
  await closeAll();
  t.end();
});

test('403: a [22] that had it leaves [24a] to the other imports', async (t) => {
  // 33 of July in August's [22], and 10 of August in its [24a], without papers.
  const c = await company(MONTHLY);
  await sales(c);
  const entry = await c.entry('2026-07-05', [
    ['1331', 33],
    ['33312', -33],
  ]);
  const paid = await c.entry('2026-07-05', [
    ['33312', 33],
    ['1121', -33],
  ]);
  await customs(c, '2026-08-10', 10);
  saved(t, await file(c, '2026-08', { '40': 7, '43': 0, '24a': 10 }));
  const d = await declare(c, 1, '2026-07-05', [{ value: 330, vat: 33 }]);
  await book(c, d, entry);
  await slip(c, d, 'S1', '2026-07-05', 33, paid);
  t.deepEqual(
    await read(c, '2026-09'),
    { of: [0, 0, 50, 0], says: [] },
    'both are on August’s'
  );
  await closeAll();
  t.end();
});

test('403: a declared import isn’t in the [22] of a later record', async (t) => {
  const c = await company(MONTHLY);
  await sales(c);
  await imported(c, 1, '2026-07-05', 33);
  t.deepEqual((await read(c, '2026-08')).of, [0, 0, 50, 0]);
  saved(t, await file(c, '2026-08', { '40': 50, '43': 0, '24a': 0 }));
  t.deepEqual((await read(c, '2026-09')).says, [
    ['IMPORT_RETURN_NOT_RECORDED', '2026-07', 33],
  ]);
  await closeAll();
  t.end();
});

test('403: random papers after a [22] from the books: each deducted once', async (t) => {
  const seeds = (process.env.SEEDS ?? '1,2,3,4,5,6,7,8').split(',').map(Number);
  let named = 0;
  let in22 = 0;
  let without = 0;
  for (const seed of seeds) {
    let state = seed * 7919;
    const below = (k: number) => {
      state = (state * 48271) % 2147483647;
      return state % k;
    };
    const c = await company(MONTHLY);
    for (const month of ['08', '09', '10'])
      await c.sell(200, `2026-${month}-20`);
    const log: string[] = [];
    const day = (month: number) => `2026-0${month}-${10 + below(18)}`;
    const waiting: { n: number; on: string; vat: number; entry: Any }[] = [];
    let all = 0;
    let count = 0;
    const papers = async (x: typeof waiting[number]) => {
      const paidOn = [x.on, x.on, day(8), day(9)][below(4)];
      const last = paidOn < x.on ? x.on : paidOn;
      const paid = await c.entry(last, [
        ['33312', x.vat],
        ['1121', -x.vat],
      ]);
      const d = await declare(c, x.n, x.on, [
        { value: x.vat * 10, vat: x.vat },
      ]);
      await book(c, d, x.entry);
      await slip(c, d, `S${x.n}`, last, x.vat, paid);
      log.push(`papers of ${x.vat}, paid on ${last}`);
    };
    const enter = async (month: number, at: number) => {
      const [on, vat] = [day(month), 1 + below(30)];
      const entry = await c.entry(on, [
        ['1331', vat],
        ['33312', -vat],
      ]);
      all += vat;
      log.push(`${vat} on ${on}`);
      const x = { n: (count += 1), on, vat, entry };
      if (below(4) < at) await papers(x);
      else waiting.push(x);
    };
    let deducted = 0;
    const record = async (period: string) => {
      const { now } = (await vatFiledPage(c.fyo, period)) as Any;
      const f: Record<string, number> = {};
      let net = Number(now.net) / 1e6;
      if (now.asks['38']) {
        const most = Number(now.asks['38']) / 1e6;
        f['38'] = [most, most, 0, Math.floor(most / 2)][below(4)];
        net -= f['38'];
      }
      if (now.asks['24a']) f['24a'] = 0;
      if (now.own24a) net += Number(now.own24a) / 1e6;
      // As the form asks: [43] of the return before, also when it is 0.
      const books = waiting.reduce((n, x) => n + x.vat, 0);
      if (period === '2026-08' && books && below(3) === 0) {
        net += books;
        without += 1;
      }
      const r = await file(c, period, { ...f, '40': net, '43': 0 });
      saved(t, r);
      deducted += 200 - net;
      log.push(`filed ${period} ${JSON.stringify({ ...f, '40': net })}`);
    };
    for (let k = 0; k <= below(3); k += 1) await enter(7, 1);
    await record('2026-08');
    if (below(2)) await enter(8, 4);
    while (waiting.length) await papers(waiting.pop() as Any);
    if (below(2)) await record('2026-09');
    for (const period of ['2026-10']) {
      const { ret, line } = await c.read(period);
      const says = ret.issues.filter((i: Any) => /^IMPORT_/.test(i.code));
      const left = says.reduce(
        (x: number, i: Any) => x + Number(i.amount) / 1e6,
        0
      );
      const filed = deducted > 0 || log.some((x) => /filed 2026-09/.test(x));
      const september = log.some((x) => x.startsWith('filed 2026-09'))
        ? 0
        : 200 - (await c.read('2026-09')).line('40');
      const total = deducted + september + 200 - line('40') + line('43') + left;
      if (left) named += 1;
      if (filed) in22 += 1;
      t.equal(
        total,
        all,
        `${seed}: ${log.join('; ')}; ${JSON.stringify(
          says.map((i: Any) => [i.code, i.period, i.amount])
        )}`
      );
    }
    await closeAll();
  }
  t.ok(
    named && in22 && without,
    `named ${named} times, in [22] ${in22} times, ${without} without`
  );
  t.end();
});
