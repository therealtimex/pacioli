/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 381: the owner answers about a car over the limit: what is saved, in
 * which return it counts, and what is refused. Synthetic companies.
 */
import test from 'tape';
import { carLimitHistory } from '../carLimitAnswers';
import { company, dong, M } from './carCompany381';
import { Any, closeAll } from './vatCompany287';

const placed = (r: Any) => {
  const { counts, open } = r.payload.vatCarLimitRequest.after;
  return {
    counts: counts.map((x: Any) => [x.line, x.period, Number(x.amount) / M]),
    open: open && Number(open) / M,
  };
};

test('issue 381: the owner’s answer, and in which return it counts', async (t) => {
  const c = await company();
  const month = c.today.slice(0, 7);
  const bill = await c.buy([[2000]]);
  const filed = (credit: number, refund = 0) => ({
    filed: { credit: dong(credit), refund: dong(refund) },
  });

  const r = await c.answer(bill, [2000], { filed: null });
  t.equal(r.status, 200, JSON.stringify(r.payload).slice(0, 300));
  t.ok(r.payload.changed);
  t.deepEqual(placed(r), { counts: [['25', '2026-08', 40]], open: null });
  t.equal(await c.line25(), 160, 'not filed');
  const again = await c.answer(bill, [2000], { filed: null });
  t.notOk(again.payload.changed, 'the same answer again changes nothing');
  t.equal((await carLimitHistory(c.fyo)).length, 1);
  const [action] = (await c.fyo.db.getAllRaw('ApproverAction', {
    fields: ['name', 'action', 'approverId'],
    filters: { action: 'set_vat_car_limit' },
  })) as Any[];
  t.equal(action.approverId, 'Chủ', 'it is in the owner’s log');
  t.equal((await carLimitHistory(c.fyo))[0].actionId, action.name);

  const back = () =>
    c.send({
      ...{ bill: bill.name, period: '2026-08' },
      ...{ cars: null, declared: false },
    });
  t.equal((await back()).status, 200);
  t.equal(await c.line25(), 200, 'taken back');
  t.equal((await back()).status, 400, 'nothing left to take back');

  for (const [why, given, counts, open, on25] of [
    ['VAT to pay', filed(0), [['25', '2026-08', 40]], null, 160],
    [
      'a refund that gets smaller',
      filed(200, 180),
      [['25', '2026-08', 40]],
      null,
      160,
    ],
    ['a refund that can stay', filed(200, 160), [['37', month, 40]], null, 200],
    ['less credit', filed(200), [['37', month, 40]], null, 200],
    ['less credit than that', filed(20), [], 40, 200],
  ] as [string, Any, Any, number | null, number][]) {
    const x = await c.answer(bill, [2000], given);
    t.equal(x.status, 200, `filed: ${why}`);
    t.deepEqual(placed(x), { counts, open });
    t.equal(await c.line25(), on25);
    await back();
  }
  t.equal(
    (
      await c.send({
        bill: bill.name,
        period: '2026-Q3',
        filed: filed(200).filed,
        cars: [
          { line: bill.items[0].name, price: dong(2000), answer: 'limited' },
        ],
      })
    ).payload.vatCarLimitRequest.after.counts[0].period,
    `${c.today.slice(0, 4)}-Q${Math.ceil(Number(month.slice(5)) / 3)}`,
    'by quarter'
  );
});

test('issue 381: an answer changed after its return was filed', async (t) => {
  const c = await company();
  const bill = await c.buy([[2500]]);
  const month = c.today.slice(0, 7);
  t.equal((await c.answer(bill, [2000], { filed: null })).status, 200);
  const more = await c.answer(bill, [2500], {
    filed: { credit: dong(210), refund: '0' },
    declared: true,
  });
  t.deepEqual(placed(more), {
    counts: [
      ['25', '2026-08', 40],
      ['37', month, 50],
    ],
    open: null,
  });
  t.equal(await c.line25(), 210, 'what was filed stays');
  const less = await c.answer(bill, [1700], { declared: true });
  t.equal(less.status, 400);
  t.match(less.payload.error, /40000000(\.00)? of the VAT on .* is taken off/);
  t.match(less.payload.error, /declare the 30000000(\.00)? in the return for/);
  t.match(
    less.payload.error,
    /take as \[22\] the \[43\] of the return for the period just before it, as first filed/
  );
  t.equal(await c.line25(), 210);
});

