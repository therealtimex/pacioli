/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 403: nothing falls off every VAT return. What is entered for a month
 * after its return was filed stays named until a filed return has it, both
 * ways and never set off; also over a gap, a change from months to quarters
 * and in books in dollars. Synthetic companies, amounts in million đồng.
 */
import test from 'tape';
import { dateFromISO } from '../money';
import { taxCalendar } from '../finance/taxCalendar';
import { invokeAgentTool } from '../invoke';
import { vatFiledPage } from '../vat/setVatFiled';
import { company, MONTHLY } from './carCompany381';
import {
  closeAll as closeDollars,
  company as dollarCompany,
} from './taxCalendar393Kit';
import { Any, closeAll, TOKEN } from './vatCompany287';
import { Company, customs, fileSaid as file, pay, save } from './vatFiled403';

const M = 1e6;
const n = (x: unknown) => Number(x ?? 0) / M;

const read = async (c: Company, period: string) => {
  const r = (await invokeAgentTool(c.fyo, 'get_vat_return', { period }))
    .result as Any;
  const later = r.issues.find((i: Any) => i.code === 'FILED_LATER');
  return {
    v: (id: string) => n(r.indicators.find((i: Any) => i.id === id).value),
    codes: r.issues.map((i: Any) => i.code) as string[],
    message: String(later?.message ?? ''),
    imports: String(
      r.issues.find((i: Any) => i.code === 'IMPORT_VAT_IN_22')?.message ?? ''
    ),
    /** [period, less to pay, more to pay, by nothing entered]. */
    later: ((later?.periods ?? []) as Any[]).map((x) => [
      x.period,
      n(x.favour),
      n(x.against),
      n(x.other),
    ]),
    documents: ((later?.periods ?? []) as Any[]).flatMap((x) => x.documents),
  };
};
const calendar = async (c: Company, asOf: string) => {
  const got = JSON.parse(
    JSON.stringify(
      await taxCalendar(
        { fyo: c.fyo } as Any,
        { horizon: '13weeks', asOf } as Any
      )
    )
  );
  return {
    due: (p: string) =>
      n(
        [...got.obligations, ...got.credits].find(
          (o: Any) => o.id === `vn-vat-${p}`
        )?.amount
      ),
    tie: got.ties.find((x: Any) => x.queue === 'vn-vat'),
  };
};
const saved = (t: test.Test, x: Any) =>
  t.equal(x.status, 200, String(x.payload.error ?? 'saved'));

test('403: entered later, both ways, until a filed return has it', async (t) => {
  const c = await company(MONTHLY);
  await c.sell(50, '2026-08-05');
  await c.sell(30, '2026-09-05');
  saved(t, await file(c, '2026-08', { '40': 50, '43': 0 }));
  t.deepEqual((await read(c, '2026-09')).later, [], 'nothing yet');
  const bill = await c.buy([[100, 1, '6422']], '2026-08-25');
  let sep = await read(c, '2026-09');
  t.deepEqual(sep.later, [['2026-08', 10, 0, 0]]);
  t.deepEqual(sep.documents, [bill.name]);
  t.match(sep.message, /10000000\.00 less VAT to pay .*\[38\]/);
  t.equal(sep.v('22'), 0, 'not by [22]');
  t.equal(sep.v('40'), 30, 'nor by itself in [40]');
  const sale = await c.sell(20, '2026-08-26');
  sep = await read(c, '2026-09');
  t.deepEqual(sep.later, [['2026-08', 10, 20, 0]], 'never set off');
  t.match(sep.message, /20000000\.00 more VAT .*supplementary return/);
  t.deepEqual([...sep.documents].sort(), [bill.name, sale.name].sort());
  let cal = await calendar(c, '2026-10-05');
  t.deepEqual([cal.due('2026-08'), cal.due('2026-09')], [50, 30], 'as filed');
  t.ok(cal.tie.ties, JSON.stringify(cal.tie));

  // The page asks for both lines, and September's return takes them in.
  const page = (await vatFiledPage(c.fyo, '2026-09')) as Any;
  t.deepEqual([n(page.now.asks['38']), n(page.now.asks['37'])], [10, 20]);
  const x = await file(c, '2026-09', { '40': 40, '43': 0 });
  t.notEqual(x.status, 200, 'not without them');
  t.match(String(x.payload.error), /\[37\]|\[38\]/);
  saved(t, await file(c, '2026-09', { '40': 40, '43': 0, '37': 20, '38': 10 }));
  t.deepEqual((await read(c, '2026-10')).later, [], 'October has none of it');
  cal = await calendar(c, '2026-10-25');
  t.deepEqual([cal.due('2026-08'), cal.due('2026-09')], [50, 40]);
  t.ok(cal.tie.ties, JSON.stringify(cal.tie));
  await closeAll();
  t.end();
});

