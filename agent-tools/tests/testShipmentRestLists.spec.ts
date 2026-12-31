/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * A shipment that is invoiced only in part: named with what is left of it on
 * the VAT return and at the year's end, and on a draft that leaves goods out.
 * Every expected figure was worked out by hand first.
 */
import test from 'tape';
import { goodsAcrossYearEnd } from '../goodsAcrossYearEnd';
import { handleApprovalsRequest } from '../approverHttp';
import { salesAcrossPeriods } from '../salesAcrossPeriods';
import { company, SI, told } from './shipmentRestCompany';
import { closeAll } from './vatCompany287';
import type { Any } from './vatCompany287';

/** What the two lists say of one customer's shipments and invoices. */
async function lists(c: Any, party: string) {
  const mine = (its: Any) =>
    (its ?? [])
      .filter((d: Any) => d.party === party)
      .map((d: Any) => [
        d.partly?.goods.map((g: Any) => `${g.rest} of ${g.shipped}`).join() ??
          'all',
        d.partly?.invoices.length ?? 0,
        ...(d.cost ? [Number(d.cost)] : []),
      ]);
  const year = (await goodsAcrossYearEnd(c.fyo, '2026-12-31')) as Any;
  const month = (await salesAcrossPeriods(
    c.fyo,
    '2026-12-01',
    '2026-12-31'
  )) as Any;
  return {
    year: mine(year?.notInvoiced?.documents),
    notShipped: (year?.notShipped?.documents ?? [])
      .filter((d: Any) => d.party === party)
      .map((d: Any) => Number(d.revenue)),
    month: mine(month?.notInvoiced?.shipments),
    all: { year, month },
  };
}

test('both lists name the rest, with its quantity', async (t) => {
  const c = await company();
  // Bought at 600 each.
  const row = async (
    what: string,
    steps: (x: Any) => Promise<unknown>,
    year: unknown[],
    month: unknown[],
    notShipped: number[] = []
  ) => {
    const x = await c.sale({});
    await steps(x);
    const its = await lists(c, x.party);
    t.deepEqual(
      [its.year, its.month, its.notShipped],
      [year, month, notShipped],
      what
    );
  };
  const seven =
    (then: (x: Any, s: string) => Promise<unknown>) => async (x: Any) =>
      then(x, await x.ship([[7, 1000]]));
  await row(
    '4 of 7',
    seven((x, s) => x.invoice(s, [4])),
    [['3 of 7', 1, 1800]],
    [['3 of 7', 1]]
  );
  await row(
    '4, then 1',
    seven(async (x, s) => {
      await x.invoice(s, [4]);
      await x.invoice(s, [1]);
    }),
    [['2 of 7', 2, 1200]],
    [['2 of 7', 2]]
  );
  await row(
    'none',
    seven(async () => null),
    [['all', 0, 4200]],
    [['all', 0]]
  );
  await row(
    'all',
    seven((x, s) => x.invoice(s, [7])),
    [],
    []
  );
  await row(
    'the other three came back',
    seven(async (x, s) => {
      await x.invoice(s, [4]);
      await x.back(s, 3);
    }),
    [],
    []
  );
  await row(
    'a lower price for one',
    seven(async (x, s) => {
      await c.post(SI, await x.credit(await x.invoice(s, [7]), 1));
    }),
    [],
    []
  );
  await row(
    'an invoice of its own for the rest',
    seven(async (x, s) => {
      await x.invoice(s, [4]);
      await x.own(3);
    }),
    [['3 of 7', 1, 1800]],
    [['3 of 7', 1]],
    [3000]
  );
  await row(
    'a shipment made from an invoice is invoiced there',
    async (x) => x.shipFor(await x.own(4), 3),
    [],
    [],
    [1000]
  );
  const twoOf = (byOrder: number) => async (x: Any) => {
    const order = await x.order();
    const s = await x.ofOrder(order, 'shipment', 5);
    await x.ofOrder(order, 'shipment', 5);
    await x.invoice(s, [2]);
    await x.ofOrder(order, 'invoice', byOrder);
  };
  await row(
    'the order’s invoice has the rest of the first',
    twoOf(3),
    [['all', 0, 3000]],
    [['all', 0]]
  );
  await row('the order’s invoice has all that is left', twoOf(8), [], []);
  await closeAll();
  t.end();
});

