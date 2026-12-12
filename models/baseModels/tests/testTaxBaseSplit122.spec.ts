/**
 * #122 (task b122): the pure split behind each line's tax base
 * (models/baseModels/Invoice/taxBase.ts), in whole minor units.
 *
 * - Largest remainder: the parts add up to the total exactly, each the floor
 *   of its share plus one for the largest remainders, ties to the earlier
 *   line. In USD (cents), JPY (whole yen) and KWD (fils, 3 decimals).
 * - A negative line takes a negative share; weights adding to 0 or less
 *   put everything on the largest line.
 * - The tax-exclusive part of a tax-inclusive share, half away from zero.
 * - lineTaxBases: #122's case before tax, after tax, and with points.
 * - moneyUnits / unitsMoney round-trip.
 */
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import {
  exclusivePart,
  largestRemainderSplit,
  lineTaxBases,
  moneyUnits,
  unitsMoney,
} from 'models/baseModels/Invoice/taxBase';

const fyo = getTestFyo();
const s = (xs: bigint[]) => xs.map(String);

test('USD: 10.00 over three lines of 100.00 → 3.34 / 3.33 / 3.33', (t) => {
  t.deepEqual(s(largestRemainderSplit(1000n, [10000n, 10000n, 10000n])), [
    '334',
    '333',
    '333',
  ]);
  t.deepEqual(
    s(largestRemainderSplit(1000n, [10000n, 20000n, 10000n])),
    ['250', '500', '250'],
    'exact shares, no remainder'
  );
  t.deepEqual(s(largestRemainderSplit(100n, [1n, 1n, 1n])), ['34', '33', '33']);
  t.deepEqual(
    s(largestRemainderSplit(200n, [1n, 1n, 1n])),
    ['67', '67', '66'],
    'two units left: the two earlier lines'
  );
  t.deepEqual(
    s(largestRemainderSplit(1001n, [3333n, 3333n, 3334n])),
    ['334', '333', '334'],
    'two units left: the largest remainders, the third line first'
  );
  t.end();
});

test('JPY: ¥1,000 over ¥3,000 / ¥3,000 / ¥1 → whole yen', (t) => {
  const parts = largestRemainderSplit(1000n, [3000n, 3000n, 1n]);
  t.deepEqual(s(parts), ['500', '500', '0']);
  t.equal(
    parts.reduce((a, b) => a + b, 0n),
    1000n,
    'they add up to the total'
  );
  t.deepEqual(s(largestRemainderSplit(7n, [1n, 1n, 1n])), ['3', '2', '2']);
  t.end();
});

test('KWD: 1.000 over three lines of 1.000 (fils) → 0.334 / 0.333 / 0.333', (t) => {
  t.deepEqual(s(largestRemainderSplit(1000n, [1000n, 1000n, 1000n])), [
    '334',
    '333',
    '333',
  ]);
  const m = unitsMoney(fyo, 334n, 3);
  t.equal(m.float, 0.334, 'unitsMoney(334, 3) = 0.334');
  t.equal(
    moneyUnits(fyo.pesa('0.3335'), 3),
    334n,
    'moneyUnits rounds half away (0.3335 → 334 fils)'
  );
  t.end();
});

test('signs and edges', (t) => {
  t.deepEqual(
    s(largestRemainderSplit(100n, [300n, -100n])),
    ['150', '-50'],
    'a negative line takes a negative share'
  );
  t.deepEqual(
    s(largestRemainderSplit(100n, [0n, 0n])),
    ['100', '0'],
    'all zero: the first line'
  );
  t.deepEqual(
    s(largestRemainderSplit(100n, [-50n, 20n])),
    ['0', '100'],
    'adding to 0 or less: the largest line'
  );
  t.deepEqual(
    s(largestRemainderSplit(-10n, [1n, 1n, 1n])),
    ['-4', '-3', '-3'],
    'a negative total'
  );
  t.deepEqual(s(largestRemainderSplit(5n, [])), [], 'no lines');
  t.equal(unitsMoney(fyo, -5n, 2).float, -0.05, 'unitsMoney(-5, 2) = -0.05');
  t.equal(unitsMoney(fyo, 12n, 0).float, 12, 'unitsMoney(12, 0) = 12');
  t.equal(
    moneyUnits(fyo.pesa(-1.005), 2),
    -101n,
    'moneyUnits(-1.005, 2) = -101'
  );
  t.end();
});

test('the tax-exclusive part of a tax-inclusive amount', (t) => {
  t.equal(exclusivePart(10900n, 9), 10000n, '109.00 at 9% → 100.00');
  t.equal(exclusivePart(100n, 9), 92n, '1.00 at 9% → 0.92 (0.917…)');
  t.equal(exclusivePart(105n, 10), 95n, '1.05 at 10% → 0.95 (0.9545…)');
  t.equal(exclusivePart(-10900n, 9), -10000n, 'negative');
  t.equal(exclusivePart(500n, 0), 500n, 'no tax: all of it');
  t.equal(exclusivePart(108n, 8), 100n, '¥108 at 8% → ¥100');
  t.end();
});

test("lineTaxBases: #122's case three ways", (t) => {
  const line = { amount: 100000n, afterTaxDiscount: 0n, rate: 9 };
  const [before] = lineTaxBases({
    lines: [line],
    invoiceDiscountBeforeTax: 10000n,
    invoiceDiscountAfterTax: 0n,
    loyalty: 0n,
  });
  t.equal(before.base, 90000n, 'before tax: 1,000 − 100 = 900');
  t.equal(before.beforeTaxShare, 10000n);

  const [after] = lineTaxBases({
    lines: [line],
    invoiceDiscountBeforeTax: 0n,
    invoiceDiscountAfterTax: 10900n,
    loyalty: 0n,
  });
  t.equal(after.afterTaxExTax, 10000n, 'after tax: 109 holds 100 before GST');
  t.equal(after.base, 90000n, 'base 900');

  const [points] = lineTaxBases({
    lines: [line],
    invoiceDiscountBeforeTax: 0n,
    invoiceDiscountAfterTax: 0n,
    loyalty: 10900n,
  });
  t.equal(points.loyaltyExTax, 10000n, 'points worth 109 hold 100 before GST');
  t.equal(points.baseBeforeLoyalty, 100000n);
  t.equal(points.base, 90000n);

  const two = lineTaxBases({
    lines: [
      { amount: 10000n, afterTaxDiscount: 0n, rate: 8 },
      { amount: 10000n, afterTaxDiscount: 0n, rate: 10 },
    ],
    invoiceDiscountBeforeTax: 0n,
    invoiceDiscountAfterTax: 0n,
    loyalty: 2000n,
  });
  t.deepEqual(
    two.map((l) => [String(l.loyaltyExTax), String(l.base)]),
    [
      ['918', '9082'],
      ['917', '9083'],
    ],
    'points over 8% and 10% lines, by their tax-inclusive totals (108 : 110)'
  );
  t.end();
});