test('403: sent again after a month without a record, its [22] is still the first one’s', async (t) => {
  const again = {
    kind: 'resent',
    record: 2,
    filedOn: '2026-12-21',
    dueDayMoved: true,
  };
  // What it took into [38] isn't named once more.
  let c = await company(MONTHLY);
  for (const m of ['07', '08', '09', '10', '11'])
    await c.buy([[3000, 1, '6422']], `2026-${m}-05`);
  saved(t, await file(c, '2026-09', { '40': 0, '43': 900 }));
  saved(t, await file(c, '2026-11', { '40': 0, '43': 1500 }));
  await c.buy([[50, 1, '6422']], '2026-09-20');
  t.deepEqual((await read(c, '2026-12')).later, [['2026-09', 5, 0, 0]]);
  saved(t, await file(c, '2026-11', { '38': 5, '40': 0, '43': 1505 }, again));
  t.deepEqual((await read(c, '2026-12')).later, [], 'it is on that return');
  await closeAll();
  // Nor where it is the only record: its form asks for it as well.
  c = await company(MONTHLY);
  await c.buy([[3000, 1, '6422']], '2026-10-05');
  await c.buy([[3000, 1, '6422']], '2026-11-05');
  saved(t, await file(c, '2026-11', { '40': 0, '43': 600 }));
  await c.buy([[50, 1, '6422']], '2026-10-20');
  t.deepEqual((await read(c, '2026-12')).later, [['2026-10', 5, 0, 0]]);
  const { now } = (await vatFiledPage(c.fyo, '2026-11')) as Any;
  t.deepEqual([n(now.net), n(now.asks['38'])], [-600, 5]);
  const only = { ...again, record: 1 };
  saved(t, await file(c, '2026-11', { '38': 5, '40': 0, '43': 605 }, only));
  t.deepEqual((await read(c, '2026-12')).later, []);
  await closeAll();
  // And what is gone since the first one is still in it.
  c = await company(MONTHLY);
  await c.buy([[3000, 1, '6422']], '2026-07-12');
  const bill = await c.buy([[80, 1, '6422']], '2026-07-14');
  await c.buy([[3000, 1, '6422']], '2026-08-12');
  saved(t, await file(c, '2026-08', { '40': 0, '43': 608 }));
  await bill.cancel();
  t.deepEqual((await read(c, '2026-09')).later, [['2026-07', 0, 8, 0]]);
  await c.buy([[10, 1, '6422']], '2026-08-20');
  saved(
    t,
    await file(
      c,
      '2026-08',
      { '37': 0, '40': 0, '43': 609 },
      { ...again, record: 1, filedOn: '2026-09-21' }
    )
  );
  t.deepEqual((await read(c, '2026-09')).later, [['2026-07', 0, 8, 0]]);
  await closeAll();
  t.end();
});

test('403: filed without it, it stays named; a supplementary return has it', async (t) => {
  const c = await company(MONTHLY);
  await c.sell(50, '2026-08-05');
  await c.sell(30, '2026-09-05');
  saved(t, await file(c, '2026-08', { '40': 50, '43': 0 }));
  await c.sell(20, '2026-08-26');
  saved(t, await file(c, '2026-09', { '40': 30, '43': 0, '37': 0 }));
  t.deepEqual((await read(c, '2026-10')).later, [['2026-08', 0, 20, 0]]);
  saved(
    t,
    await file(
      c,
      '2026-08',
      { '40': 70, '43': 0 },
      { kind: 'supplementary', record: 1, filedOn: '2026-10-20' }
    )
  );
  t.deepEqual((await read(c, '2026-10')).later, [], 'August has it now');
  const cal = await calendar(c, '2026-10-25');
  t.deepEqual([cal.due('2026-08'), cal.due('2026-09')], [70, 30]);
  t.ok(cal.tie.ties, JSON.stringify(cal.tie));
  await closeAll();
  t.end();
});

test('403: cancelled after filing, whatever day it is cancelled on', async (t) => {
  const c = await company(MONTHLY);
  const sale = await c.sell(50, '2026-08-05');
  await c.sell(40, '2026-08-06');
  const bill = await c.buy([[100, 1, '6422']], '2026-08-07');
  // Cancelled before the return: it never was on it.
  await (await c.sell(7, '2026-08-08')).cancel();
  saved(t, await file(c, '2026-08', { '40': 80, '43': 0 }));
  t.deepEqual((await read(c, '2026-09')).later, []);
  // Entered and cancelled since: nothing either.
  await (await c.sell(9, '2026-08-09')).cancel();
  t.deepEqual((await read(c, '2026-09')).later, []);
  await sale.cancel();
  let sep = await read(c, '2026-09');
  t.deepEqual(sep.later, [['2026-08', 50, 0, 0]], 'less to pay');
  t.deepEqual(sep.documents, [sale.name]);
  await bill.cancel();
  sep = await read(c, '2026-09');
  t.deepEqual(sep.later, [['2026-08', 50, 10, 0]], 'and more, not set off');
  t.deepEqual([...sep.documents].sort(), [bill.name, sale.name].sort());
  await c.sell(3, '2026-08-10');
  t.deepEqual(
    (await read(c, '2026-09')).later,
    [['2026-08', 50, 13, 0]],
    'nor two sales, one gone and one new'
  );
  await closeAll();
  t.end();
});

