/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 381: the owner answers about a car over the limit: what is saved, in
 * which return it counts, and what is refused. Synthetic companies.
 */
import test from 'tape';
import { companyToday } from 'models/companyTimeZone';
import { withReturnReason } from 'tests/helpers';
import { handleApprovalsRequest } from '../approverHttp';
import { carLimitHistory } from '../carLimitAnswers';
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';
import { Any, closeAll, make, TOKEN } from './vatCompany287';

const M = 1_000_000;
const dong = (millions: number) => String(millions * M);

const company = async () => {
  const c = await make(
    'tt133',
    { vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' } },
    false
  );
  const { fyo } = c;
  const today = await companyToday(fyo);
  const buy = async (
    lines: [price: number, quantity?: number, account?: string][],
    date = '2026-08-05'
  ) => {
    const doc = fyo.doc.getNewDoc('PurchaseInvoice', {
      party: 'NCC',
      account: c.acc('331'),
      date: dateFromISO(date),
      items: lines.map(([price, quantity = 1, account = '2111']) => ({
        item: 'Dịch vụ',
        quantity,
        rate: fyo.pesa(price * M),
        tax: 'VAT-10-IN',
        account: c.acc(account),
      })),
    } as Any) as Any;
    await doc.sync();
    await doc.submit();
    return doc;
  };
  const giveBack = async (bill: Any, part: number, date: string) => {
    const note = withReturnReason(await bill.getReturnDoc()) as Any;
    note.date = dateFromISO(date);
    await note.items[0].set('quantity', -part);
    await note.sync();
    await note.submit();
  };
  const send = async (vatCarLimit: Any, more: Any = {}) =>
    (await handleApprovalsRequest(
      {
        method: 'POST',
        action: 'settings',
        query: {},
        body: {
          vatCarLimit,
          approverId: 'Chủ',
          approverKind: 'human',
          reason: 'test',
          ...more.body,
        },
        headers: { authorization: `Bearer ${more.token ?? TOKEN}` },
      } as Any,
      { getFyo: () => fyo } as Any
    )) as Any;
  /** One car for each price, on the bill's first line. */
  const answer = (bill: Any, prices: number[], more: Any = {}) =>
    send({
      bill: bill.name,
      period: '2026-08',
      cars: prices.map((x) => ({
        line: bill.items[0].name,
        price: dong(x),
        answer: 'limited',
      })),
      ...more,
    });
  const line25 = async (period = '2026-08') => {
    const ret = (await invokeAgentTool(fyo, 'get_vat_return', { period }))
      .result as Any;
    return Number(ret.indicators.find((x: Any) => x.id === '25').value) / M;
  };
  return { ...c, today, buy, giveBack, send, answer, line25 };
};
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

  const back = () => c.send({ bill: bill.name, period: '2026-08', cars: null });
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
  });
  t.deepEqual(placed(more), {
    counts: [
      ['25', '2026-08', 40],
      ['37', month, 50],
    ],
    open: null,
  });
  t.equal(await c.line25(), 210, 'what was filed stays');
  const less = await c.answer(bill, [1700], {
    filed: { credit: dong(210), refund: '0' },
  });
  t.equal(less.status, 400);
  t.match(less.payload.error, /ask the accountant to declare it/);
  t.equal(await c.line25(), 210);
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
  await no(of({}), /one of cars, split or enteredIn/);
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
  t.equal((await of({ cars: null })).status, 200);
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
