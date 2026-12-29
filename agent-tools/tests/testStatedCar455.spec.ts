/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
/**
 * Issue 455: a car's VAT over the limit belongs in [37] by the owner's answer
 * (issue 381). Once they state the whole line, that part is in it, once: on
 * the page, in the calendar and in what is unpaid. Synthetic companies.
 */
import test from 'tape';
import { company, dong, M, MONTHLY } from './carCompany381';
import { handleViewRequest } from '../viewHttp';
import { knexOf } from './dbFailures';
import { Any, closeAll, TOKEN } from './vatCompany287';
import { save } from './vatFiled403';

const OCT = '2026-10';
test('stated [37] beside a car’s part', async (t) => {
  const c = await company(MONTHLY);
  const bill = await c.buy([[2000]]);
  await c.answer(bill, [2000], { filed: { credit: dong(200), refund: '0' } });
  await c.sell(300, '2026-10-10');
  await c.send({ bill: bill.name, period: '2026-08', enteredIn: OCT });
  const look = async () => {
    const cal = await c.calendar('2026-12-10');
    const oct = await c.read(OCT);
    return {
      calendar: cal.due(OCT),
      page: oct.line('40') as number,
      source: cal.source(OCT) as string,
      ask: (cal.ask(OCT) as string[]).join(' '),
      ret: oct.ret as Any,
    };
  };
  /** The form that records the return: it goes by the books alone. */
  const form = async () => {
    const { payload } = (await handleViewRequest(
      {
        ...{ method: 'GET', route: 'vat-return', query: { period: OCT } },
        headers: { authorization: `Bearer ${TOKEN}` },
      } as Any,
      { getFyo: () => c.fyo } as Any
    )) as Any;
    t.ok(payload.vatFiledPage.now, 'the form has figures');
    return JSON.stringify(payload.vatFiledPage);
  };
  const first = await look();
  const formFirst = await form();
  t.equal(first.calendar, 140, 'before: the car’s part is in the calendar');
  const named = first.ret.namedFor as Any[];
  t.equal(Number(named?.[0]?.amounts?.[0]?.amount) / M, 40, 'and named');
  for (const [v, tax] of [
    [40, 140],
    [55, 155],
    [0, 100],
  ]) {
    const x = (await save(c as Any, undefined, {
      vatLines: { period: OCT, lines: { '37': dong(v) } },
    })) as Any;
    t.equal(x.status, 200, `${v} stated ${String(x.payload?.error ?? '')}`);
    const now = await look();
    t.equal(now.page, tax, `${v}: the page`);
    t.equal(now.calendar, tax, `${v}: the calendar, not twice`);
    t.notOk(/for the car on/.test(now.source), `${v}: no second reason`);
    t.ok(now.ask.includes('as stated by the owner'), `${v}: said beside it`);
    t.equal(
      / Pacioli names 40000000\.00\./.test(now.ask),
      v !== 40,
      `${v}: and what is named`
    );
    t.equal(await form(), formFirst, `${v}: the filed form is the same`);
    const own = now.ret.choices.adjustmentDown;
    t.equal(own.since, null, `${v}: nothing changed since`);
  }
  await save(c as Any, undefined, {
    vatLines: { period: OCT, lines: { '37': null, '38': null } },
  });
  const last = await look();
  t.equal(last.calendar, 140, 'taken back: as before');

  await save(c as Any, undefined, {
    vatLines: { period: OCT, lines: { '37': dong(50), '38': null } },
  });
  await (await knexOf(c.fyo))('ApproverAction')
    .where({ action: 'set_vat_lines' })
    .update({ reason: 'other' });
  const odd = await look();
  t.equal(odd.calendar, 140, 'it can’t be checked: only the car’s part');
  t.ok(odd.ask.includes('can’t be checked with today’s'), 'and that is said');
});

/** All that later months say of [22] and of tax that is still unpaid. */
test('stated [37] beside a car’s part: the months after it', async (t) => {
  const LATER = ['2026-11', '2026-12'];
  for (const paid of [0, 40, 100, 140]) {
    const c = await company(MONTHLY);
    const bill = await c.buy([[2000]]);
    await c.answer(bill, [2000], { filed: { credit: dong(200), refund: '0' } });
    await c.sell(300, '2026-10-10');
    await c.buy([[900, 1, '6422']], '2026-11-03');
    await c.send({ bill: bill.name, period: '2026-08', enteredIn: OCT });
    if (paid)
      await c.entry('2026-11-20', [
        ['33311', paid],
        ['1121', -paid],
      ]);
    const later = async () => {
      const out: Any[] = [];
      for (const p of LATER) {
        const r = await c.read(p);
        out.push([p, r.line('22'), r.issue('UNPAID_VAT_IN_22') ?? null]);
      }
      const cal = await c.calendar('2026-12-10');
      return JSON.stringify([out, LATER.map((p) => cal.due(p)), cal.tie]);
    };
    const before = await later();
    const x = (await save(c as Any, undefined, {
      vatLines: { period: OCT, lines: { '37': dong(40) }, asNamed: true },
    })) as Any;
    t.equal(x.status, 200, `paid ${paid}: stated ${x.payload?.error ?? ''}`);
    t.equal(await later(), before, `paid ${paid}: the same after it`);
  }
});

/** The books' [22] is without the car's part already. */
test('a car’s part, and what a later return says of a stated amount', async (t) => {
  const c = await company(MONTHLY);
  const bill = await c.buy([[2000]]);
  await c.answer(bill, [2000], { filed: { credit: dong(200), refund: '0' } });
  await c.send({ bill: bill.name, period: '2026-08', enteredIn: OCT });
  const said = async () =>
    ((await c.read('2026-12')).issue('STATED_NOT_IN_22')?.message ?? '')
      .match(/For \S+ you stated|\d+\.00 in \[\d+\]|too \w+/g)
      ?.join(' ') ?? '';
  for (const [oct, nov, words] of [
    [{ '37': dong(40) }, {}, ''],
    [
      { '37': dong(55) },
      {},
      'For 2026-10 you stated 55000000.00 in [37] too low',
    ],
    [{ '37': dong(0) }, {}, 'For 2026-10 you stated 0.00 in [37] too high'],
    // Not stated: the car's part counts in October all the same.
    [{ '38': '0' }, {}, ''],
    [
      { '38': '0' },
      { '37': dong(10) },
      'For 2026-11 you stated 10000000.00 in [37] too low',
    ],
  ] as Any[]) {
    for (const [period, its] of [
      [OCT, oct],
      ['2026-11', nov],
    ] as Any[]) {
      if (!Object.keys(its as Any).length) continue;
      const x = (await save(c as Any, undefined, {
        vatLines: { period, lines: { '37': null, '38': null, ...its } },
      })) as Any;
      t.equal(x.status, 200, String(x.payload?.error ?? 'saved'));
    }
    t.equal(await said(), words, JSON.stringify([oct, nov]));
  }
  await closeAll();
});
