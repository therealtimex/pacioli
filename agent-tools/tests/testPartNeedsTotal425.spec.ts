/**
 * Issue 425: a further bill of a supplier's VAT invoice needs the total
 * printed on it. Without it, a bill for goods that aren't on the invoice (new
 * ones for those that went back) got its number, and it was owed twice.
 * A draft that becomes more beside another bill needs it too.
 * No right way is lost: a first bill needs none, nor one from an older file;
 * a receipt with more than the invoice covers, and a part with a debit note.
 */
import test from 'tape';
import { closeAll, make } from './vatCompany287';

type Any = any;
const PI = 'PurchaseInvoice';
const DATE = '2026-08-05';
const VAT = { invoiceSeries: '1C26TAA', invoiceNumber: '123' };
const PART = { ...VAT, partOfInvoice: true };
const paper = (total: number) => ({
  ...PART,
  partOfInvoiceTotal: String(total),
});
const refused = async (f: () => Promise<Any>): Promise<Any> => {
  try {
    await f();
  } catch (e) {
    return e;
  }
  return null;
};
const line = (quantity: number) => ({
  items: [{ item: 'Hàng', quantity, rate: '100000', tax: 'VAT-10-IN' }],
});
async function company() {
  const c = (await make('tt133', {
    vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' },
  })) as Any;
  return {
    ...c,
    async receive(quantity: number) {
      const r = await c.write('create_draft_purchase_receipt', {
        ...{ party: 'NCC', date: DATE },
        items: [
          { item: 'Hàng', quantity, rate: '100000', location: c.location },
        ],
      });
      await c.post('PurchaseReceipt', r.name);
      return r.name as string;
    },
    billOf: (receipt: string, more: Any = {}) =>
      c.write('draft_invoice_from_receipt', {
        ...{ receipt, lineTaxes: [{ line: 1, tax: 'VAT-10-IN' }], ...more },
      }) as Promise<Any>,
    change: (name: string, quantity: number, more: Any = {}) =>
      c.write('update_draft_invoice', {
        ...{ schemaName: PI, name, party: 'NCC', date: DATE },
        ...{ ...line(quantity), ...more },
      }) as Promise<Any>,
    bills: async () => (await c.fyo.db.getAllRaw(PI)).length as number,
  } as Any;
}

test('issue 425: a further bill needs the total, the first does not', async (t) => {
  const c = await company();
  const a = await c.billOf(await c.receive(2), { ...VAT, invoiceDate: DATE });
  t.ok(a.name, 'the first bill: no total asked');
  await c.post(PI, a.name);
  const second = await c.receive(2);
  const loose = await c.billOf(await c.receive(2));
  const had = await c.bills();
  for (const [what, act] of [
    ['from its receipt', () => c.billOf(second, PART)],
    ['the number added later', () => c.change(loose.name, 2, PART)],
  ] as [string, () => Promise<Any>][]) {
    const no = await refused(act);
    t.equal(no?.details?.field, 'partOfInvoiceTotal', `${what}: refused`);
    const says = String(no?.message);
    t.ok(says.includes(`${a.name} (220000`), `names what is there: ${says}`);
    t.ok(says.includes('at the foot of 1C26TAA 123'), 'where the total is');
    t.ok(says.includes("what isn't on it gets no bill"), 'what to compare');
  }
  t.equal(await c.bills(), had, 'nothing was saved');
  const stored = await c.doc(PI, loose.name);
  t.notOk(stored.invoiceNumber, 'the draft has no number');
  const over = await refused(() => c.billOf(second, paper(220000)));
  t.match(String(over?.message), /more than the 220000/, 'not on the invoice');
  t.equal(await c.bills(), had, 'nor saved');
  const b = await c.billOf(second, paper(440000));
  t.equal(b.partOfInvoice.together, '440000.00', 'on it: entered');
  await closeAll();
  t.end();
});

