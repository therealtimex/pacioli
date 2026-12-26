/**
 * Issue 381: the figures of the limit for a car, in millions of đồng unless a
 * name says otherwise. Synthetic.
 */
import test from 'tape';
import {
  Car,
  countsIn,
  noteGivesBack,
  overLimit,
  overLimitOf,
} from '../carLimit';
import { formatUnits, parseUnits, Units, ZERO } from '../decimal';

const dong = (n: number) => parseUnits(String(n))!;
const m = (n: number) => dong(n * 1_000_000);
const said = (x: Units) => Number(formatUnits(x)) / 1_000_000;
const car = (price: Units, vat: Units, more: Partial<Car> = {}): Car => ({
  answer: 'limited',
  price,
  vat,
  rate: 10,
  ...more,
});

test('issue 381: the VAT over the limit, car by car', (t) => {
  t.equal(said(overLimitOf(car(m(2000), m(200)))), 40);
  t.equal(said(overLimitOf(car(m(2000), m(160), { rate: 8 }))), 32);
  t.equal(said(overLimitOf(car(m(1600), m(160)))), 0, 'at the limit');
  t.equal(
    formatUnits(overLimitOf(car(dong(1_600_000_010), dong(160_000_001)))),
    formatUnits(dong(1)),
    'just over it'
  );
  t.equal(
    formatUnits(overLimitOf(car(m(2000), dong(199_999_999)))),
    formatUnits(dong(39_999_999)),
    'a rounded VAT: 160 million can still be deducted'
  );
  for (const answer of [
    'notSuchCar',
    'transportTourismHotel',
    'dealerDisplay',
  ] as const)
    t.equal(said(overLimitOf(car(m(2000), m(200), { answer }))), 0, answer);
  t.equal(
    said(overLimitOf(car(m(2000), m(100)))),
    0,
    'less is deducted than the limit allows'
  );

  const two = [car(m(2000), m(200)), car(m(1500), m(150))];
  t.equal(said(overLimit(two)), 40, 'one of two is under the limit');
  t.equal(
    said(overLimit([two[0], { ...two[0], answer: 'dealerDisplay' }])),
    40,
    'one of two is for test drives'
  );
  const odd = car(dong(1_600_000_004), parseUnits('160000000.4')!);
  t.equal(said(overLimit([odd, odd])), 0, 'each rounded, then added');
  t.equal(said(overLimit([])), 0);
  t.end();
});

test('issue 381: the period in which it counts', (t) => {
  const filed = (credit: number, refund = 0) => ({
    credit: m(credit),
    refund: m(refund),
  });
  t.equal(countsIn(m(40), null), 'bill', 'not filed');
  t.equal(countsIn(m(40), filed(0)), 'bill', 'more tax to pay');
  t.equal(countsIn(m(40), filed(200)), 'found', 'only less credit');
  t.equal(countsIn(m(40), filed(40)), 'found', 'exactly the credit');
  t.equal(countsIn(m(40), filed(20)), 'split', 'some of each');
  t.equal(countsIn(m(40), filed(200, 200)), 'bill', 'a smaller refund');
  t.equal(countsIn(m(40), filed(200, 160)), 'found', 'the same refund');
  t.end();
});

test('issue 381: a debit note in a later period', (t) => {
  const back = (before: number, after: number) =>
    said(noteGivesBack(m(before), m(after)));
  t.equal(back(40, 0), 40, 'the car goes back: 160 of its 200');
  t.equal(back(40, 10), 30, 'the price goes down to 1,700: none of its 30');
  t.equal(back(10, 10), 0, 'something else on the bill');
  t.end();
});