test('403: over a gap [22] is the books’, and the missing one is named', async (t) => {
  const c = await company(MONTHLY);
  await c.buy([[500, 1, '6422']], '2026-07-05');
  await c.sell(10, '2026-08-05');
  saved(t, await file(c, '2026-07', { '40': 0, '43': 45 }));
  t.equal((await read(c, '2026-08')).v('22'), 45);
  const sep = await read(c, '2026-09');
  t.equal(sep.v('22'), 40, 'August has no record');
  t.ok(sep.codes.includes('FILED_RETURN_MISSING'));
  saved(t, await file(c, '2026-08', { '40': 0, '43': 35 }));
  const now = await read(c, '2026-09');
  t.equal(now.v('22'), 35);
  t.notOk(now.codes.includes('FILED_RETURN_MISSING'));
  await closeAll();
  t.end();
});

test('403: from months to quarters', async (t) => {
  const c = await company({
    taxFilingFrequency: {
      stretches: [
        { from: '2026-07', months: 1 },
        { from: '2026-10', months: 3 },
      ],
    },
  });
  await c.buy([[500, 1, '6422']], '2026-09-05');
  await c.sell(10, '2026-10-05');
  saved(t, await file(c, '2026-09', { '40': 0, '43': 45 }));
  t.equal((await read(c, '2026-Q4')).v('22'), 45);
  t.equal((await vatFiledPage(c.fyo, '2026-Q4')).before, null);
  const cal = await calendar(c, '2026-11-15');
  t.deepEqual([cal.due('2026-09'), cal.due('2026-Q4')], [-45, -35]);
  t.ok(cal.tie.ties, JSON.stringify(cal.tie));
  await closeAll();
  t.end();
});

const SUPPLEMENTARY = { kind: 'supplementary', filedOn: '2026-10-22' };
const LATE: [number, number, string][] = [[100, 1, '6422']];

test('403: what a supplementary return changed in [43], in both orders', async (t) => {
  for (const taken of [false, true]) {
    const c = await company(MONTHLY);
    await c.buy([[500, 1, '6422']], '2026-08-05');
    await c.sell(10, '2026-09-05');
    saved(t, await file(c, '2026-08', { '40': 0, '43': 50 }));
    if (!taken) saved(t, await file(c, '2026-09', { '40': 0, '43': 40 }));
    await c.buy(LATE, '2026-08-25');
    if (taken)
      saved(t, await file(c, '2026-09', { '40': 0, '43': 50, '38': 10 }));
    const v22 = taken ? 50 : 40;
    const named = taken ? [] : [['2026-08', 10, 0, 0]];
    const at = async (what: string) => {
      const oct = await read(c, '2026-10');
      t.deepEqual([oct.v('22'), oct.later], [v22, named], what);
      return oct;
    };
    await at('before it');
    saved(
      t,
      await file(
        c,
        '2026-08',
        { '40': 0, '43': 60 },
        { ...SUPPLEMENTARY, record: 1 }
      )
    );
    const oct = await at('after it');
    if (!taken) {
      t.match(
        oct.message,
        /raised the credit in \[43\] by 10000000\.00.*\[38\]/
      );
      saved(t, await file(c, '2026-10', { '40': 0, '43': 50, '38': 10 }));
      t.deepEqual((await read(c, '2026-11')).later, [], 'October has it');
      t.equal((await read(c, '2026-11')).v('22'), 50);
      // Lowered again, though nothing in the books says so.
      saved(
        t,
        await file(
          c,
          '2026-08',
          { '40': 0, '43': 60 },
          { ...SUPPLEMENTARY, record: 3, filedOn: '2026-11-22' }
        )
      );
      t.deepEqual((await read(c, '2026-11')).later, [], 'nor by another one');
    }
    await closeAll();
  }
  t.end();
});

test('403: a supplementary return that lowered [43] is for [37]', async (t) => {
  const c = await company(MONTHLY);
  await c.buy([[500, 1, '6422']], '2026-08-05');
  saved(t, await file(c, '2026-08', { '40': 0, '43': 50 }));
  saved(t, await file(c, '2026-09', { '40': 0, '43': 50 }));
  await c.sell(10, '2026-08-25');
  let oct = await read(c, '2026-10');
  t.deepEqual(oct.later, [['2026-08', 0, 10, 0]]);
  t.match(
    oct.message,
    /credit on the return for \S+ was too high by that amount.*\[37\]/
  );
  t.doesNotMatch(oct.message, /was too low/);
  const more = { ...SUPPLEMENTARY, record: 1 };
  saved(t, await file(c, '2026-08', { '40': 0, '43': 40 }, more));
  oct = await read(c, '2026-10');
  t.deepEqual(oct.later, [['2026-08', 0, 10, 0]]);
  t.match(oct.message, /lowered the credit in \[43\] by 10000000\.00.*\[37\]/);
  saved(t, await file(c, '2026-10', { '40': 0, '43': 40, '37': 10 }));
  t.deepEqual((await read(c, '2026-11')).later, []);
  await closeAll();
  t.end();
});