test('issue 425: an older first bill, and one with a debit note', async (t) => {
  const c = await company();
  // As an older version left them: two parts, and no total was ever given.
  const a = await c.billOf(await c.receive(2), { ...VAT, invoiceDate: DATE });
  const b = await c.billOf(await c.receive(2));
  await c.fyo.db.update(PI, { name: b.name, ...VAT });
  t.equal((await c.change(b.name, 2)).name, b.name, 'changed without it');
  const words = { supplierReference: 'Kho 2' };
  t.equal((await c.change(b.name, 2, words)).name, b.name, 'only its text');
  const grows = await refused(() => c.change(b.name, 3));
  t.match(
    String(grows?.message),
    /would become more .* never add it up from the bills/,
    'made bigger: asked'
  );
  await c.post(PI, a.name);
  await c.post(PI, b.name);
  const note = await c.write('create_draft_credit_note', {
    ...{ invoiceType: PI, invoice: a.name, date: DATE },
    ...{ returnReason: 'x', lines: [{ item: 'Hàng', quantity: 1 }] },
  });
  await c.post(PI, note.name);
  const third = await c.billOf(await c.receive(1), paper(550000));
  t.equal(third.partOfInvoice.together, '550000.00', 'the paper stays whole');
  t.equal(third.invoiceStillMisses, undefined, 'and nothing is missing');
  await closeAll();
  t.end();
});

test('issue 425: the second receipt has more than the invoice covers', async (t) => {
  const c = await company();
  const a = await c.billOf(await c.receive(6), { ...VAT, invoiceDate: DATE });
  await c.post(PI, a.name);
  const more = await c.receive(9);
  const over = await refused(() => c.billOf(more, paper(1100000)));
  t.match(String(over?.message), /more than the 1100000/, 'all of it: refused');
  // The way in the README: without the number, then fewer units with it.
  const b = await c.billOf(more);
  const its = await c.change(b.name, 4, paper(1100000));
  t.equal(its.partOfInvoice.together, '1100000.00', 'its part: entered');
  await c.post(PI, b.name);
  t.equal(its.invoiceStillMisses, undefined, 'the invoice, once');
  await closeAll();
  t.end();
});

test('issue 425: a draft that becomes more beside another bill', async (t) => {
  const c = await company();
  const a = await c.billOf(await c.receive(6), { ...VAT, invoiceDate: DATE });
  t.ok((await c.change(a.name, 4)).name, 'alone: less, and nothing asked');
  t.ok((await c.change(a.name, 5)).name, 'alone: more, and nothing asked');
  await c.change(a.name, 4);
  const b = await c.billOf(await c.receive(6), paper(1210000));
  t.equal(b.partOfInvoice.together, '1100000.00');
  for (const [what, name, had] of [
    ['the first', a.name, 4],
    ['the second', b.name, 6],
  ] as [string, string, number][]) {
    t.ok((await c.change(name, had)).name, `${what}, the same: not asked`);
    t.ok((await c.change(name, had - 1)).name, `${what}, less: not asked`);
    const no = await refused(() => c.change(name, had));
    t.equal(no?.details?.field, 'partOfInvoiceTotal', `${what}, more: asked`);
    const its = await c.doc(PI, name);
    t.equal(Number(its.items[0].quantity), had - 1, 'the draft is unchanged');
    const paid = { partOfInvoiceTotal: '1210000' };
    t.ok((await c.change(name, had, paid)).name, `${what}: with it, changed`);
  }
  const over = await refused(() =>
    c.change(a.name, 6, { partOfInvoiceTotal: '1210000' })
  );
  t.match(String(over?.message), /more than the 1210000/, 'over it: refused');
  await c.discard(b.name);
  t.ok((await c.change(a.name, 6)).name, 'alone again: nothing asked');
  await closeAll();
  t.end();
});

test('issue 425: a further bill of an invoice with a discount', async (t) => {
  const c = await company();
  await c.fyo.singles.AccountingSettings.setAndSync({
    ...{ enableDiscounting: true, discountAccount: c.acc('711') },
  });
  const off = { discountPercent: '10' };
  const a = await c.billOf(await c.receive(5));
  await c.change(a.name, 5, { ...off, ...VAT, invoiceDate: DATE });
  await c.post(PI, a.name);
  const second = await c.receive(5);
  const no = await refused(() => c.billOf(second, paper(990000)));
  const says = String(no?.message);
  t.ok(says.includes('more than the 990000'), `before its discount: ${says}`);
  t.ok(says.includes("is the invoice's discount not on it yet?"), 'the way');
  const b = await c.billOf(second);
  const its = await c.change(b.name, 5, { ...off, ...paper(990000) });
  t.equal(its.partOfInvoice.together, '990000.00', 'by it: the whole invoice');
  t.equal(its.invoiceStillMisses, undefined, 'and nothing is missing');
  await c.post(PI, b.name);
  await closeAll();
  t.end();
});
