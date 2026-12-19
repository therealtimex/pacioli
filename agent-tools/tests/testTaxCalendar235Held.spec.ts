/**
 * Issue 235 round 2: held tax in the tax calendar (spec 02 §4.4, §4.5,
 * §8.4; acceptance checks 5 and 6, the Vietnam part). A synthetic
 * Circular 133 company, VND, posted directly; rule 9: every name and
 * amount made up.
 *
 * A template holds 10% VAT on its own account until the sale is paid, then
 * moves it to 33311. The VAT return counts it on the invoice's date, so the
 * calendar does too: the August VAT is the same before and after the
 * customer pays, the release is no payment of it, and the held VAT is
 * listed as already in [40].
 */
import test from 'tape';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { ModelNameEnum } from 'models/types';
import { closeTestFyo, getTestFyo, withReturnReason } from 'tests/helpers';
import { dateFromISO } from '../money';
import { taxCalendar } from '../finance/taxCalendar';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026, subAccounts: false });

const CUSTOMER = 'Khách Hàng Giữ Thuế (synthetic)';
const ITEM = 'Dịch vụ giữ thuế 235';
const TAX = 'VAT 10 held 235';
let held = '';
const cal = (asOf: string) =>
  taxCalendar(
    { fyo } as Any,
    {
      asOf,
      horizon: '13weeks',
      vatFrequency: 'monthly',
    } as Any
  ) as Promise<Any>;
const aug = (r: Any) =>
  [...r.obligations, ...r.credits].find((o: Any) => o.id === 'vn-vat-2026-08');
const vatTie = (r: Any) => r.ties.find((x: Any) => x.queue === 'vn-vat');

async function payment(
  type: 'Receive' | 'Pay',
  ref: Any,
  amount: number,
  date: string
) {
  const p = fyo.doc.getNewDoc(ModelNameEnum.Payment, {
    party: CUSTOMER,
    date: dateFromISO(date),
    paymentType: type,
    paymentMethod: 'Cash',
    account: type === 'Receive' ? accountName('131') : accountName('1111'),
    paymentAccount:
      type === 'Receive' ? accountName('1111') : accountName('131'),
    amount: fyo.pesa(amount),
    for: [
      {
        referenceType: ModelNameEnum.SalesInvoice,
        referenceName: ref.name,
        amount: fyo.pesa(amount),
      },
    ],
  } as Any) as Any;
  await p.sync();
  await p.submit();
  return p;
}

test('setup: a template holding 10% VAT until payment', async (t) => {
  held = (
    await createSubAccount(fyo, {
      parent: '3331',
      code: '33311-95',
      name: 'Thuế GTGT tạm giữ 235 (thử nghiệm)',
    })
  ).name;
  await fyo.doc
    .getNewDoc(ModelNameEnum.Tax, {
      name: TAX,
      details: [
        { account: held, payment_account: accountName('33311'), rate: 10 },
      ],
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: ITEM,
      rate: fyo.pesa(1),
      for: 'Both',
      itemType: 'Service',
      trackItem: false,
      incomeAccount: accountName('5111'),
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: CUSTOMER,
      role: 'Customer',
      defaultAccount: accountName('131'),
    })
    .sync();
  t.ok(held);
});

let sale: Any;
test('a held sale: in August’s VAT on its date, listed as already in [40]', async (t) => {
  sale = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: CUSTOMER,
    date: dateFromISO('2026-08-05'),
  }) as Any;
  await sale.append('items', {
    item: ITEM,
    quantity: 1,
    rate: fyo.pesa(1_000_000),
    tax: TAX,
  });
  await sale.sync();
  await sale.submit();
  const r = await cal('2026-08-10');
  t.deepEqual(
    [aug(r)?.amount, aug(r)?.basis, aug(r)?.status],
    ['100000.00', 'accruing', 'unpaid'],
    'August so far: 100,000 of held VAT'
  );
  t.deepEqual(
    r.held.map((h: Any) => [
      h.account,
      h.held,
      h.inReturn,
      h.documents.map((d: Any) => d.name),
    ]),
    [[held, '100000.00', true, [sale.name]]],
    'listed: held VAT, already in [40]'
  );
  t.match(r.held[0].note, /already in \[40\]/, 'in words');
  t.equal(
    vatTie(r).difference,
    '0.00',
    'the VAT tie holds with the holding account'
  );
  t.end();
});

test('the customer pays: [40] unchanged, the release is no VAT payment (check 5, 6)', async (t) => {
  const p = await payment('Receive', sale, 1_100_000, '2026-08-15');
  const r = await cal('2026-08-20');
  t.deepEqual(
    [aug(r)?.amount, aug(r)?.paid, aug(r)?.payments.length],
    ['100000.00', '0.00', 0],
    'August still 100,000, nothing paid of it'
  );
  t.deepEqual(r.held, [], 'nothing held any more');
  t.equal(vatTie(r).difference, '0.00', 'the tie holds');
  t.ok(p.name, 'the release was posted by the payment');
  t.end();
});

test('a held credit note refunded from the bank is no VAT payment (check 5)', async (t) => {
  const note = withReturnReason(
    (await (
      (await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, sale.name)) as Any
    ).getReturnDoc()) as Any
  );
  note.date = dateFromISO('2026-08-25');
  note.items[0].quantity = -0.5;
  await note.sync();
  await note.submit();
  await payment('Pay', note, 550_000, '2026-08-26');
  const r = await cal('2026-08-28');
  t.deepEqual(
    [aug(r)?.amount, aug(r)?.paid],
    ['50000.00', '0.00'],
    'August: 100,000 less the note’s 50,000; the refund paid none of it'
  );
  t.equal(vatTie(r).difference, '0.00', 'the tie holds');
  t.end();
});

test('teardown', async () => {
  await closeTestFyo(fyo, __filename);
});
