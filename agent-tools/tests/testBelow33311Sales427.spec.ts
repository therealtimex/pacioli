/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 427: which VAT on sales a period has below 33311, from the sales that
 * were posted up to a row of the ledger. Synthetic company (shared rule 9).
 */
import test from 'tape';
import { heldTaxRows } from 'models/baseModels/Invoice/heldTaxRows';
import { outputVatAccounts } from 'models/baseModels/Tax/outputVatAccounts';
import type { Payment } from 'models/baseModels/Payment/Payment';
import { parseCalendarDate } from 'utils/dates';
import { formatUnits } from '../decimal';
import { salesBelow33311 } from '../vat/below33311';
import { MONTHLY } from './carCompany381';
import { Any, closeAll, make } from './vatCompany287';

async function company() {
  const c = await make('tt133', MONTHLY, false);
  const { fyo } = c;
  const main = c.acc('33311');
  const parentAccount = await fyo.getValue('Account', main, 'parentAccount');
  for (const [name, accountNumber] of [
    ['VAT chi nhánh', '33311-01'],
    ['VAT chờ thu', '33311-02'],
  ])
    await fyo.doc
      .getNewDoc('Account', {
        ...{ name, accountNumber, parentAccount },
        ...{ rootType: 'Liability', accountType: 'Tax' },
      } as Any)
      .sync();
  const other = c.acc('1388');
  for (const [name, account, payment_account] of [
    ['Chính', main, null],
    ['Dưới', 'VAT chi nhánh', null],
    ['Dưới chờ cho dưới', 'VAT chờ thu', 'VAT chi nhánh'],
    ['Dưới chờ cho chính', 'VAT chờ thu', main],
    ['Ngoài chờ cho dưới', other, 'VAT chi nhánh'],
    ['Ngoài chờ cho chính', other, main],
  ])
    await fyo.doc
      .getNewDoc('Tax', {
        name,
        details: [
          {
            account,
            rate: 10,
            ...(payment_account ? { payment_account } : {}),
          },
        ],
      } as Any)
      .sync();
  const sale = async (date: string, millions: number, tax: string) => {
    const doc = fyo.doc.getNewDoc('SalesInvoice', {
      ...{ party: 'KH', account: c.acc('131') },
      date: parseCalendarDate(date),
      items: [
        {
          ...{ item: 'Dịch vụ', account: c.acc('5113'), quantity: 1, tax },
          rate: fyo.pesa(millions * 1e6),
        },
      ],
    }) as Any;
    await doc.runFormulas();
    await doc.sync();
    await doc.submit();
    return doc;
  };
  const pay = async (doc: Any, date: string) => {
    const p = doc.getPayment() as Payment;
    await p.set('date', parseCalendarDate(date));
    await p.set('paymentMethod', 'Cash');
    await p.set('paymentAccount', c.acc('1111'));
    await p.sync();
    await p.submit();
  };
  const now = async () =>
    Math.max(
      0,
      ...(
        (await fyo.db.getAllRaw('AccountingLedgerEntry', {
          fields: ['name'],
        })) as { name: string }[]
      ).map((r) => Number(r.name))
    );
  /** Thousands by sale, of a month. */
  const has = async (
    month: string,
    upTo = Infinity,
    which: 'still' | 'gone' = 'still'
  ) =>
    Object.fromEntries(
      (
        await salesBelow33311(
          fyo,
          { from: `${month}-01`, to: `${month}-31` },
          upTo,
          await outputVatAccounts(fyo, main),
          await heldTaxRows(fyo)
        )
      )[which].map((x) => [x.name, Number(formatUnits(x.vat)) / 1000])
    );
  return { ...c, sale, pay, now, has };
}

test('by account, and by what it waits for', async (t) => {
  const c = await company();
  t.deepEqual(await c.has('2026-10'), {}, 'nothing yet');
  const names: Record<string, string> = {};
  for (const [k, tax] of [
    'Chính',
    'Dưới',
    'Dưới chờ cho dưới',
    'Dưới chờ cho chính',
    'Ngoài chờ cho dưới',
    'Ngoài chờ cho chính',
  ].entries())
    names[tax] = (await c.sale('2026-10-05', k + 1, tax)).name;
  t.deepEqual(
    await c.has('2026-10'),
    {
      [names['Dưới']]: 200,
      [names['Dưới chờ cho dưới']]: 300,
      [names['Ngoài chờ cho dưới']]: 500,
    },
    'what earlier versions put on no return'
  );
  t.deepEqual(await c.has('2026-11'), {}, 'by the month of the sale');
  t.end();
});

test('up to a row of the ledger, and still in the books', async (t) => {
  const c = await company();
  const first = await c.sale('2026-10-05', 1, 'Dưới');
  const waits = await c.sale('2026-10-06', 2, 'Ngoài chờ cho dưới');
  const then = await c.now();
  const late = await c.sale('2026-10-07', 1, 'Dưới');
  const [a, b, d] = [first.name, waits.name, late.name];
  t.deepEqual(await c.has('2026-10', then), { [a]: 100, [b]: 200 });
  t.deepEqual(await c.has('2026-10'), { [a]: 100, [b]: 200, [d]: 100 });
  t.deepEqual(await c.has('2026-10', 0), {}, 'none before the first');

  await c.pay(waits, '2026-11-20');
  t.deepEqual(
    await c.has('2026-10', then),
    { [a]: 100, [b]: 200 },
    'the payment changes nothing: it was the sale’s month'
  );
  t.deepEqual(await c.has('2026-11'), {}, 'nor is it one of the payment’s');

  // Another of the same amount in its place: the sum alone couldn't tell.
  await first.cancel();
  t.deepEqual(await c.has('2026-10', then), { [b]: 200 }, 'cancelled since');
  t.deepEqual(await c.has('2026-10', then, 'gone'), { [a]: 100 }, 'by name');
  t.deepEqual(await c.has('2026-10', 0, 'gone'), {}, 'not there yet then');
  t.deepEqual(await c.has('2026-10', Infinity, 'gone'), {}, 'nor now');
  t.deepEqual(await c.has('2026-10'), { [b]: 200, [d]: 100 });

  const back = (await waits.getReturnDoc()) as Any;
  await back.set('date', parseCalendarDate('2026-11-25'));
  await back.set('returnReason', 'Hàng trả lại (mẫu)');
  await back.sync();
  await back.submit();
  t.deepEqual(
    await c.has('2026-11'),
    { [back.name]: -200 },
    'a credit note takes it off in its own month'
  );
  t.deepEqual(await c.has('2026-11', then), {}, 'which came later');
  t.end();
});

test('close', closeAll);