test('403: a part in [38] or [37] counts as far as it goes', async (t) => {
  for (const [late, line, had, v40] of [
    ['bill', '38', 8, 52],
    ['sale', '37', 7, 67],
  ] as const) {
    const c = await company(MONTHLY);
    await c.sell(50, '2026-08-05');
    await c.sell(60, '2026-09-05');
    saved(t, await file(c, '2026-08', { '40': 50, '43': 0 }));
    const up = late === 'bill';
    if (up) await c.buy(LATE, '2026-08-25');
    else await c.sell(10, '2026-08-25');
    saved(t, await file(c, '2026-09', { '40': v40, '43': 0, [line]: had }));
    const rest = 10 - had;
    let oct = await read(c, '2026-10');
    t.deepEqual(
      oct.later,
      [['2026-08', up ? rest : 0, up ? 0 : rest, 0]],
      late
    );
    t.ok(
      oct.message.includes(
        `named 10000000.00 for [${line}] of the return for 2026-09, and ${had}000000.00 of it was filed there. Look at the returns you filed before you file the other ${rest}000000.00.`
      ),
      oct.message
    );
    // What is entered after that is named by itself.
    if (up) await c.buy([[40, 1, '6422']], '2026-08-26');
    else await c.sell(4, '2026-08-26');
    oct = await read(c, '2026-10');
    t.deepEqual(oct.later, [
      ['2026-08', up ? rest + 4 : 0, up ? 0 : rest + 4, 0],
    ]);
    t.match(oct.message, /Entered after the return for 2026-08.*4000000\.00/);
    await closeAll();
  }
  t.end();
});

test('403: the oldest first, and VAT at customs last', async (t) => {
  const c = await company(MONTHLY);
  await c.sell(50, '2026-07-05');
  await c.sell(50, '2026-08-05');
  await customs(c, '2026-08-10', 33);
  await c.sell(60, '2026-09-05');
  saved(t, await file(c, '2026-07', { '40': 50, '43': 0 }));
  saved(t, await file(c, '2026-08', { '40': 50, '43': 0, '24a': 0 }));
  await c.buy(LATE, '2026-07-25');
  await c.buy(LATE, '2026-08-25');
  const sep = { '40': 35, '43': 0, '24a': 0, '38': 25 };
  saved(t, await file(c, '2026-09', sep));
  const oct = await read(c, '2026-10');
  t.deepEqual(oct.later, [], '20 for the two bills');
  t.ok(
    oct.imports.includes(
      'named 33000000.00 for [38] of the return for 2026-09, and 5000000.00 of it was filed there. Look at the returns you filed before you file the other 28000000.00.'
    ),
    oct.imports
  );
  t.doesNotMatch(oct.imports, /finds on no filed return/);
  await closeAll();
  t.end();
});

test('403: with too little for two months, the older one has it', async (t) => {
  const c = await company(MONTHLY);
  await c.sell(50, '2026-07-05');
  await c.sell(50, '2026-08-05');
  await c.sell(60, '2026-09-05');
  saved(t, await file(c, '2026-07', { '40': 50, '43': 0 }));
  saved(t, await file(c, '2026-08', { '40': 50, '43': 0 }));
  await c.buy(LATE, '2026-07-25');
  await c.buy(LATE, '2026-08-25');
  saved(t, await file(c, '2026-09', { '40': 46, '43': 0, '38': 14 }));
  t.deepEqual((await read(c, '2026-10')).later, [['2026-08', 6, 0, 0]]);
  await closeAll();
  t.end();
});

test('403: a typing mistake corrected later names nothing again', async (t) => {
  // Filed with 5 more than Pacioli has: the owner knows why.
  const c = await company(MONTHLY);
  await c.buy([[500, 1, '6422']], '2026-08-05');
  saved(t, await file(c, '2026-08', { '40': 0, '43': 65 }));
  await c.buy(LATE, '2026-08-25');
  saved(t, await file(c, '2026-09', { '40': 0, '43': 75, '38': 10 }));
  t.deepEqual((await read(c, '2026-10')).later, []);
  const { then } = (await vatFiledPage(c.fyo, '2026-08')) as Any;
  saved(
    t,
    await save(c, {
      period: '2026-08',
      kind: 'corrected',
      record: 1,
      filedOn: '2026-09-20',
      figures: { '40': '0', '43': String(55 * M) },
      shown: { '40': '0', '43': String(-Number(then.net)) },
    })
  );
  t.deepEqual((await read(c, '2026-10')).later, [], 'September has it still');
  await closeAll();
  t.end();
});

