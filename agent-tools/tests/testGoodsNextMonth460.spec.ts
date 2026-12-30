/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 460: a bill of December at another price, whose goods, or some of them,
 * come in January. Month end counts what came by its last day: the rest is
 * still to come, and not left on the account at another price. By hand: billed
 * at 110,000 and in at 100,000, so 10,000 for each unit that came; a household
 * has the bill's VAT in it as well, so 21,000.
 * Made up; the amounts are đồng.
 */
import test from 'tape';
import { leftAtOtherPrice } from 'models/inventory/otherPrice';
import { Any, closeAll } from './vatCompany287';
import { goods, VAT } from './vatGoods287';

const PI = 'PurchaseInvoice';
const PR = 'PurchaseReceipt';
const [NOVEMBER, DECEMBER, JANUARY] = [
  '2026-11-30',
  '2026-12-31',
  '2027-01-31',
];

async function company(kind: string) {
  const c = (await goods('FIFO', kind as Any)) as Any;
  const { fyo, write } = c;
  const items = [await c.item(), await c.item()];
  const { name: order } = await write('create_draft_purchase_order', {
    ...{ party: 'NCC', date: '2026-11-20' },
    items: items.map((item) => ({
      ...{ item, quantity: 6, rate: '100000', tax: VAT },
    })),
  });
  await write('confirm_order', { order });
  const { lines } = (await c.read('get_order', { order })).order;
  const asked = (quantities: number[]) =>
    quantities.flatMap((quantity, i) =>
      quantity ? [{ orderItem: lines[i].orderItem, quantity }] : []
    );
  /** From the order, by item. */
  const receive = async (date: string, ...quantities: number[]) => {
    const { draft } = await write('draft_receipt_from_order', {
      ...{ order, date, location: c.location, lines: asked(quantities) },
    });
    await (await fyo.doc.getDoc(PR, draft.name)).submit();
    return draft.name as string;
  };
  const bill = async (date: string, ...quantities: number[]) => {
    const { draft } = await write('draft_invoice_from_order', {
      ...{ order, date, lines: asked(quantities) },
    });
    const doc = await fyo.doc.getDoc(PI, draft.name);
    for (const row of doc.items) await row.set('rate', fyo.pesa(110000));
    await doc.sync();
    await doc.submit();
    return draft.name as string;
  };
  /** Units and amount at the end of these months; null: nothing is named. */
  const left = async (...dates: string[]) => {
    const out = [];
    for (const date of dates) {
      const all = await leftAtOtherPrice(fyo, date);
      out.push(
        all &&
          all.receipts.map((x) => [
            x.receipt.byPrice!.differences.reduce((a, d) => a + d.quantity, 0),
            Number(x.amount.float),
          ])
      );
    }
    return out;
  };
  return { ...c, items, receive, bill, left };
}
type H = Awaited<ReturnType<typeof company>>;

/** Units that came by 31 December and by 31 January, of those billed. */
const CASES: [string, (h: H) => Promise<unknown>, number, number][] = [
  [
    'all of the goods in January',
    async (h) => {
      await h.bill('2026-12-20', 6);
      await h.receive('2027-01-03', 6);
    },
    ...[0, 6],
  ],
  [
    'on both sides of New Year’s Eve',
    async (h) => {
      await h.bill('2026-12-31', 6);
      await h.receive('2026-12-31', 2);
      await h.receive('2027-01-01', 4);
    },
    ...[2, 6],
  ],
  [
    'half before the bill, half in January',
    async (h) => {
      await h.receive('2026-12-10', 3);
      await h.bill('2026-12-20', 6);
      await h.receive('2027-01-03', 3);
    },
    ...[3, 6],
  ],
  [
    'one item in December, the other in January',
    async (h) => {
      await h.bill('2026-12-20', 6, 6);
      await h.receive('2026-12-22', 6);
      await h.receive('2027-01-03', 0, 6);
    },
    ...[6, 12],
  ],
  [
    'all in December: as before',
    async (h) => {
      await h.bill('2026-12-20', 6);
      await h.receive('2026-12-22', 6);
    },
    ...[6, 6],
  ],
] as Any;

for (const [kind, each] of [
  ['tt133', 10000],
  ['household', 21000],
] as [string, number][])
  for (const [name, papers, inDecember, inJanuary] of CASES)
    test(`${kind}: ${name}`, async (t) => {
      const h = await company(kind);
      await papers(h);
      const of = (n: number) => (n ? [[n, -n * each]] : null);
      t.deepEqual(
        await h.left(NOVEMBER, DECEMBER, JANUARY),
        [null, of(inDecember), of(inJanuary)],
        'November, December, January'
      );
      await closeAll();
      t.end();
    });

test('an entry in January puts December right too', async (t) => {
  const h = await company('tt133');
  await h.receive('2026-12-10', 3);
  await h.bill('2026-12-20', 6);
  const receipt = await h.receive('2027-01-03', 3);
  const doc = h.fyo.doc.getNewDoc('JournalEntry', {
    date: new Date('2027-01-20T00:00:00'),
    ...{ entryType: 'Journal Entry', userRemark: `Giá khác: ${receipt}` },
  });
  await doc.append('accounts', { account: h.acc('632'), debit: 60000 });
  await doc.append('accounts', { account: h.acc('3389'), credit: 60000 });
  await doc.sync();
  await doc.submit();
  t.deepEqual(await h.left(DECEMBER, JANUARY), [null, null]);
  await closeAll();
  t.end();
});

test('the page, asked for December once January has the goods', async (t) => {
  const h = await company('tt133');
  await h.bill('2026-12-20', 6);
  const page = async (fromDate: string, toDate: string) =>
    (await h.read('get_period_close_check', { fromDate, toDate })).otherPrices;
  t.equal(await page('2026-12-01', DECEMBER), undefined, 'none in yet');
  await h.receive('2027-01-03', 6);
  t.equal(await page('2026-12-01', DECEMBER), undefined, 'they came later');
  const later = await page('2027-01-01', JANUARY);
  t.deepEqual([later?.count, Number(later?.amount)], [1, 60000], 'January');
  await closeAll();
  t.end();
});
