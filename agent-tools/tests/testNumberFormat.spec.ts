/**
 * Printed amounts (#6, lead tools-task r7): grouped in the company
 * country's convention, at the document currency's minor unit, never
 * rounded. VN, US, IN and JP pinned.
 */
import test from 'tape';
import {
  amountStyle,
  formatAmount,
  formatQuantity,
} from '../print/numberFormat';

const cases: [string, string, string, string, string][] = [
  ['Vietnam, VND', 'vi-VN', 'VND', '360000.00', '360.000'],
  ['United States, USD', 'en-US', 'USD', '360000', '360,000.00'],
  ['India, INR', 'en-IN', 'INR', '360000', '3,60,000.00'],
  ['Japan, JPY', 'ja-JP', 'JPY', '360000.00', '360,000'],
  ['Vietnam, a USD invoice', 'vi-VN', 'USD', '1234.5', '1.234,50'],
  ['India, a large amount', 'en-IN', 'INR', '123456789.10', '12,34,56,789.10'],
  ['a stock rate keeps its places', 'en-US', 'USD', '10.2875', '10.2875'],
  ['VND with places beyond none', 'vi-VN', 'VND', '4166.666667', '4.166,666667'],
  ['trailing zeros past the unit go', 'en-US', 'USD', '7.500000', '7.50'],
  ['negative', 'en-US', 'USD', '-1250.5', '-1,250.50'],
  ['negative zero', 'en-US', 'USD', '-0.00', '0.00'],
  [
    'beyond a double, exact',
    'en-US',
    'USD',
    '123456789012345.123456',
    '123,456,789,012,345.123456',
  ],
  ['three decimals (KWD)', 'en-US', 'KWD', '1.5', '1.500'],
  ['not a number: as given', 'en-US', 'USD', 'n/a', 'n/a'],
];

test('formatAmount: the company convention, the currency minor unit', (t) => {
  for (const [label, locale, currency, value, shown] of cases) {
    t.equal(formatAmount(value, amountStyle(locale, currency)), shown, label);
  }
  t.end();
});

test('formatQuantity', (t) => {
  t.equal(formatQuantity(1234.5, amountStyle('vi-VN', 'VND')), '1.234,5');
  t.equal(formatQuantity(24, amountStyle('en-IN', 'INR')), '24');
  t.equal(formatQuantity(1500000, amountStyle('en-IN', 'INR')), '15,00,000');
  t.end();
});
