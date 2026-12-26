/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access */
/**
 * Issues 384 and 386 together: the last piece of a line that a version up to
 * 0.4.57 changed. What such a line has left isn't what was charged, so an
 * assistant's credit note for it is refused with issue 384's words. Synthetic.
 */
import test from 'tape';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { nobodyCan, shop } from './linesShop384';
import { closeAll } from './vatCompany287';

const OUT10 = 'VAT-10-OUT';

/** Two of a discounted line, whose price and discount change, and another. */
async function sale(was: number, now: number, price: number) {
  const s = await shop();
  const invoice = await s.sell(
    [{ percent: was, tax: OUT10 }, { tax: OUT10 }],
    2
  );
  const item = invoice.items![0].item!;
  await s.set('Item', item, { rate: s.fyo.pesa(price) });
  await s.changeRule(now);
  await s.send(invoice);
  /** What the assistant's credit note for one piece gives, or its refusal. */
  const piece = async () => {
    let name: string;
    try {
      ({ name } = await s.write('create_draft_credit_note', {
        invoiceType: 'SalesInvoice',
        invoice: invoice.name,
        date: '2026-12-09',
        returnReason: 'Trả hàng',
        lines: [{ item, quantity: 1 }],
      }));
    } catch (error) {
      return (error as Error).message;
    }
    await s.post('SalesInvoice', name);
    const doc = (await s.doc('SalesInvoice', name)) as Invoice;
    return -doc.grandTotal!.float;
  };
  return { s, invoice, piece };
}

for (const [was, now, price, charged] of [
  [50, 10, 33333, 55000],
  [33.33, 12.5, 49995, 73337],
])
  test(`386: the last piece of a line changed from ${was}% to ${now}%`, async (t) => {
    const left = await sale(was, now, price);
    const [first, last] = await nobodyCan(async () => [
      await left.piece(),
      await left.piece(),
    ]);
    t.equal(typeof first, 'number', 'the first piece, as issue 384 has it');
    t.match(
      String(last),
      /can't be put back\. Return all that is left of it in one return/,
      'the last one is refused, with the way on'
    );

    const back = await sale(was, now, price);
    await back.s.putBack([back.invoice.name!]);
    t.equal(await back.piece(), charged, 'put back: the first piece');
    t.equal(await back.piece(), charged, 'and the last one');
  });

test('close', closeAll);
