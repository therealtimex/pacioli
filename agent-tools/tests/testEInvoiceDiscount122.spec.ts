/**
 * #122 (task b122, lead L-4): a Vietnam sale with an invoice-level discount
 * before tax, at a 5% + 10% mix. Its e-invoice request
 * (agent-tools/einvoice/request.ts) equals its ledger:
 *
 * - each line's amount is the line before VAT as posted (its share of the
 *   discount netted in), with that share as the line's discount;
 * - the lines add up to the request's before-VAT total, which is the
 *   ledger's revenue (5113);
 * - its VAT rows are the ledger's VAT (33311), and its total is the
 *   receivable (131).
 *
 * 7% off 1,000,000 at 10% and 2,333,333 at 5%: the shares are 70,000 and
 * 163,333 (largest remainder in whole đồng). No provider is touched.
 *
 * Synthetic company and figures (rule 9).
 */
import type { DocValueMap } from 'fyo/core/types';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { setupVietnam } from 'tests/vietnam';
import { parseCalendarDate } from 'utils/dates';
import { originalRequest } from '../einvoice/request';

const fyo = getTestFyo();
const AR = '131 - Phải thu của khách hàng';
const SALES = '5113 - Doanh thu cung cấp dịch vụ';
const SETTINGS = {
  provider: 'fake',
  environment: 'sandbox' as const,
  template: '1',
  series: 'C26TMK',
  from: '2026-01-01',
};

async function ledger(name: string): Promise<Record<string, string>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: name, reverted: false },
  })) as Record<string, string>[];
  const out: Record<string, ReturnType<typeof fyo.pesa>> = {};
  for (const r of rows) {
    const code = String(r.account).split(' - ')[0];
    out[code] = (out[code] ?? fyo.pesa(0)).add(r.debit).sub(r.credit);
  }
  return Object.fromEntries(
    Object.entries(out).map(([k, v]) => [k, v.abs().round(0)])
  );
}

const whole = (s: string) => fyo.pesa(s).round(0);

test('setup: a Vietnam company with discounting on', async (t) => {
  await setupVietnam(fyo);
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: 'Khách hàng A', role: 'Customer' })
    .sync();
  for (const name of ['Dịch vụ', 'Sách']) {
    await fyo.doc
      .getNewDoc(ModelNameEnum.Item, {
        name,
        rate: fyo.pesa(1000),
        for: 'Both',
        itemType: 'Service',
        incomeAccount: SALES,
      })
      .sync();
  }
  const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await s.setAndSync({ enableDiscounting: true } as DocValueMap);
  t.equal(fyo.singles.SystemSettings?.countryCode, 'vn');
  t.end();
});

test('#122: the e-invoice request of a discounted sale at 5% + 10% equals its ledger', async (t) => {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: 'Khách hàng A',
    account: AR,
    date: parseCalendarDate('2026-07-15'),
    discountPercent: 7,
    items: [
      {
        item: 'Dịch vụ',
        rate: fyo.pesa(1000000),
        quantity: 1,
        tax: 'VAT-10-OUT',
      },
      { item: 'Sách', rate: fyo.pesa(2333333), quantity: 1, tax: 'VAT-5-OUT' },
    ],
  } as DocValueMap) as Invoice;
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();

  const req = await originalRequest(fyo, doc.name!, SETTINGS);
  t.deepEqual(
    req.lines.map((l) => [whole(l.amount), l.discount && whole(l.discount)]),
    [
      ['930000', '70000'],
      ['2170000', '163333'],
    ],
    'each line as posted, its share of the 233,333 discount beside it'
  );
  t.deepEqual(
    req.vat.map((v) => [v.rate, whole(v.amount)]),
    [
      [10, '93000'],
      [5, '108500'],
    ],
    'VAT 10% of 930,000 and 5% of 2,170,000'
  );

  const rows = await ledger(doc.name!);
  t.deepEqual(
    rows,
    { '131': '3301500', '33311': '201500', '5113': '3100000' },
    'the ledger: Dr 131 3,301,500; Cr 5113 3,100,000 and 33311 201,500'
  );
  const lineSum = req.lines.reduce((a, l) => a.add(l.amount), fyo.pesa(0));
  t.equal(
    lineSum.round(0),
    whole(req.totals.beforeVat),
    'the lines add up to before VAT'
  );
  t.equal(whole(req.totals.beforeVat), rows['5113'], 'before VAT = 5113');
  t.equal(whole(req.totals.vat), rows['33311'], 'VAT = 33311');
  t.equal(whole(req.totals.total), rows['131'], 'total = 131');
  t.equal(
    fyo.pesa(req.totals.beforeVat).add(req.totals.vat).round(0),
    whole(req.totals.total),
    'before VAT + VAT = total'
  );
  t.end();
});

test('cleanup', async () => {
  await fyo.close();
});