test('403: [24a] explains a part of the difference', async (t) => {
  const c = await company(MONTHLY);
  await c.sell(50, '2026-08-05');
  await customs(c, '2026-08-10', 6);
  for (const [v40, words] of [
    [44, /The difference is the 6000000\.00 of VAT paid at customs/],
    [41, /doesn’t explain all of it\. Apart from that, 3000000\.00 less VAT/],
    [48, /doesn’t explain all of it\. Apart from that, 4000000\.00 more VAT/],
  ] as const) {
    saved(t, await file(c, '2026-08', { '40': v40, '43': 0, '24a': 6 }));
    const r = (
      await invokeAgentTool(c.fyo, 'get_vat_return', { period: '2026-08' })
    ).result as Any;
    const differs = r.issues.find((x: Any) => x.code === 'FILED_DIFFERS');
    t.match(String(differs?.message), words);
    const { record } = (await vatFiledPage(c.fyo, '2026-08')) as Any;
    saved(
      t,
      await save(c, {
        period: '2026-08',
        kind: 'undone',
        record: record.record,
      })
    );
  }
  await closeAll();
  t.end();
});

test('403: VAT at customs entered late hides no bill or sale', async (t) => {
  const c = await company(MONTHLY);
  await c.sell(50, '2026-08-05');
  const gone = await c.buy([[130, 1, '6422']], '2026-08-06');
  saved(t, await file(c, '2026-08', { '40': 37, '43': 0 }));
  const entry = await customs(c, '2026-08-10', 6);
  await c.buy([[30, 1, '6422']], '2026-08-25');
  await gone.cancel();
  let sep = await read(c, '2026-09');
  t.deepEqual(sep.later, [['2026-08', 3, 13, 0]]);
  t.notOk(sep.documents.includes(entry.name), 'named by itself');
  t.match(
    sep.imports,
    /have 6000000\.00 of VAT paid at customs .* finds on no filed return\. Look at/
  );
  // On the filed return, and cancelled since.
  saved(
    t,
    await file(
      c,
      '2026-08',
      { '40': 41, '43': 0, '24a': 6 },
      { ...SUPPLEMENTARY, record: 1 }
    )
  );
  await entry.cancel();
  await c.buy([[20, 1, '6422']], '2026-08-26');
  sep = await read(c, '2026-09');
  t.deepEqual(sep.later, [['2026-08', 2, 0, 0]]);
  t.match(sep.imports, /have 6000000\.00 more of VAT paid at customs/);
  await closeAll();
  t.end();
});

test('403: nor does a payment of the tax, or another entry', async (t) => {
  const c = await company(MONTHLY);
  await c.sell(40, '2026-07-05');
  await c.sell(50, '2026-08-05');
  const gone = await c.sell(12, '2026-08-06');
  saved(t, await file(c, '2026-07', { '40': 40, '43': 0 }));
  saved(t, await file(c, '2026-08', { '40': 62, '43': 0 }));
  // July's tax, paid in August and entered late.
  await pay(c, '2026-08-20', 40);
  t.deepEqual((await read(c, '2026-09')).later, [], 'on no return');
  await c.sell(7, '2026-08-25');
  await gone.cancel();
  await c.entry('2026-08-26', [
    ['1331', 5],
    ['1121', -5],
  ]);
  await c.buy([[30, 1, '6422']], '2026-08-27');
  t.deepEqual(
    (await read(c, '2026-09')).later,
    [['2026-08', 15, 7, 0]],
    'the sales and the bill, each its way'
  );
  await closeAll();
  t.end();
});

test('403: for a month without a record, it asks', async (t) => {
  const c = await company(MONTHLY);
  await c.sell(50, '2026-08-05');
  await c.sell(30, '2026-09-05');
  saved(t, await file(c, '2026-09', { '40': 30, '43': 0 }));
  t.deepEqual((await read(c, '2026-10')).later, [], 'August as it was');
  await c.buy(LATE, '2026-08-25');
  let oct = await read(c, '2026-10');
  t.deepEqual(oct.later, [['2026-08', 10, 0, 0]]);
  t.match(oct.message, /for 2026-08 after the return for 2026-09 was recorded/);
  t.match(oct.message, /Was it on the return you filed then\?.*\[38\]/);
  await c.sell(7, '2026-07-25');
  oct = await read(c, '2026-10');
  t.deepEqual(oct.later, [
    ['2026-07', 0, 7, 0],
    ['2026-08', 10, 0, 0],
  ]);
  t.match(oct.message, /about a supplementary return for 2026-07/);
  // Its own record answers that: August was filed with the bill.
  saved(t, await file(c, '2026-08', { '40': 33, '43': 0, '37': 0 }));
  t.deepEqual((await read(c, '2026-10')).later, [['2026-07', 0, 7, 0]]);
  await closeAll();
  t.end();
});

test('403: a month without a record, its late documents cancelled again', async (t) => {
  const c = await company(MONTHLY);
  await c.buy([[500, 1, '6422']], '2026-08-05');
  saved(t, await file(c, '2026-08', { '40': 0, '43': 50 }));
  // September has no record; October goes on from the books.
  saved(t, await file(c, '2026-10', { '40': 0, '43': 50 }));
  const bill = await c.buy(LATE, '2026-09-25');
  const sale = await c.sell(7, '2026-09-26');
  t.deepEqual((await read(c, '2026-11')).later, [['2026-09', 10, 7, 0]]);
  saved(t, await file(c, '2026-11', { '37': 7, '38': 10, '40': 0, '43': 53 }));
  t.deepEqual((await read(c, '2026-12')).later, [], 'both are on a return');
  await bill.cancel();
  let dec = await read(c, '2026-12');
  t.deepEqual(dec.later, [['2026-09', 0, 10, 0]]);
  t.match(dec.message, /\[38\] of the return filed for 2026-11 has 10000000/);
  await sale.cancel();
  dec = await read(c, '2026-12');
  t.deepEqual(dec.later, [['2026-09', 7, 10, 0]], 'with no document left');
  await closeAll();
  t.end();
});