test('less than 1% by weight is one line for all of them', async (t) => {
  const c = await company();
  const kg = async (shipped: number, invoiced: number) => {
    const x = await c.sale({ unit: 'Kg' });
    const s = await x.ship([[shipped, 100000]]);
    await x.invoice(s, [invoiced]);
    return s;
  };
  const less = await kg(7.002, 7);
  let { year, month } = (await lists(c, '')).all;
  t.equal(year.notInvoiced, undefined);
  t.deepEqual(
    [year.smallNotInvoiced.count, year.smallNotInvoiced.documents],
    [1, [less]]
  );
  t.equal(
    year.smallNotInvoiced.words.en,
    'Shipments with less than 1% of an item not invoiced: 1, together 200 đồng before tax. That is usually only rounding of the weight. If the amount is too high for that, ask your agent which shipments they are.'
  );
  t.equal(month?.notInvoiced, undefined, 'alone, not on the VAT return');

  const more = await kg(6.998, 7);
  t.ok(more);
  const x = await c.sale({});
  const s = await x.ship([[500, 1000]]);
  await x.invoice(s, [499]);
  ({ year, month } = (await lists(c, '')).all);
  t.equal(year.notShipped, undefined);
  t.deepEqual(
    [year.smallNotShipped.count, Number(year.smallNotShipped.amount)],
    [1, 200]
  );
  t.deepEqual(
    [month.notInvoiced.count, month.notInvoiced.small.documents],
    [1, [less]],
    'one whole piece of 500 is named, and the small one with it'
  );
  // At the year's end what to check stands below, and is there.
  for (const [lang, below, check] of [
    ['en', 'follow the advice below before', 'any part of a sale still needs'],
    ['vi', 'theo hướng dẫn ở dưới trước khi', 'Nếu còn phần hàng đã bán cần'],
    ['pl', 'z zaleceniami poniżej', 'Jeśli choć część sprzedaży wymaga'],
  ] as const) {
    const w = year.notInvoiced.words[lang];
    t.ok(w.includes(below), `${lang}: not before the check`);
    t.ok(w.indexOf(check) > w.indexOf(below), `${lang}: which is below`);
  }
  for (const w of [year.notInvoiced.words, month.notInvoiced.words]) {
    t.notOk(/[{}]/.test(w.en + w.vi + w.pl), 'all filled in');
    t.ok(/invoiced only in part/.test(w.en));
    t.ok(/In Vietnam, goods given away and samples need/.test(w.en));
    // On the VAT return the accountant comes first, also for a filed one.
    const isReturn = w === month.notInvoiced.words;
    for (const [lang, asks, filed] of [
      ['en', /ask your accountant about the invoice’s date/, /filed already/],
      ['vi', /hỏi kế toán về ngày lập hóa đơn/, /tờ khai này đã nộp/],
      ['pl', /Zapytaj księgowego o datę faktury/, /jest już złożona/],
    ] as const)
      t.deepEqual(
        [asks.test(w[lang]), filed.test(w[lang])],
        [isReturn, isReturn]
      );
  }
  await closeAll();
  t.end();
});

test('a draft that leaves goods out says so', async (t) => {
  const c = await company();
  const x = await c.sale({});
  const s = await x.ship([[7, 1000]]);
  const whole = await x.ask(s);
  t.equal(whole.leavesOut, undefined, 'all of it is on the draft');
  const lower = async (quantity: number) =>
    c.write('update_draft_invoice', {
      ...{ schemaName: SI, name: whole.name },
      ...{ party: x.party, date: '2026-12-20' },
      items: [{ item: x.item, quantity, rate: '1000', tax: null }],
    });
  const four = await lower(4);
  t.deepEqual(four.leavesOut.goods, [{ item: x.item, rest: 3, shipped: 7 }]);
  t.ok(
    four.leavesOut.words.en.startsWith(
      `This invoice leaves out goods of shipment ${s}: 3 of 7 ${x.item}. Does the customer still have to pay`
    ),
    four.leavesOut.words.en
  );
  t.ok(four.leavesOut.words.vi.includes(`3 trong 7 ${x.item}`));
  const { approval } = await c.write('request_approval', {
    ...{ schemaName: SI, name: whole.name },
  });
  const headers = {
    authorization: `Bearer ${process.env.PACIOLI_APPROVER_TOKEN ?? ''}`,
  };
  const asked = (await handleApprovalsRequest(
    { method: 'GET', id: approval.id, query: {}, headers } as Any,
    { getFyo: () => c.fyo }
  )) as Any;
  const page = asked.payload.approval;
  t.equal(page.leavesOut.shipment, s);
  t.equal((await lower(7)).leavesOut, undefined);
  await lower(4);
  await c.post(SI, whole.name);

  await x.own(3);
  const rest = await x.ask(s);
  t.equal(rest.leavesOut, undefined, 'the rest, all of it');
  t.equal(rest.maybeInvoiced.count, 1, 'its own invoice may be for these');
  await c.write('discard_draft', { schemaName: SI, name: rest.name });

  // Goods back without naming the credit note: said, to be confirmed.
  const y = await c.sale({});
  const out = await y.ship([[7, 1000]]);
  const bill = await y.invoice(out, [4]);
  await y.back(out, 2);
  await c.post(SI, await y.credit(bill, 1));
  const next = await y.ask(out);
  t.equal(await told(next), '2 at 1000');
  t.ok(
    /as for the 1 that came back .*So 2 are on this draft.*only lowered the price .*only 1 are left/.test(
      next.counted
    ),
    String(next.counted)
  );

  // Only that unit is on the draft: without it there is nothing to invoice.
  const z = await c.sale({});
  const last = await z.ship([[7, 1000]]);
  const six = await z.invoice(last, [6]);
  await z.back(last, 1);
  await c.post(SI, await z.credit(six, 1));
  const one = await z.ask(last);
  t.equal(await told(one), '1 at 1000');
  t.ok(/nothing is left to invoice: discard_draft$/.test(one.counted[0]));
  await closeAll();
  t.end();
});
