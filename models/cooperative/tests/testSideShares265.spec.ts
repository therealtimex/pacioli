/**
 * Issue 265 (task co1 round 2 step 4): the split's arithmetic. A ledger
 * row shared over its lines adds up to the row, and no more than the
 * year's income is ever paid out (the plan's two examples).
 */
import test from 'tape';
import { payOut, shareByLines, wholeWeights } from '../sideShares';

const sum = (v: readonly bigint[]) => v.reduce((s, x) => s + x, 0n);

test('a row over its lines: exact, whatever the rounding and the signs', (t) => {
  t.deepEqual(shareByLines(100n, [1n, 1n, 1n]), [34n, 33n, 33n]);
  t.deepEqual(
    shareByLines(200n, [1n, 1n, 1n]),
    [66n, 67n, 67n],
    'one too many'
  );
  t.deepEqual(shareByLines(-100n, [1n, 1n, 1n]), [-34n, -33n, -33n]);
  t.deepEqual(shareByLines(100n, [130n, -30n]), [130n, -30n], 'both ways');
  t.deepEqual(shareByLines(100n, [-1n, -3n]), [25n, 75n], 'a return’s lines');
  t.deepEqual(shareByLines(1n, [0n, 5n]), [0n, 1n], 'nothing on a zero line');
  t.deepEqual(shareByLines(0n, [2n, 3n]), [0n, 0n]);
  t.equal(shareByLines(5n, []), null, 'no line to go to');
  t.equal(shareByLines(5n, [4n, -4n]), null, 'lines that cancel out');
  for (let total = -50n; total <= 50n; total += 7n)
    for (const w of [
      [3n, 7n, 11n],
      [5n, -2n, 9n, 1n],
      [-3n, -3n, 1n],
    ]) {
      const got = sum(shareByLines(total, w)!);
      if (got !== total) t.fail(`${total} over ${w.join(', ')} gave ${got}`);
    }
  t.end();
});

test('a line shared in fractions: whole weights in the same proportion', (t) => {
  t.deepEqual(
    wholeWeights([
      { weight: 300n, share: { n: 1n, d: 3n } },
      { weight: 300n, share: { n: 2n, d: 3n } },
      { weight: 100n, share: { n: 1n, d: 2n } },
    ]),
    [600n, 1200n, 300n]
  );
  t.end();
});

test('never more than the income: the fund, then members, then others', (t) => {
  const pay = (fund: bigint, members: bigint, others: bigint) => {
    const p = payOut({ fund, members, others });
    return [p.fund, p.members, p.others];
  };
  t.deepEqual(pay(0n, 20n, 50n), [0n, 20n, 50n], 'nothing below zero');
  t.deepEqual(pay(10n, 20n, -25n), [5n, 0n, 0n], 'the plan’s first example');
  t.deepEqual(pay(10n, -30n, 60n), [10n, 0n, 30n], 'the plan’s second');
  t.deepEqual(pay(10n, 40n, -20n), [10n, 20n, 0n], 'members bear the rest');
  t.deepEqual(pay(-10n, 20n, 50n), [0n, 20n, 40n], 'a fund below zero');
  t.deepEqual(pay(10n, -5n, -5n), [0n, 0n, 0n], 'no income');
  t.end();
});