test('issue 381: whether a filed return has the answer', async (t) => {
  const c = await company();
  const month = c.today.slice(0, 7);
  const bill = await c.buy([[2000]]);
  const send = (more: Any) =>
    c.send({ bill: bill.name, period: '2026-08', ...more });
  const transport = (more: Any) =>
    c.answer(bill, [], {
      cars: [
        {
          line: bill.items[0].name,
          price: dong(2000),
          answer: 'transportTourismHotel',
        },
      ],
      ...more,
    });
  const no = async (r: Any, words: RegExp, on25: number) => {
    const { status, payload } = await r;
    t.equal(status, 400);
    t.match(`${payload.details?.field}: ${payload.error}`, words);
    t.equal(await c.line25(), on25, 'nothing moved');
  };
  // Answered first, then filed with the 40 off.
  await c.answer(bill, [2000], { filed: null });
  const own = /declared: .*40000000(\.00)? is off \[25\].*2026-08's own/;
  await no(send({ cars: null }), own, 160);
  await no(transport({}), own, 160);
  await no(send({ cars: null, declared: true }), /ask the accountant/, 160);
  await no(transport({ declared: true }), /ask the accountant/, 160);
  await no(
    c.answer(bill, [1800], { declared: true }),
    /and this would leave 20000000(\.00)?\./,
    160
  );
  await no(
    c.answer(bill, [2000], { filed: null, declared: true }),
    /No filed return can have/,
    160
  );
  const same = await c.answer(bill, [2000], { declared: true });
  t.equal(same.status, 200, 'the same again: nothing more to say');
  t.deepEqual(placed(same).counts, [['25', '2026-08', 40]]);
  const filed = await c.read('2026-08');
  t.notOk(
    filed.issue('CAR_LIMIT_APPLIED').filed,
    'no supplementary return for what was filed'
  );
  t.equal(
    filed.ret.carLimit[0].carLimitEntry.input.date,
    c.today,
    'the entry is still there to draft, in no filed period'
  );
  // Filed without it after all: the 40 is for a later return.
  const not = await c.answer(bill, [2000], {
    declared: false,
    filed: { credit: dong(200), refund: '0' },
  });
  t.deepEqual(placed(not).counts, [['37', month, 40]]);
  t.equal(await c.line25(), 200);
  t.equal((await send({ cars: null })).status, 200, 'nothing filed has it');

  // Filed with VAT to pay, answered then: only a supplementary one has it.
  const late = await c.answer(bill, [2000], {
    filed: { credit: '0', refund: '0' },
  });
  t.equal(late.payload.vatCarLimitRequest.after.counts[0].late, true);
  t.ok((await c.read('2026-08')).issue('CAR_LIMIT_APPLIED').filed);
  await no(transport({}), /2026-08's supplementary one/, 160);
  await no(transport({ declared: true }), /ask the accountant/, 160);
  const put = await transport({ declared: false });
  t.equal(put.status, 200, 'a wrong choice is put right at once');
  t.deepEqual(placed(put), { counts: [], open: null });
  t.equal(await c.line25(), 200);
  await no(transport({ declared: true }), /No filed return can have/, 200);
});

test('issue 381: an amount in [37] of a filed return, never marked', async (t) => {
  // For [37] of 2026-09, whose return can be filed; the owner filed it so.
  const start = async () => {
    const c = await company();
    const bill = await c.buy([[2000]]);
    await c.answer(bill, [2000], { filed: { credit: dong(20), refund: '0' } });
    const put = await c.send({
      bill: bill.name,
      period: '2026-08',
      split: { here: '0', later: dong(40), laterPeriod: '2026-09' },
    });
    t.deepEqual(placed(put).counts, [['37', '2026-09', 40]]);
    const back = (more: Any) =>
      c.send({ bill: bill.name, period: '2026-08', cars: null, ...more });
    return { c, bill, back };
  };
  const no = async (r: Any, words: RegExp) => {
    const { status, payload } = await r;
    t.equal(status, 400);
    t.match(`${payload.details?.field}: ${payload.error}`, words);
  };
  const { c, bill, back } = await start();
  const asked = /in37: 2026-09 has ended.*40000000(\.00)? for/;
  const filed = { filed: { credit: dong(200), refund: '0' } };
  await no(back({}), asked);
  await no(c.answer(bill, [1800], filed), asked);
  await no(back({ in37: '2026-09' }), /ask the accountant/);
  await no(back({ in37: '2026-08' }), /in37: 2026-08 isn't a return after/);
  await no(
    c.answer(bill, [1800], { in37: '2026-09' }),
    /\(2026-09\), and this would leave 20000000/
  );
  // The same amount marks it; from then on it is as marked by itself.
  const same = await c.answer(bill, [2000], { in37: '2026-09' });
  t.equal(same.payload.vatCarLimitRequest.after.counts[0].enteredIn, '2026-09');
  await no(back({}), /can't be taken back/);
  await no(back({ in37: '2026-09' }), /can't be taken back/);
  await no(c.answer(bill, [1800], { in37: null }), /would leave 20000000/);
  await no(
    c.answer(bill, [2000], { in37: '2026-09' }),
    /in37: Nothing for .* without its mark/
  );

  // In none: free, and a lower amount is for the return it is found in.
  const other = await start();
  const less = await other.c.answer(other.bill, [1800], {
    ...filed,
    in37: null,
  });
  const month = other.c.today.slice(0, 7);
  t.deepEqual(placed(less).counts, [['37', month, 20]]);
  t.equal((await other.back({})).status, 200, 'a running period asks nothing');
  const third = await start();
  t.equal((await third.back({ in37: null })).status, 200);
});

test('issue 381: two amounts, each in [37] of its own return', async (t) => {
  const c = await company();
  const bill = await c.buy([[2200]]);
  const month = c.today.slice(0, 7);
  const send = (more: Any) =>
    c.send({ bill: bill.name, period: '2026-08', ...more });
  const marks = (r: Any) =>
    r.payload.vatCarLimitRequest.after.counts.map((x: Any) => [
      Number(x.amount) / 1_000_000,
      x.enteredIn,
    ]);
  const filed = { filed: { credit: dong(220), refund: '0' } };
  await c.answer(bill, [2000], { filed: { credit: dong(20), refund: '0' } });
  await send({
    split: { here: '0', later: dong(40), laterPeriod: '2026-09' },
  });
  await send({ enteredIn: '2026-09' });
  const more = await c.answer(bill, [2200], filed);
  t.deepEqual(marks(more), [
    [40, '2026-09'],
    [20, null],
  ]);
  const october = async () => (await c.read('2026-10')).line('22');
  const before = await october();
  const both = await send({ enteredIn: month });
  t.deepEqual(
    marks(both),
    [
      [40, '2026-09'],
      [20, month],
    ],
    'the first stays in its return'
  );
  t.equal(await october(), before, 'and October’s [22] with it');
  t.deepEqual(marks(await send({ enteredIn: null })), [
    [40, '2026-09'],
    [20, null],
  ]);
});

test('issue 381: what the owner can’t save', async (t) => {
  const c = await company();
  const bill = await c.buy([[2000]]);
  const no = async (r: Any, field: string, words: RegExp) => {
    const { status, payload } = await r;
    t.equal(status, 400, field);
    t.match(`${payload.details?.field}: ${payload.error}`, words);
    t.match(payload.error, /Nothing was saved\./);
  };
  const ok = { filed: null };
  await no(
    c.answer(bill, [2200], ok),
    'a price with VAT in it',
    /cars: .*costs 2000000000(\.00)? before VAT.*leave out the VAT/
  );
  await no(c.answer(bill, [1000, 900], ok), 'two cars', /has 1 of .*, not 2/);
  await no(c.answer(bill, [2000]), 'filed or not', /filed: .*has ended/);
  await no(
    c.answer(bill, [2000], { filed: { credit: '1', refund: '2' } }),
    'a refund above the credit',
    /can't be more than the credit/
  );
  await no(
    c.send({
      bill: bill.name,
      period: '2026-08',
      filed: null,
      cars: [{ line: 'x', price: '1', answer: 'limited' }],
    }),
    'another line',
    /isn't a line on a fixed asset/
  );
  await no(
    c.answer(bill, [2000], { ...ok, period: '2026-09' }),
    'another month',
    /isn't a posted bill with VAT deducted on a fixed asset in 2026-09/
  );
  await no(c.answer(bill, [0], ok), 'no price', /isn't an amount in đồng/);

  const now = await c.buy([[2000]], c.today);
  const running = { period: c.today.slice(0, 7) };
  await no(
    c.answer(now, [2000], { ...running, filed: { credit: '0', refund: '0' } }),
    'a period that runs',
    /hasn't ended/
  );
  const open = await c.answer(now, [2000], running);
  t.equal(open.status, 200, 'nothing to say about filing while it runs');

  const delegate = await c.send(
    { bill: bill.name, period: '2026-08', cars: null },
    { body: { approverKind: 'delegate' } }
  );
  t.equal(delegate.payload.code, 'OWNER_ONLY');
  const wrong = await c.send(
    { bill: bill.name, period: '2026-08', cars: null },
    { token: 'another-token-that-is-not-the-owners-0123456789' }
  );
  t.ok(wrong.status === 401 || wrong.status === 403, `${wrong.status}`);
  t.equal((await carLimitHistory(c.fyo)).length, 1, 'only the one that was');
});

test('issue 381: the accountant’s split, and the return that has it', async (t) => {
  const c = await company();
  const month = c.today.slice(0, 7);
  const bill = await c.buy([[2000]]);
  const of = (more: Any) =>
    c.send({ bill: bill.name, period: '2026-08', ...more });
  const split = (here: number, later: number, laterPeriod?: string) =>
    of({ split: { here: dong(here), later: dong(later), laterPeriod } });
  const no = async (r: Any, words: RegExp) => {
    const { status, payload } = await r;
    t.equal(status, 400);
    t.match(payload.error, words);
  };
  await no(split(20, 20, month), /say first which cars are on it/);
  await c.answer(bill, [2000], { filed: { credit: dong(20), refund: '0' } });
  await no(split(20, 30, month), /40000000(\.00)? together/);
  await no(split(20, 20), /in which return's \[37\]/);
  await no(split(20, 20, '2026-08'), /isn't a return after 2026-08/);
  await no(split(20, 20, '2099-01'), /that has begun/);
  await no(of({ enteredIn: month }), /Nothing of .* belongs in \[37\]/);
  await no(of({}), /one of cars, split, afterNote or enteredIn/);
  t.equal(await c.line25(), 200);

  t.deepEqual(placed(await split(20, 20, month)), {
    counts: [
      ['25', '2026-08', 20],
      ['37', month, 20],
    ],
    open: null,
  });
  t.equal(await c.line25(), 180, 'its part is off the bill’s own return');
  await no(split(20, 20, month), /Nothing is open/);

  const entered = await of({ enteredIn: month });
  t.equal(entered.status, 200);
  t.equal(entered.payload.vatCarLimitRequest.after.counts[1].enteredIn, month);
  await no(of({ cars: null }), /say that first/);
  t.equal((await of({ enteredIn: null })).status, 200, 'not there after all');
  await no(of({ cars: null }), /2026-08's supplementary one/);
  t.equal((await of({ cars: null, declared: false })).status, 200);
  t.equal(await c.line25(), 200);
});

test('issue 381: an answer after a debit note', async (t) => {
  const c = await company();
  const bill = await c.buy([[2000]]);
  await c.giveBack(bill, 0.15, '2026-08-20');
  const asked = await c.answer(bill, [2000], { filed: null });
  t.equal(asked.status, 400);
  t.match(asked.payload.error, /price before VAT that is left/);
  const cars = (left: number) => [
    {
      line: bill.items[0].name,
      price: dong(2000),
      left: dong(left),
      answer: 'limited',
    },
  ];
  const r = await c.answer(bill, [], { cars: cars(1700), filed: null });
  t.equal(r.status, 200, JSON.stringify(r.payload).slice(0, 200));
  t.equal(await c.line25(), 160, '200 less 30 for the note, less 10');
  t.equal(
    (await c.answer(bill, [], { cars: cars(1800), filed: null })).status,
    400,
    'more than is left'
  );
});

test('issue 381: closes', async (t) => {
  await closeAll();
  t.pass('closed');
});