test('403: [22] from the books after a gap settles what was before', async (t) => {
  const c = await company(MONTHLY);
  await c.buy([[500, 1, '6422']], '2026-07-05');
  saved(t, await file(c, '2026-07', { '40': 0, '43': 50 }));
  await c.buy([[40, 1, '6422']], '2026-07-20');
  t.deepEqual((await read(c, '2026-08')).later, [['2026-07', 4, 0, 0]]);
  // August has no record, so September's [22] has the 4 already.
  saved(t, await file(c, '2026-09', { '40': 0, '43': 54 }));
  let oct = await read(c, '2026-10');
  t.deepEqual([oct.v('22'), oct.later], [54, []]);
  await c.buy(LATE, '2026-07-25');
  oct = await read(c, '2026-10');
  t.deepEqual([oct.v('22'), oct.later], [54, [['2026-07', 10, 0, 0]]]);
  saved(
    t,
    await file(
      c,
      '2026-07',
      { '40': 0, '43': 64 },
      { ...SUPPLEMENTARY, record: 1 }
    )
  );
  oct = await read(c, '2026-10');
  t.deepEqual(oct.later, [['2026-07', 10, 0, 0]], '10, not 14');
  t.match(
    oct.message,
    /\[22\] of the return filed for 2026-09 came from the books\. By the return recorded for 2026-07 after that, it was 10000000\.00 too low/
  );
  // A further return for September: its first one had the 4 in [22].
  const { now } = (await vatFiledPage(c.fyo, '2026-09')) as Any;
  t.deepEqual([n(now.net), n(now.asks['38'])], [-54, 10]);
  await closeAll();
  t.end();
});

test('403: from a record with only [43] as well', async (t) => {
  const c = await company(MONTHLY);
  await c.buy([[500, 1, '6422']], '2026-06-05');
  saved(t, await file(c, '2026-06', { '43': 50 }));
  t.deepEqual((await read(c, '2026-07')).later, []);
  await c.buy(LATE, '2026-06-25');
  await c.buy([[30, 1, '6422']], '2026-05-25');
  const jul = await read(c, '2026-07');
  t.equal(jul.v('22'), 50);
  t.deepEqual(jul.later, [
    ['2026-05', 3, 0, 0],
    ['2026-06', 10, 0, 0],
  ]);
  await closeAll();
  t.end();
});

test('403: a bill entered again to correct it is one document', async (t) => {
  for (const no of ['0000123', '']) {
    const c = await company(MONTHLY);
    const paper = no ? { invoiceSeries: '1C26TAA', invoiceNumber: no } : {};
    await c.sell(50, '2026-08-05');
    const bill = await c.buy(LATE, '2026-08-07', paper);
    const other = await c.buy(LATE, '2026-08-08', {});
    saved(t, await file(c, '2026-08', { '40': 30, '43': 0 }));
    await bill.cancel();
    // With a number the day can be what was wrong.
    const day = no ? '2026-08-09' : '2026-08-07';
    await c.buy([[110, 1, '6422']], day, paper);
    t.deepEqual(
      (await read(c, '2026-09')).later,
      [['2026-08', 1, 0, 0]],
      no || 'by its day'
    );
    await other.cancel();
    await c.buy([[80, 1, '6422']], '2026-08-12');
    t.deepEqual(
      (await read(c, '2026-09')).later,
      [['2026-08', 9, 10, 0]],
      'another paper is another document'
    );
    await closeAll();
  }
  t.end();
});

test('403: what was taken in and is gone, or is on two returns', async (t) => {
  const c = await company(MONTHLY);
  await c.sell(50, '2026-08-05');
  await c.sell(60, '2026-09-05');
  saved(t, await file(c, '2026-08', { '40': 50, '43': 0 }));
  const bill = await c.buy(LATE, '2026-08-25');
  saved(t, await file(c, '2026-09', { '40': 50, '43': 0, '38': 10 }));
  t.deepEqual((await read(c, '2026-10')).later, []);
  await bill.cancel();
  const oct = await read(c, '2026-10');
  t.deepEqual(oct.later, [['2026-08', 0, 10, 0]]);
  t.match(
    oct.message,
    /for 2026-09 has 10000000\.00 for 2026-08 that the books/
  );
  t.match(oct.message, /too low: .*for 2026-09, with interest/);
  t.doesNotMatch(oct.message, /\[37\] of the return being made/);
  await closeAll();
  t.end();
});

