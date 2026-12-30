/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
/**
 * Issues 253 and 460 together: a discount on the whole bill isn't another
 * price than the goods receipt's. The draft, the approval and Month end name
 * what 3389 is left with in the books, and nothing where it is left with
 * nothing. Synthetic (shared rule 9).
 */
import test from 'tape';
import { C, company, filed, receiptFrom, typed } from './billDiscount253';
import { Any, closeAll, PI } from './vatCompany287';
import { VAT } from './vatGoods287';

const OFFS: Any[] = [
  {},
  { discountPercent: '10' },
  { discountAmount: '55000' },
];
const monthEnd = async (c: C) =>
  (
    await c.read('get_period_close_check', {
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
    })
  ).otherPrices;
const amount = (note: Any) => (note ? Number(note.amount) : 0);

for (const kind of ['tt133', 2] as const)
  for (const [came, billed] of [
    [100000, 100000],
    [100000, 110000],
    [100000, 90000],
    // Received at the price after the discount, billed before it.
    [90000, 100000],
  ])
    for (const off of OFFS)
      test(`${kind}: came at ${came}, billed at ${billed}, ${JSON.stringify(
        off
      )}`, async (t) => {
        const c = await company('FIFO', kind);
        const [a, b] = [await c.item(), await c.item()];
        const receipt = await c.receive(
          [
            { item: a, quantity: 10, rate: came },
            { item: b, quantity: 3, rate: 70000 },
          ],
          '2026-12-01'
        );
        await c.ship(a, '2026-12-03', 4);
        const { name } = await c.write('draft_invoice_from_receipt', {
          receipt: receipt.name,
          date: '2026-12-08',
        });
        const draft = await c.write('update_draft_invoice', {
          ...{ schemaName: PI, name, party: 'NCC', date: '2026-12-08' },
          items: [
            { item: a, quantity: 10, rate: String(billed), tax: VAT },
            { item: b, quantity: 3, rate: '70000', tax: VAT },
          ],
          ...off,
        });
        const seen = await c.post(PI, name);
        const left = 0 - (await c.books())['3389'];
        const end = await monthEnd(c);
        if (kind === 'tt133') t.equal(left, (came - billed) * 10, 'the books');
        // Its VAT is in the cost: the amount has it, and `vatInCost` asks.
        else t.equal(left === 0, came === billed, 'the books');
        t.equal(amount(seen.otherPrice), amount(draft.otherPrice));
        if (kind === 'tt133') t.equal(amount(draft.otherPrice), left, 'draft');
        t.equal(amount(end), Math.abs(left), 'Month end');
        t.end();
      });

test('the bill first, with a discount, then the goods', async (t) => {
  for (const off of OFFS) {
    const c = await company();
    const item = await c.item();
    const items = [{ item, quantity: 10, rate: '100000', tax: VAT }];
    const isOff = Object.keys(off).length > 0;
    const bill: Any = await (isOff ? filed : typed)(c, items, off);
    t.notOk(bill.otherPrice, 'nothing came in yet');
    await c.post(PI, bill.name);
    await receiptFrom(c, bill.name);
    t.equal((await c.books())['3389'], 0);
    t.notOk(await monthEnd(c), JSON.stringify(off));
  }
  t.end();
});

test('close', closeAll);
