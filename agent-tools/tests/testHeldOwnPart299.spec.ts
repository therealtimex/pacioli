/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-assignment */
/**
 * Issue 299: VAT held until payment on an account that also takes a charge
 * below zero: the return has the invoice's own VAT, though what is left on the
 * account is nothing or next to it. Synthetic TT133 company; the cases are
 * core-dev's.
 */
import {
  heldTaxMovesOf,
  ownPartOfHeld,
} from 'models/baseModels/Invoice/heldTax';
import { getVatInvoiceList } from 'reports/vn/vatInvoiceList';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';
import { M, sameRateSetup, sell } from './sameRateSales299';
import { accountName as at, setupVnTestFyo } from './vnFixture';

type Any = any;
const fyo = getTestFyo() as Any;
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026, subAccounts: false });

const figures = async (period: string, ...ids: string[]) => {
  const r = ((await invokeAgentTool(fyo, 'get_vat_return', { period })) as Any)
    .result;
  return ids.map((id) =>
    Number(r.indicators.find((i: Any) => i.id === id).value)
  );
};

async function buy(date: string, ...lines: [string, number][]) {
  const bill = fyo.doc.getNewDoc('PurchaseInvoice', {
    party: 'Supplier',
    account: at('331'),
    date: dateFromISO(date),
    items: lines.map(([tax, amount]) => ({
      item: 'Thing',
      quantity: 1,
      rate: fyo.pesa(amount * M),
      tax,
    })),
  });
  await bill.sync();
  await bill.submit();
  return bill;
}

async function pay(invoice: Any, date: string) {
  const payment = invoice.getPayment();
  await payment.set('date', dateFromISO(date));
  await payment.set('paymentMethod', 'Cash');
  await payment.sync();
  await payment.submit();
}

test('299: a part of what is held, by the size of the items', (t) => {
  const p = (n: number) => fyo.pesa(n);
  const own = (held: number, part: number, ...rest: number[]) =>
    ownPartOfHeld(
      p(held),
      [part, ...rest].reduce((a, n) => a.add(p(n)), p(0)),
      p(part),
      [part, ...rest].reduce((a, n) => a.add(p(n).abs()), p(0))
    ).round(2);
  t.equal(own(0, 1000000, -1000000), '1000000.00', 'nothing left');
  t.equal(own(1, 1000000, -999999.95), '1000000.48', 'next to nothing left');
  t.equal(own(-1, -1000000, 999999.95), '-1000000.48', 'and on a note');
  t.equal(own(0, 0, 0), '0.00', 'no tax');
  for (const [held, a, b] of [
    [3, 1.4, 1.4],
    [1000001, 333333.4, 666667.4],
    [-7, -2.2, -4.4],
    [500, 500, 0],
  ])
    t.equal(
      own(held, a, b),
      p(held)
        .mul(p(a))
        .div(p(a).add(p(b)))
        .round(2),
      `one sign, in proportion as before: ${held} by ${a} and ${b}`
    );
  t.end();
});

test('299: held VAT that a charge leaves nothing or little of', async (t) => {
  await sameRateSetup(fyo);
  await fyo.doc
    .getNewDoc('Party', {
      name: 'Supplier',
      role: 'Supplier',
      defaultAccount: at('331'),
    })
    .sync();
  for (const [name, rate, payment_account] of [
    ['HeldIn5', 5, at('1331')],
    ['LessIn10', -10, undefined],
  ] as [string, number, string?][])
    await fyo.doc
      .getNewDoc('Tax', {
        name,
        details: [{ account: at('1388'), rate, payment_account }],
      })
      .sync();

  // So that there is VAT to carry forward, and [22] says what is in it.
  await buy('2026-07-05', ['VAT-10-IN', 100]);
  const near = await sell(
    fyo,
    '2026-08-05',
    ['Held5', 20],
    ['Less10', 9.999994]
  );
  const exact = await sell(fyo, '2026-08-06', ['Held5', 20], ['Less10', 10]);
  t.deepEqual(
    await figures('2026-08', '22', '27', '28', '43'),
    [10 * M, 40 * M, 2 * M, 8 * M],
    'each sale’s own VAT'
  );
  t.deepEqual(
    await figures('2026-09', '22'),
    [8 * M],
    'and the next month carries forward what this one showed'
  );

  await buy('2026-09-05', ['HeldIn5', 20], ['LessIn10', 9.999994]);
  await buy('2026-09-06', ['HeldIn5', 20], ['LessIn10', 10]);
  t.deepEqual(
    await figures('2026-09', '24', '43'),
    [2 * M, 10 * M],
    'the same on bills'
  );
  t.deepEqual(await figures('2026-10', '22'), [10 * M]);

  await pay(near, '2026-10-05');
  await pay(exact, '2026-10-06');
  t.deepEqual(
    await figures('2026-10', '28', '43'),
    [0, 10 * M],
    'a payment is no new VAT'
  );
  t.deepEqual(await figures('2026-11', '22'), [10 * M], 'whatever it moved');
});

test('299: what earlier versions showed of held VAT', async (t) => {
  // As version 0.4.49 lists them, before tax and VAT; null: right already.
  for (const [day, lines, was] of [
    [
      '03',
      [
        ['Held5', 20],
        ['Less10', 10],
      ],
      null,
    ],
    [
      '04',
      [
        ['Held5', 20],
        ['Less10', 9.999994],
      ],
      [18888889, 2666666],
    ],
    [
      '05',
      [
        ['Held5', 20],
        ['Less10', 9.999986],
      ],
      [19523810, 1714285],
    ],
    [
      '06',
      [
        ['Held5', 20],
        ['Less10', 10.000014],
      ],
      [19523809, 1000000],
    ],
    [
      '07',
      [
        ['Held5', 20],
        ['Less10', 5],
      ],
      [19600000, 1500000],
    ],
    [
      '08',
      [
        ['Held5', 10],
        ['Less10', 20],
      ],
      [9333333, 500000],
    ],
    [
      '09',
      [
        ['Held5', 20],
        ['Charge10', 10],
      ],
      [20666667, 0],
    ],
    [
      '10',
      [
        ['Held5', 20],
        ['VAT-5-OUT', 3],
        ['Less10', 9.999994],
      ],
      [21838384, 2816666],
    ],
  ] as [string, [string, number][], number[] | null][]) {
    const date = `2026-12-${day}`;
    const { name } = await sell(fyo, date, ...lines);
    const { splitAnew } = await getVatInvoiceList(fyo, {
      kind: 'sales',
      fromDate: date,
      toDate: date,
    });
    const what = lines.map((l) => l.join(' ')).join(', ');
    if (!was) {
      t.notOk(splitAnew, what);
      continue;
    }
    t.deepEqual(
      splitAnew?.map((s) => [
        s.invoice,
        s.lines.map((l) => [l.rate, Number(l.netBefore), Number(l.vatBefore)]),
      ]),
      [[name, [['5', ...was]]]],
      what
    );
  }
});

test('299: one sign on the account: the same for both readings', async (t) => {
  const sale = await sell(
    fyo,
    '2026-11-05',
    ['Held5', 0.333333],
    ['Charge10', 0.777777],
    ['Held5', 1.234567]
  );
  const amounts = async (own: boolean) =>
    (await heldTaxMovesOf(fyo, sale, own)).map((m) => m.amount.round(2));
  t.deepEqual(await amounts(true), await amounts(false));
});

closeTestFyo(fyo, __filename);
