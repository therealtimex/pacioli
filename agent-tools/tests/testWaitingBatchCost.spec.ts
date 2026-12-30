import test from 'tape';
import { closeAll } from './vatCompany287';
import { day, goods, METHODS, VAT } from './vatGoods287';

/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */

/* Month end's question about goods that went back with no bill for them, when
 * a debit note waits for goods of the same item in another batch. That batch
 * has one price on the goods receipt. What can end in the wrong place, `most`,
 * is the same as in a twin where one more of it came at another price, so that
 * its goods are told apart by their price. */

type Any = any;
const PR = 'PurchaseReceipt';
const PI = 'PurchaseInvoice';
const ITEM = 'Món A';

async function company(
  method: typeof METHODS[number],
  who: 'household' | 'tt133',
  isTwin: boolean,
  discountPercent: number,
  units: number
) {
  const g = await goods(method, who);
  const { fyo, location } = g;
  const settings = await fyo.doc.getDoc('InventorySettings');
  await settings.setAndSync({ enableBatches: true });
  await fyo.doc
    .getNewDoc('Item', {
      ...{ name: ITEM, hasBatch: true, rate: 100000, for: 'Both' },
      trackItem: true,
      incomeAccount: g.acc('5111'),
    })
    .sync();
  for (const name of ['X', 'Y'])
    await fyo.doc.getNewDoc('Batch', { name, item: ITEM }).sync();
  const cheap = { item: ITEM, rate: 100000, batch: 'Y' };
  const dear = { item: ITEM, rate: 120000, batch: 'X' };
  const party = { party: 'NCC' };
  const receipt = await g.post(PR, { ...party, date: day('2026-11-01') }, [
    { ...cheap, quantity: 4, location },
    { ...dear, quantity: 4, location },
    ...(isTwin ? [{ ...cheap, rate: 150000, quantity: 1, location }] : []),
  ]);
  const onBill = { account: g.acc('3389'), tax: VAT };
  const bill = await g.post(
    PI,
    {
      ...{ ...party, date: day('2026-11-03'), account: g.acc('331') },
      ...{ backReference: receipt.name, discountPercent },
    },
    [
      { ...cheap, quantity: 4, ...onBill },
      { ...dear, quantity: 2, ...onBill },
    ]
  );
  // 2 that no bill was for, then 1 of the billed ones; another 1 follows.
  const backs: string[] = [];
  for (const quantity of [-2, -1]) {
    const back = await g.post(
      PR,
      { ...party, date: day('2026-11-05'), returnAgainst: receipt.name },
      [{ ...dear, quantity, location }]
    );
    backs.push(back.name!);
  }
  const note = async (line: number, quantity: number) => {
    const { name } = await g.write('create_draft_credit_note', {
      ...{ invoiceType: PI, invoice: bill.name, date: '2026-11-12' },
      ...{ returnReason: 'x', lines: [{ item: ITEM, line, quantity }] },
    });
    await (await fyo.doc.getDoc(PI, name)).submit();
    return name as string;
  };
  const { drafts } = await g.write('draft_stock_return_for_note', {
    ...{ invoiceType: PI, note: await note(2, 2), date: '2026-11-13' },
  });
  for (const d of drafts) await (await fyo.doc.getDoc(PR, d.name)).submit();
  const waits = await note(1, units);
  const check: Any = await g.read('get_period_close_check', {
    ...{ fromDate: '2026-11-01', toDate: '2026-11-30' },
  });
  return { check, backs, waits, last: drafts[0].name as string };
}

for (const method of METHODS)
  for (const who of ['tt133', 'household'] as const)
    for (const [discount, units] of [
      [0, 1],
      [5, 1],
      [0, 2],
    ]) {
      const what = `${method}, ${who}, ${discount} % off the bill, ${units}`;
      test(`a note waits for goods in a batch: ${what}`, async (t) => {
        const its = await company(method, who, false, discount, units);
        const twin = await company(method, who, true, discount, units);
        const [asked, asTwin] = [its, twin].map(({ check, waits }) => {
          const all = check.waitingNotes?.documents ?? [];
          const its = all.find((n: Any) => n.name === waits);
          return its?.others as Any[] | undefined;
        });
        const [o] = asked ?? [];
        t.equal(asked?.length, 1, 'Month end asks about one goods return');
        t.equal(o?.name, its.backs[0], 'the one that no bill was for');
        t.deepEqual(
          o?.since?.documents.map((d: Any) => d.name),
          [its.backs[1], its.last],
          'with what left the stock after it'
        );
        const [w] = asTwin ?? [];
        t.ok(Number(w?.since?.most) > 0, 'the twin has an amount');
        t.equal(o?.since?.most, w?.since?.most, 'the amount is the twin’s');
        // Each at 120,000 for one that cost 100,000, with its VAT if that is a
        // cost, and without the discount.
        const vat = who === 'household' ? 1.1 : 1;
        const most = units * (120000 - 1000 * vat * (100 - discount));
        t.equal(
          Math.round(Number(o?.since?.most)),
          Math.round(most),
          'by hand'
        );
      });
    }

test.onFinish(() => void closeAll());
