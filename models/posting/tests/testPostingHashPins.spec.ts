/**
 * Pacioli (#18, lead core2-task r7): adding the stock movement's posting
 * content leaves every existing posting hash unchanged. One posted document
 * of each existing posting type, including a Shipment and a
 * PurchaseReceipt, made the same way every run; its content hash is pinned
 * to what master `1da12d17`'s postingContent gives for it (computed by
 * this spec on that commit, PRINT_PINS=1).
 *
 * All names and figures are made up (shared rule 9).
 */
import { postingContent, postingContentHash } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { Doc } from 'fyo/model/doc';

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

const PINNED: Record<string, string> = {
  SalesInvoice:
    '14594176152ba3fb758cccc34250d3c86e2847e68c2bf6b35c45c3ad78ced889',
  PurchaseInvoice:
    'e4febc036524c6ef1c824879f28c5149b9df3026fcaf46a7ce9db47e22c32a00',
  Payment:
    '5e3a627366b87e51633897d8a4d76d5239ebea8ffa25ba0084fb6fb1fec0247b',
  JournalEntry:
    '02735227ef6e2662e5c526a5bc10687c5a31f8d9449fd17151257a2156d00cde',
  PurchaseReceipt:
    '00308e43ea231b7953fa544ae27ebf32c7e6062db0899d124af740000878e07d',
  Shipment:
    'bddae07397de3887daebfb14fe1f8a9aa3a96c94535cd9d1d69954ed1bf0ee0b',
};

const posted: Record<string, Doc> = {};
const day = (d: string) => new Date(`${d}T00:00:00`);

test('pins: one posted document of each type', async (t) => {
  await fyo.doc.getNewDoc(ModelNameEnum.Party, { name: 'Pin Customer', role: 'Customer' }).sync();
  await fyo.doc.getNewDoc(ModelNameEnum.Party, { name: 'Pin Supplier', role: 'Supplier' }).sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, { name: 'Pin Widget', rate: 250, for: 'Both', trackItem: true })
    .sync();
  await fyo.doc.getNewDoc(ModelNameEnum.Location, { name: 'Pin Store' }).sync();

  const sinv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, { account: 'Debtors', date: day('2026-03-02') });
  await sinv.set('party', 'Pin Customer');
  await sinv.append('items', { item: 'Pin Widget', rate: 250, quantity: 3 });
  await sinv.sync();
  await sinv.submit();
  posted.SalesInvoice = sinv;

  const pinv = fyo.doc.getNewDoc(ModelNameEnum.PurchaseInvoice, { account: 'Creditors', date: day('2026-03-03') });
  await pinv.set('party', 'Pin Supplier');
  await pinv.append('items', { item: 'Pin Widget', rate: 120, quantity: 5 });
  await pinv.sync();
  await pinv.submit();
  posted.PurchaseInvoice = pinv;

  const pay = fyo.doc.getNewDoc(ModelNameEnum.Payment, {
    party: 'Pin Customer',
    paymentType: 'Receive',
    date: day('2026-03-04'),
    account: 'Debtors',
    paymentAccount: 'Cash',
    paymentMethod: 'Cash',
    amount: fyo.pesa(750),
  });
  await pay.append('for', { referenceType: ModelNameEnum.SalesInvoice, referenceName: sinv.name, amount: fyo.pesa(750) });
  await pay.sync();
  await pay.submit();
  posted.Payment = pay;

  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, { entryType: 'Journal Entry', date: day('2026-03-05') });
  await je.append('accounts', { account: 'Cash', debit: fyo.pesa(40) });
  await je.append('accounts', { account: 'Sales', credit: fyo.pesa(40) });
  await je.sync();
  await je.submit();
  posted.JournalEntry = je;

  const pr = fyo.doc.getNewDoc(ModelNameEnum.PurchaseReceipt, { party: 'Pin Supplier', date: day('2026-03-06') });
  await pr.append('items', { item: 'Pin Widget', location: 'Pin Store', quantity: 7, rate: 100 });
  await pr.sync();
  await pr.submit();
  posted.PurchaseReceipt = pr;

  const shp = fyo.doc.getNewDoc(ModelNameEnum.Shipment, { party: 'Pin Customer', date: day('2026-03-07') });
  await shp.append('items', { item: 'Pin Widget', location: 'Pin Store', quantity: 2, rate: 250 });
  await shp.sync();
  await shp.submit();
  posted.Shipment = shp;

  t.ok(Object.values(posted).every((d) => d.submitted), 'all posted');
});

test('pins: every existing posting hash is unchanged', (t) => {
  // A stock document posted before #18 (r20) has no stored postingPreview;
  // posted now it has one, so the pin is its content without it.
  const asBefore = (d: Doc) => {
    const preview = d.postingPreview;
    d.postingPreview = null;
    const hash = postingContentHash(d);
    d.postingPreview = preview;
    return hash;
  };
  const now = Object.fromEntries(
    Object.entries(posted).map(([k, d]) => [k, asBefore(d)])
  );
  if (process.env.PRINT_PINS) {
    console.log(`PINS ${JSON.stringify(now)}`);
  }
  for (const schemaName of Object.keys(PINNED)) {
    t.equal(now[schemaName], PINNED[schemaName], `${schemaName}: the hash as at master 1da12d17`);
  }
  t.end();
});

test('pins: a stock document posted now signs what it posts', (t) => {
  t.deepEqual(
    postingContent(posted.Shipment).posting,
    [
      { account: 'Cost of Goods Sold', debit: '200.00', credit: '0.00' },
      { account: 'Stock In Hand', debit: '0.00', credit: '200.00' },
    ],
    'the Shipment: 2 at the receipt cost of 100, Cost of Goods Sold / Stock In Hand'
  );
  t.deepEqual(
    postingContent(posted.PurchaseReceipt).posting,
    [
      { account: 'Stock In Hand', debit: '700.00', credit: '0.00' },
      { account: 'Stock Received But Not Billed', debit: '0.00', credit: '700.00' },
    ],
    'the PurchaseReceipt: 7 × 100'
  );
  t.end();
});

closeTestFyo(fyo, __filename);
