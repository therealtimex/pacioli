/**
 * Issue 276: an amount at the bank's rate, exactly (bookRate.ts). Checked
 * against whole-number arithmetic of the test's own.
 */
import {
  atStoredRate,
  divisorOf,
  fromBooks,
  inBooks,
  printedRate,
  toBooks,
} from 'models/baseModels/Invoice/bookRate';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';

const fyo = getTestFyo();
const usd = (v: string | number) => fyo.pesa(v);
const cents = (m: { round: (n: number) => string }) => m.round(2);
const plain = (n: number) => n.toFixed(30);

/** amount ÷ q in cents, half away from zero; both as whole millionths. */
function exact(millionths: bigint, q: bigint): string {
  const n = (2n * millionths * 100n + q) / (2n * q);
  const t = n.toString().padStart(3, '0');
  return `${t.slice(0, -2)}.${t.slice(-2)}`;
}
const millionths = (text: string) => {
  const [i, f = ''] = text.split('.');
  return BigInt(i + f.padEnd(6, '0'));
};
let seed = 276;
const random = () =>
  (seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 2147483648;

test("the bank's rate comes back from the number stored", (t) => {
  t.deepEqual(
    ['25400', '25432.5', '26000', '16200', '32768', '420000.123456'].map((q) =>
      printedRate(1 / Number(q))
    ),
    ['25400', '25432.5', '26000', '16200', '32768', '420000.123456']
  );
  let lost = 0;
  for (let i = 0; i < 50000; i++) {
    const q = (20000 + random() * 10000).toFixed(6);
    const back = printedRate(1 / Number(q));
    if (back !== null && Number(back) !== Number(q)) lost++;
  }
  t.equal(lost, 0, '50,000 rates: none comes back as another');
  t.end();
});

test('a short rate is shown as printed too, when it is one', (t) => {
  t.equal(printedRate(0.00004), '25000', '25,000 exactly');
  t.equal(printedRate(0.000039), null, 'no printed rate gives this one');
  t.equal(printedRate(0), null);
  t.end();
});

test('every rate a tool could give before goes the way it did', (t) => {
  let moved = 0;
  for (let i = 1; i <= 300000; i++) if (divisorOf(i / 1e6)) moved++;
  t.equal(moved, 0, 'every rate with 6 decimals up to 0.3');
  t.deepEqual(
    [1, 0.79, 1.0837, 25432.5, 0.00004, 0, -1, NaN, null, undefined].map(
      divisorOf
    ),
    Array(10).fill(null)
  );
  t.equal(printedRate(3000000.123456789012), null, 'an inverse of nearly 0');
  for (const rate of [0.79, 1.0837, 25432.5, 0.00004, 0.000001, 0.00000095]) {
    const a = usd('1234567.89');
    t.equal(
      toBooks(a, rate, 2).round(11),
      atStoredRate(a, rate, 2).round(11),
      `${rate}`
    );
  }
  t.end();
});

test('dong at the printed rate, to the cent', (t) => {
  const at = (dong: string, q: number) => cents(toBooks(usd(dong), 1 / q, 2));
  t.equal(at('254000000', 25400), '10000.00');
  t.equal(at('25400000000', 25400), '1000000.00', 'was 1,000,000.03');
  t.equal(
    cents(atStoredRate(usd('25400000000'), 1 / 25400, 2)),
    '1000000.03',
    'the old way is kept as it was, for a draft saved by it'
  );
  t.equal(at('29108554', 21200), '1373.05', 'an exact half cent goes up');
  t.equal(
    toBooks(usd('-29108554'), 1 / 21200, 2).round(2),
    '-1373.05',
    'and down below zero'
  );
  t.equal(toBooks(usd(0), 1 / 25400, 2).isZero(), true);
  t.equal(toBooks(usd('254000000'), 1 / 25400, 0).round(0), '10000');
  let wrong = 0;
  let before = 0;
  for (let i = 0; i < 50000; i++) {
    const q = (20000 + random() * 10000).toFixed([0, 1, 2, 6][i % 4]);
    const dong = String(Math.floor(10 ** (4 + random() * 9)));
    const want = exact(millionths(dong), millionths(q));
    if (cents(toBooks(usd(dong), 1 / Number(q), 2)) !== want) wrong++;
    if (cents(atStoredRate(usd(dong), 1 / Number(q), 2)) !== want) before++;
  }
  t.equal(wrong, 0, '50,000 amounts');
  t.ok(before > 1000, `the old way was a cent or more off on ${before}`);
  t.end();
});

test("rounded once (core-dev's reading)", (t) => {
  // 0.005 × 420000.123456 = 2100.00061728: a hair less is below the half
  // cent, by less than money's 11 decimals can show.
  const q = 420000.123456;
  const half = usd('2100.00061728');
  const below = usd('2100.00061727999');
  t.equal(cents(toBooks(half, 1 / q, 2)), '0.01', 'the half cent itself');
  t.equal(cents(toBooks(below, 1 / q, 2)), '0.00', 'just below it');
  t.equal(
    cents(toBooks(usd('123456789.25'), 1 / q, 2)),
    exact(millionths('123456789.25'), millionths('420000.123456')),
    'an amount with 2 decimals'
  );
  t.end();
});

test('a price per unit, and the way back', (t) => {
  t.equal(
    inBooks(usd(50000), 1 / 25400).round(11),
    '1.96850393701',
    `50,000 at 25,400 (${plain(50000 / 25400)})`
  );
  t.equal(inBooks(usd(10), 0.79).round(11), '7.90000000000');
  t.equal(fromBooks(usd(10000), 1 / 25400).round(11), '254000000.00000000000');
  t.equal(
    fromBooks(usd('39.37'), 1 / 25432.5).round(11),
    '1001277.52500000000'
  );
  t.equal(
    fromBooks(usd(79), 0.79).round(11),
    usd(79).div('0.79').round(11),
    'another rate: as before'
  );
  t.end();
});