test('403: gone from a return with a credit; on two returns only where both have it', async (t) => {
  // September's return with a credit: the difference goes on in [37].
  let c = await company(MONTHLY);
  await c.sell(50, '2026-08-05');
  await c.buy([[600, 1, '6422']], '2026-09-05');
  saved(t, await file(c, '2026-08', { '40': 50, '43': 0 }));
  let bill = await c.buy(LATE, '2026-08-25');
  saved(t, await file(c, '2026-09', { '40': 0, '43': 70, '38': 10 }));
  await bill.cancel();
  let oct = await read(c, '2026-10');
  t.deepEqual(oct.later, [['2026-08', 0, 10, 0]]);
  t.match(oct.message, /credit on that return was too high by it.*\[37\]/);
  t.doesNotMatch(oct.message, /too low/);
  saved(t, await file(c, '2026-10', { '40': 0, '43': 60, '37': 10 }));
  t.deepEqual((await read(c, '2026-11')).later, [], 'done, as it said');
  await closeAll();

  // August filed once more after that: the same figures don't have the bill.
  for (const [again, says] of [
    [50, /has 10000000\.00 for 2026-08 that the books/],
    [40, /10000000\.00 for 2026-08 was deducted twice/],
  ] as [number, RegExp][]) {
    c = await company(MONTHLY);
    await c.sell(50, '2026-08-05');
    await c.sell(60, '2026-09-05');
    saved(t, await file(c, '2026-08', { '40': 50, '43': 0 }));
    bill = await c.buy(LATE, '2026-08-25');
    saved(t, await file(c, '2026-09', { '40': 50, '43': 0, '38': 10 }));
    if (again === 50) await bill.cancel();
    saved(
      t,
      await file(
        c,
        '2026-08',
        { '40': again, '43': 0 },
        { ...SUPPLEMENTARY, record: 1 }
      )
    );
    oct = await read(c, '2026-10');
    t.deepEqual(oct.later, [['2026-08', 0, 10, 0]], `August again: ${again}`);
    t.match(oct.message, says);
    t.equal(/deducted twice/.test(oct.message), again === 40);
    t.match(oct.message, /too low: .*for 2026-09, with interest/);
    await closeAll();
  }

  // The same with [37]: a sale entered late, then on August's own as well.
  for (const [again, says] of [
    [50, /has 20000000\.00 for 2026-08 that the books/],
    [70, /20000000\.00 for 2026-08 was given back twice/],
  ] as [number, RegExp][]) {
    c = await company(MONTHLY);
    await c.sell(50, '2026-08-05');
    await c.sell(60, '2026-09-05');
    saved(t, await file(c, '2026-08', { '40': 50, '43': 0 }));
    const sale = await c.sell(20, '2026-08-25');
    saved(t, await file(c, '2026-09', { '40': 80, '43': 0, '37': 20 }));
    if (again === 50) await sale.cancel();
    saved(
      t,
      await file(
        c,
        '2026-08',
        { '40': again, '43': 0 },
        { ...SUPPLEMENTARY, record: 1 }
      )
    );
    oct = await read(c, '2026-10');
    t.deepEqual(oct.later, [['2026-08', 20, 0, 0]], `August again: ${again}`);
    t.match(oct.message, says);
    t.equal(/given back twice/.test(oct.message), again === 70);
    t.match(oct.message, /\[38\] of the return being made/);
    saved(t, await file(c, '2026-10', { '40': 0, '43': 20, '38': 20 }));
    t.deepEqual((await read(c, '2026-11')).later, [], 'done, as it said');
    await closeAll();
  }
  t.end();
});

