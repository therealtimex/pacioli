/**
 * Task gst1 (issue 175): the document page's tax table shows one row per
 * account and rate from the read's `rates`; rows without them show as they
 * are; the ledger lines still take one amount per account.
 *
 * Task pr1: an approval's signed rows take their rates from `taxRates`; the
 * approval, batch, own-draft, order and quote pages pass theirs on.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { documentView, taxRowsByRate } from '../src/lib/view';
import type { SignedTaxRate } from '../src/lib/view';
import { allNodes, mountPage, textOf } from './sfc';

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

const SIGNED = [
  { account: 'CGST', rate: '0', amount: '175.00' },
  { account: 'IGST', rate: '12', amount: '120.00' },
];
const beside = (rates: SignedTaxRate['rates']): SignedTaxRate[] => [
  { account: 'CGST', rate: null, rates },
  { account: 'IGST', rate: 12, rates: null },
];

test('an approval: the signed rows with the rates beside them', (t) => {
  const shown = (signed?: SignedTaxRate[] | null) =>
    taxRowsByRate(SIGNED, signed).map((r) => [r.account, r.rate, r.amount]);
  t.deepEqual(
    shown(beside(cgst.rates)),
    [
      ['CGST', 2.5, '25.00'],
      ['CGST', 6, '60.00'],
      ['CGST', 9, '90.00'],
      ['IGST', 12, '120.00'],
    ],
    'a row per rate'
  );
  t.deepEqual(
    shown(beside(null)),
    [
      ['CGST', null, '175.00'],
      ['IGST', 12, '120.00'],
    ],
    "changed since: the mixed row has no rate, never the first line's"
  );
  t.deepEqual(
    shown([{ account: 'SGST', rate: 9, rates: null }]),
    [
      ['CGST', '0', '175.00'],
      ['IGST', '12', '120.00'],
    ],
    "another account's rates are never put on a row"
  );
  t.end();
});

const src = path.resolve(__dirname, '../src');
test('an order’s confirm card: a row per rate, and no empty "(%)"', async (t) => {
  const card = async (rates: SignedTaxRate['rates']) => {
    const { root } = await mountPage(
      path.join(src, 'components/OrderConfirmCard.vue'),
      {
        props: {
          approval: {
            name: 'PO-1',
            schemaName: 'PurchaseOrder',
            snapshot: {
              action: 'confirm',
              document: {
                party: 'Mix Seller',
                date: '2026-07-10',
                items: [],
                taxes: SIGNED,
                netTotal: '3100.00',
                grandTotal: '3395.00',
              },
            },
            taxRates: beside(rates),
          },
          threshold: null,
          companyCurrency: 'INR',
        },
      }
    );
    return allNodes(root)
      .filter((n) => n.props?.['data-test'] === 'confirm-tax')
      .map((n) => textOf(n).replace(/\s+/g, ' ').trim());
  };
  const each = await card(cgst.rates);
  t.equal(each.length, 4, `a row per rate: ${each.join(' | ')}`);
  t.ok(/CGST.*2\.5%.*25\.00/.test(each[0]), each[0]);
  const changed = await card(null);
  t.equal(changed.length, 2, changed.join(' | '));
  t.notOk(changed[0].includes('%'), `no rate and no "%": ${changed[0]}`);
  // Sweep 12-19 (pr1 FU 3): it says "Tax" as the rows beside it do.
  t.ok(changed[0].startsWith('Tax '), `"Tax" first: ${changed[0]}`);
  t.ok(/12%/.test(changed[1]), 'the one-rate row keeps its own');
  t.end();
});

test('every page that shows tax rows reads them per rate', (t) => {
  const page = (file: string) =>
    fs.readFileSync(path.join(src, file), 'utf8').replace(/\s+/g, ' ');
  for (const [file, use] of [
    ['pages/ApprovalDetail.vue', ':tax-rates="approval.taxRates"'],
    ['components/OwnDraftActions.vue', ':tax-rates="approval.taxRates"'],
    ['pages/BatchDetail.vue', ':tax-rates="item.taxRates"'],
    ['pages/OrderDetail.vue', 'in taxRowsByRate(o.taxes)'],
    ['pages/QuoteDetail.vue', 'in taxRowsByRate(quote.data.value.taxes)'],
  ])
    t.ok(page(file).includes(use), `${file}: ${use}`);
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
