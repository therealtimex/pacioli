/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-assignment */
/** Issue 299: the templates, item and customer its specs sell with. */
import type { Fyo } from 'fyo';
import { dateFromISO } from '../money';
import { accountName as at } from './vnFixture';

type Any = any;
export const M = 1000000;

export async function sameRateSetup(fyo: Fyo) {
  for (const [name, rows] of [
    [
      'Two',
      [
        ['33311', 5],
        ['33311', 5],
      ],
    ],
    ['Own5', [['33311', 5]]],
    ['Held5', [['3388', 5, '33311']]],
    ['Charge5', [['3388', 5]]],
    ['Own10', [['33311', 10]]],
    ['Charge10', [['3388', 10]]],
    ['Assets', [['1332', 10]]],
    ['Less10', [['3388', -10]]],
    [
      'Both',
      [
        ['1331', 10],
        ['33311', -10],
      ],
    ],
  ] as [string, [string, number, string?][]][])
    await fyo.doc
      .getNewDoc('Tax', {
        name,
        details: rows.map(([account, rate, payment_account]) => ({
          account: at(account),
          rate,
          ...(payment_account ? { payment_account: at(payment_account) } : {}),
        })),
      })
      .sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Thing',
      rate: fyo.pesa(1),
      for: 'Both',
      itemType: 'Service',
      trackItem: false,
      expenseAccount: at('6422'),
      incomeAccount: at('5111'),
    })
    .sync();
  await fyo.doc
    .getNewDoc('Party', {
      name: 'Customer',
      role: 'Customer',
      defaultAccount: at('131'),
    })
    .sync();
}

/** A posted sale, its lines as [tax template, millions]. */
export async function sell(
  fyo: Fyo,
  date: string,
  ...lines: [string | null, number][]
) {
  const sale = fyo.doc.getNewDoc('SalesInvoice', {
    party: 'Customer',
    account: at('131'),
    date: dateFromISO(date),
    items: lines.map(([tax, amount]) => ({
      item: 'Thing',
      quantity: 1,
      rate: fyo.pesa(amount * M),
      ...(tax ? { tax } : {}),
    })),
  }) as Any;
  await sale.sync();
  await sale.submit();
  return sale;
}
