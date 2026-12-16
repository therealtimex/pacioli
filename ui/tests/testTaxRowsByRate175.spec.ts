/**
 * Task gst1 (issue 175): the document page's tax table shows one row per
 * account and rate from the read's `rates`; rows without them (an
 * approval's snapshot) show as they are; the ledger lines still take one
 * amount per account.
 */
import test from 'tape';
import { documentView, taxRowsByRate } from '../src/lib/view';

const cgst = {
  account: 'CGST',
  rate: null,
  amount: '175.00',
  rates: [
    { rate: 0, base: '100.00', amount: '0.00' },
    { rate: 2.5, base: '1000.00', amount: '25.00' },
    { rate: 6, base: '1000.00', amount: '60.00' },
    { rate: 9, base: '1000.00', amount: '90.00' },
  ],
};

test('rates differ: a row per rate, the nil-rated part left out', (t) => {
  t.deepEqual(
    taxRowsByRate([cgst]).map((r) => [r.account, r.rate, r.amount]),
    [
      ['CGST', 2.5, '25.00'],
      ['CGST', 6, '60.00'],
      ['CGST', 9, '90.00'],
    ]
  );
  t.end();
});

test("one rate: that rate (the line's), one row", (t) => {
  t.deepEqual(
    taxRowsByRate([
      {
        account: 'IGST',
        rate: 18,
        amount: '180.00',
        rates: [{ rate: 18, base: '1000.00', amount: '180.00' }],
      },
    ]).map((r) => [r.account, r.rate, r.amount]),
    [['IGST', 18, '180.00']]
  );
  t.deepEqual(
    taxRowsByRate([
      {
        account: 'GST-Output',
        rate: 0,
        amount: '0.00',
        rates: [{ rate: 0, base: '100.00', amount: '0.00' }],
      },
    ]).map((r) => [r.rate, r.amount]),
    [[0, '0.00']],
    'a 0% part alone is kept'
  );
  t.end();
});

test('a snapshot row (no rates) and a stated amount: as they are', (t) => {
  const snap = { account: 'CGST', rate: '0', amount: '175.00' };
  t.deepEqual(taxRowsByRate([snap]), [snap]);
  const vn = {
    account: '33311',
    rate: 10,
    amount: '470370',
    statedAmount: '470370',
    rates: [{ rate: 10, base: '4703701', amount: '470370' }],
  };
  t.equal(taxRowsByRate([vn])[0].statedAmount, '470370', 'stated kept');
  t.end();
});

test('the ledger lines still take the row per account', (t) => {
  const v = documentView(
    {
      schemaName: 'SalesInvoice',
      name: 'INV-1',
      party: 'A Customer',
      account: 'Debtors',
      date: '2026-07-10',
      netTotal: '3100.00',
      grandTotal: '3450.00',
      baseGrandTotal: '3450.00',
      items: [{ account: 'Sales', amount: '3100.00' }],
      taxes: [cgst, { ...cgst, account: 'SGST' }],
    } as never,
    'INR'
  );
  t.deepEqual(
    v.lines
      .filter((l) => l.account === 'CGST' || l.account === 'SGST')
      .map((l) => [l.account, l.credit]),
    [
      ['CGST', '175.00'],
      ['SGST', '175.00'],
    ]
  );
  t.ok(v.balanced, 'balanced');
  t.end();
});
