/**
 * Task gst1 (Refs #175): Vietnam keeps one tax row per account and rate, so
 * each row's parts are its own rate alone, its stored amount (as the
 * e-invoice states it) and its rate as stored. Synthetic company and data.
 */
import type { DocValueMap } from 'fyo/core/types';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { setupVietnam } from 'tests/vietnam';
import { parseCalendarDate } from 'utils/dates';
import { serializeInvoice } from '../helpers';
import { taxRowRates } from '../taxRowRates';

const fyo = getTestFyo();
const AR = '131 - Phải thu của khách hàng';
const SALES = '5113 - Doanh thu cung cấp dịch vụ';
const ADMIN = '6422 - Chi phí quản lý doanh nghiệp';

test('setup', async (t) => {
  await setupVietnam(fyo);
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: 'Khách hàng A', role: 'Customer' })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Dịch vụ',
      rate: fyo.pesa(1000),
      for: 'Both',
      itemType: 'Service',
      incomeAccount: SALES,
      expenseAccount: ADMIN,
    })
    .sync();
  t.equal(fyo.singles.SystemSettings?.countryCode, 'vn');
});

test('one row per rate: one part each, as stored', async (t) => {
  const inv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: 'Khách hàng A',
    account: AR,
    date: parseCalendarDate('2026-03-10'),
    items: [
      {
        item: 'Dịch vụ',
        rate: fyo.pesa(3703701),
        quantity: 1,
        tax: 'VAT-10-OUT',
      },
      {
        item: 'Dịch vụ',
        rate: fyo.pesa(6999993),
        quantity: 1,
        tax: 'VAT-8-OUT',
      },
      {
        item: 'Dịch vụ',
        rate: fyo.pesa(1000000),
        quantity: 1,
        tax: 'VAT-10-OUT',
      },
    ],
  } as DocValueMap) as Invoice;
  await inv.runFormulas();
  await inv.sync();

  const rows = await taxRowRates(inv);
  t.deepEqual(
    rows.map((r) => [
      r.account.split(' ')[0],
      r.rate,
      r.amount.float,
      r.parts.map((p) => [p.rate, p.base?.float, p.amount.float]),
    ]),
    [
      ['33311', 10, 470370, [[10, 4703701, 470370]]],
      ['33311', 8, 559999, [[8, 6999993, 559999]]],
    ],
    'two rows on one account, one rate each; never merged across rows'
  );
  const read = (await serializeInvoice(fyo, inv)) as {
    taxes: { rate: number | null; rates: { rate: number }[] }[];
  };
  t.deepEqual(
    read.taxes.map((x) => [x.rate, x.rates.map((p) => p.rate)]),
    [
      [10, [10]],
      [8, [8]],
    ],
    "the read: each row's rate"
  );
});

test('cleanup', async () => {
  await fyo.close();
});