test('403: VAT withheld for a contractor, entered late, says its documents', async (t) => {
  const c = await company(MONTHLY);
  const add = async (schemaName: string, values: Any) => {
    const doc = c.fyo.doc.getNewDoc(schemaName, values) as Any;
    await doc.sync();
    return doc;
  };
  const contractors = (list: string[]) =>
    add('FctReturnChoice', {
      choice: 'fctContractors',
      year: '2026',
      value: JSON.stringify(list),
      approverId: 'Owner',
      reason: 'test',
      actionId: 'z',
    });
  await add('Party', {
    name: 'Contractor',
    role: 'Supplier',
    defaultAccount: c.acc('331'),
    foreignContractor: true,
    fctVatGroup: 'services',
    fctCitLine: 'services',
    fctPriceIncludesTax: 'includes',
  });
  await contractors(['Contractor']);
  /** The contractor's part has its name, as [account, million đồng]. */
  const theirs = async (rows: [string, number][]) => {
    const doc = await add('JournalEntry', {
      entryType: 'Journal Entry',
      date: dateFromISO('2026-08-25'),
      accounts: rows.map(([code, v]) => ({
        account: c.acc(code),
        ...(code === '331' ? { party: 'Contractor' } : {}),
        [v > 0 ? 'debit' : 'credit']: c.fyo.pesa(Math.abs(v) * M),
      })),
    });
    await doc.submit();
    return doc;
  };
  await c.sell(50, '2026-08-05');
  await c.sell(30, '2026-09-05');
  const early = await c.buy(LATE, '2026-08-05');
  saved(t, await file(c, '2026-08', { '40': 40, '43': 0 }));
  const cost = await theirs([
    ['6422', 100],
    ['331', -100],
  ]);
  const paid = await theirs([
    ['331', 100],
    ['1121', -100],
  ]);
  let sep = await read(c, '2026-09');
  t.deepEqual(sep.later, [['2026-08', 5, 0, 0]], '5% of 100');
  t.deepEqual(sep.documents, [cost.name, paid.name]);
  t.match(sep.message, /5000000\.00 of it is VAT withheld .*the voucher/);
  const bill = await c.buy(LATE, '2026-08-25');
  // The tax itself on 33311 is no output VAT of the company.
  await c.entry('2026-08-25', [
    ['1331', 5],
    ['33311', -5],
  ]);
  sep = await read(c, '2026-09');
  t.deepEqual(sep.later, [['2026-08', 15, 0, 0]], 'and a bill of 10');
  t.match(
    sep.message,
    /15000000\.00 less VAT .* 5000000\.00 of it is VAT with/
  );
  t.deepEqual(
    [...sep.documents].sort(),
    [cost.name, paid.name, bill.name].sort(),
    'not the entry of the tax'
  );
  await paid.cancel();
  t.deepEqual((await read(c, '2026-09')).later, [['2026-08', 10, 0, 0]]);

  // VAT on the contractor's own bill is on no return, and hides nothing.
  const own = (day: string) =>
    c.buy([[300, 1, '6422']], day, { party: 'Contractor' });
  await bill.cancel();
  const theirBill = await own('2026-08-26');
  await early.cancel();
  sep = await read(c, '2026-09');
  t.deepEqual(sep.later, [['2026-08', 0, 10, 0]], 'the bill that is gone');
  t.deepEqual(sep.documents, [early.name], `not ${String(theirBill.name)}`);
  t.doesNotMatch(sep.message, /withheld/);
  // Nor is it asked about for a month without a record.
  await own('2026-07-26');
  t.deepEqual((await read(c, '2026-09')).later, [['2026-08', 0, 10, 0]]);
  // A part of it filed: the owner says whose that was.
  await theirs([
    ['331', 100],
    ['1121', -100],
  ]);
  const both = await read(c, '2026-09');
  t.deepEqual(both.later, [['2026-08', 5, 10, 0]]);
  t.equal(
    both.message.split('VAT withheld').length,
    2,
    'the voucher is asked for once: beside what can be deducted'
  );
  await c.buy(LATE, '2026-08-27');
  saved(t, await file(c, '2026-09', { '40': 31, '43': 0, '37': 10, '38': 9 }));
  const oct = await read(c, '2026-10');
  t.deepEqual(oct.later, [['2026-08', 6, 0, 0]]);
  // The 9 were the bill's, so the contractor's part is left, and its voucher.
  t.match(oct.message, /5000000\.00 of it is VAT withheld/);
  await closeAll();
  t.end();
});

test('403: a car’s own part of [37] isn’t what was named', async (t) => {
  for (const [in37, rest] of [
    [50, 0],
    [46, 4],
  ]) {
    const c = await company(MONTHLY);
    const bill = await c.buy([[2000]]);
    saved(t, await file(c, '2026-08', { '40': 0, '43': 200 }));
    // 40 of the car's VAT is above the limit, for [37] of September.
    saved(t, await c.answer(bill, [2000]));
    saved(
      t,
      await c.send({
        bill: bill.name,
        period: '2026-08',
        enteredIn: '2026-09',
      })
    );
    await c.sell(10, '2026-08-25');
    t.deepEqual((await read(c, '2026-09')).later, [['2026-08', 0, 10, 0]]);
    const f = { '40': 0, '43': 200 - in37, '37': in37 };
    saved(t, await file(c, '2026-09', f));
    t.deepEqual(
      (await read(c, '2026-10')).later,
      rest ? [['2026-08', 0, rest, 0]] : [],
      `${in37} in [37]`
    );
    await closeAll();
  }
  t.end();
});

test('403: books in dollars, the record in đồng', async (t) => {
  const c = (await dollarCompany('USD')) as Any;
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  await c.invoice(false, '2026-08-05', 50 * M);
  await c.invoice(true, '2026-09-05', 10 * M);
  const before = await read(c, '2026-09');
  saved(t, await file(c, '2026-08', { '40': 0, '43': 45 }));
  const sep = await read(c, '2026-09');
  t.deepEqual([before.v('22'), sep.v('22')], [0, 45], 'no [43] to ask for');
  const cal = await c.calendar('2026-10-05');
  t.deepEqual(
    ['2026-08', '2026-09'].map((p) => n(cal.of(`vn-vat-${p}`).amount)),
    [-45, -35],
    'ended months are in đồng'
  );
  await c.invoice(false, '2026-08-20', 5 * M);
  t.deepEqual((await read(c, '2026-09')).later, [['2026-08', 5, 0, 0]]);
  await closeDollars();
  await closeAll();
  t.end();
});

test('close', async (t) => {
  await closeAll();
  t.end();
});
