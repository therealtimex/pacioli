/**
 * Issue 421: VAT that can't be deducted, on a bill for goods that came and for
 * goods still to come.
 */
import test from 'tape';
import { linesOfReceipt } from 'models/inventory/receiptPrices';

const fyo = { singles: {} } as Parameters<typeof linesOfReceipt>[0];
const K = 1000;
const received = (list: [number, number][]) =>
  list.map(([units, price]) => ({
    units,
    value: { float: units * price * K },
  }));
const lines = (list: [number, number][]) =>
  list.map(([units, price]) => ({
    units,
    price: price * K,
    vat: units * price * K * 0.1,
  }));

const asList = (own: Map<number, number> | null) =>
  own && [...own.keys()].sort((a, b) => a - b);

type Way = 'net' | 'withVat';
type Case = [string, [number, number][], [number, number][], number[] | null];
const NET: Case[] = [
  [
    'one more line',
    [
      [5, 80],
      [3, 60],
    ],
    [
      [5, 80],
      [3, 60],
      [9, 100],
    ],
    [0, 1],
  ],
  [
    'its line comes last',
    [[5, 80]],
    [
      [8, 100],
      [5, 80],
    ],
    [1],
  ],
  [
    'more units on a line',
    [
      [5, 80],
      [3, 60],
    ],
    [
      [14, 80],
      [3, 60],
    ],
    [0, 1],
  ],
  [
    'nothing at a price',
    [
      [5, 80],
      [3, 60],
    ],
    [
      [8, 80],
      [9, 100],
    ],
    null,
  ],
  [
    'too few at a price',
    [
      [5, 80],
      [3, 60],
    ],
    [
      [5, 80],
      [2, 60],
      [9, 100],
    ],
    null,
  ],
  ['a price that changed', [[10, 80]], [[10, 90]], null],
  [
    'free goods left out',
    [
      [5, 80],
      [2, 0],
    ],
    [
      [5, 80],
      [9, 100],
    ],
    [0],
  ],
  [
    'free goods on it',
    [
      [5, 80],
      [2, 0],
    ],
    [
      [5, 80],
      [2, 0],
      [9, 100],
    ],
    [0],
  ],
  [
    'too few free goods',
    [
      [5, 80],
      [2, 0],
    ],
    [
      [5, 80],
      [1, 0],
      [9, 100],
    ],
    null,
  ],
  [
    'free ones, a price left out',
    [
      [5, 80],
      [2, 0],
    ],
    [[7, 100]],
    null,
  ],
];

test('issue 421: which lines are for goods that came', (t) => {
  const of = (
    came: [number, number][],
    bill: [number, number][],
    way: Way = 'net',
    taken: [number, number][] = []
  ) =>
    asList(
      linesOfReceipt(
        fyo,
        received(came) as unknown as Parameters<typeof linesOfReceipt>[1],
        lines(bill),
        way,
        taken.map(([units, price]) => ({ units, price: price * K }))
      )
    );
  for (const [name, came, bill, want] of NET)
    t.deepEqual(of(came, bill), want, name);
  const more: [number, number][] = [
    [5, 80],
    [9, 100],
  ];
  t.deepEqual(of([[5, 88]], more, 'withVat'), [0], 'prices with the VAT');
  t.equal(of([[5, 80]], more, 'net', [[5, 80]]), null, 'all billed before');
  t.deepEqual(of([[7, 80]], more, 'net', [[2, 80]]), [0], 'some billed before');
  const back: [number, number][] = [
    [5, 80],
    [-5, 80],
  ];
  t.deepEqual(of([[5, 80]], more, 'net', back), [0], 'a debit note gave back');
  t.equal(
    of([[5, 80]], more, 'net', [[1, 70]]),
    null,
    'billed at another price'
  );
  const units = linesOfReceipt(
    fyo,
    received([[5, 80]]) as unknown as Parameters<typeof linesOfReceipt>[1],
    lines([
      [2, 80],
      [9, 100],
      [6, 80],
      [1, 80],
    ]),
    'net',
    []
  );
  t.deepEqual(
    [...units!],
    [
      [0, 2],
      [2, 3],
      [3, 0],
    ],
    'the units that came, in the order of the lines'
  );
  t.end();
});
