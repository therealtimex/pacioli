/**
 * #104 P3b (agent-dev): models/hoa/split.ts, an assessment period split
 * over an HOA's units (the contract agreed with core-dev 12-11). Pure: no
 * company is set up.
 *
 * - equal: every unit is billed perUnit.
 * - share: exact minor units by largest remainder, ties in code-unit name
 *   order, and the period always totals periodTotal.
 * - SHARE_MISSING and SHARES_DONT_ADD_UP, the shares compared as exact
 *   4-decimal integers.
 */
import { getMoneyMaker } from 'pesa';
import test from 'tape';
import {
  scaled,
  splitAssessment,
  SplitError,
  SplitUnit,
  unscaled,
} from '../split';

const pesa = getMoneyMaker({ currency: 'USD', precision: 11, display: 2 });
const opts = { decimals: 2, pesa, date: '2026-04-01' };

const total = (lines: { minor: bigint }[]) =>
  lines.reduce((s, l) => s + l.minor, 0n);
const amounts = (lines: { unit: string; minor: bigint }[]) =>
  Object.fromEntries(lines.map((l) => [l.unit, unscaled(l.minor, 2)]));

function caught(f: () => unknown): SplitError {
  try {
    f();
  } catch (e) {
    if (e instanceof SplitError) return e;
    throw e;
  }
  throw new Error('expected a SplitError');
}

test('equal: the issue example, 40 units at 250.00 is 10,000.00', (t) => {
  const units: SplitUnit[] = Array.from({ length: 40 }, (_, i) => ({
    name: `Unit ${String(101 + i)}`,
    share: null,
  }));
  const lines = splitAssessment(
    units,
    { basis: 'equal', perUnit: '250' },
    opts
  );
  t.equal(lines.length, 40);
  t.ok(lines.every((l) => unscaled(l.minor, 2) === '250.00'));
  t.equal(unscaled(total(lines), 2), '10000.00');
  t.equal(lines[0].amount.float, 250, 'amount is a Money of the same value');
  t.end();
});

test('share: three equal thirds of 100.00 give the extra cent to the first name', (t) => {
  const units = [
    { name: 'C', share: '33.3333' },
    { name: 'A', share: '33.3333' },
    { name: 'B', share: '33.3334' },
  ];
  const lines = splitAssessment(
    units,
    { basis: 'share', periodTotal: '100' },
    opts
  );
  // B: 33.3334 → 33.33334 → 33.33 (rem .00334); A, C: 33.33333 → 33.33 (rem .00333).
  // 1 cent left: B has the largest remainder.
  t.deepEqual(amounts(lines), { A: '33.33', B: '33.34', C: '33.33' });
  t.deepEqual(
    lines.map((l) => l.unit),
    ['A', 'B', 'C'],
    'lines in code-unit name order'
  );
  t.equal(unscaled(total(lines), 2), '100.00');
  t.end();
});

test('share: equal remainders go in code-unit order, not locale order', (t) => {
  // "Unit b" < "Unit B"? In code units "B" (66) < "b" (98), so "Unit B" first;
  // localeCompare would put "Unit b" first.
  const units = [
    { name: 'Unit b', share: '50' },
    { name: 'Unit B', share: '50' },
  ];
  const lines = splitAssessment(
    units,
    { basis: 'share', periodTotal: '0.01' },
    opts
  );
  t.deepEqual(amounts(lines), { 'Unit B': '0.01', 'Unit b': '0.00' });
  t.end();
});

test('share: the period totals periodTotal exactly, for awkward shares', (t) => {
  const shares = ['12.3457', '7.0001', '30.6542', '0.0001', '49.9999'];
  const units = shares.map((share, i) => ({ name: `U${i}`, share }));
  for (const periodTotal of ['10000', '9999.99', '0.03', '123456.78']) {
    const lines = splitAssessment(units, { basis: 'share', periodTotal }, opts);
    t.equal(
      unscaled(total(lines), 2),
      unscaled(scaled(periodTotal, 2, 'x'), 2),
      `${periodTotal} adds up`
    );
  }
  t.end();
});

test('share: a 0-decimal currency (VND) splits in whole units', (t) => {
  const vnd = getMoneyMaker({ currency: 'VND', precision: 11, display: 0 });
  const lines = splitAssessment(
    [
      { name: 'A', share: '33.3333' },
      { name: 'B', share: '33.3333' },
      { name: 'C', share: '33.3334' },
    ],
    { basis: 'share', periodTotal: '1000' },
    { decimals: 0, pesa: vnd, date: '2026-04-01' }
  );
  t.deepEqual(amounts(lines).A, '3.33', 'unscaled at 2 reads minor units');
  t.deepEqual(
    lines.map((l) => l.minor),
    [333n, 333n, 334n]
  );
  t.end();
});

test('SHARES_DONT_ADD_UP: 99.5% is named, exactly, with the date', (t) => {
  const e = caught(() =>
    splitAssessment(
      [
        { name: 'A', share: '49.5' },
        { name: 'B', share: '50.0000' },
      ],
      { basis: 'share', periodTotal: '100' },
      opts
    )
  );
  t.equal(e.code, 'SHARES_DONT_ADD_UP');
  t.deepEqual(e.details, { sum: '99.5000', date: '2026-04-01' });
  t.equal(
    e.message,
    "The units' shares add up to 99.5%, not 100%, on 2026-04-01. Correct the shares so they add up to 100%; the next drafting of due assessments bills the period."
  );
  t.end();
});

test('SHARES_DONT_ADD_UP: 100.0001 is refused (no float tolerance)', (t) => {
  const e = caught(() =>
    splitAssessment(
      [
        { name: 'A', share: '50.0001' },
        { name: 'B', share: '50' },
      ],
      { basis: 'share', periodTotal: '100' },
      opts
    )
  );
  t.equal(e.details.sum, '100.0001');
  t.end();
});

test('share: 0.1 + 0.2 + 99.7 is exactly 100 (a float sum is not)', (t) => {
  const lines = splitAssessment(
    [
      { name: 'A', share: '0.1' },
      { name: 'B', share: '0.2' },
      { name: 'C', share: '99.7' },
    ],
    { basis: 'share', periodTotal: '1000' },
    opts
  );
  t.deepEqual(amounts(lines), { A: '1.00', B: '2.00', C: '997.00' });
  t.end();
});

test('SHARE_MISSING: a unit with no share names the first by code unit', (t) => {
  const e = caught(() =>
    splitAssessment(
      [
        { name: 'Unit 9', share: null },
        { name: 'Unit 7', share: '' },
        { name: 'Unit 1', share: '100' },
      ],
      { basis: 'share', periodTotal: '100' },
      opts
    )
  );
  t.equal(e.code, 'SHARE_MISSING');
  t.deepEqual(e.details, { unit: 'Unit 7', date: '2026-04-01' });
  t.equal(
    e.message,
    "Unit 7 has no share on 2026-04-01, so a split by share can't bill it. Give it a share; the next drafting of due assessments bills the period."
  );
  t.end();
});

test('equal: shares are not read, so a missing share is no error', (t) => {
  const lines = splitAssessment(
    [{ name: 'A', share: null }],
    { basis: 'equal', perUnit: '99.99' },
    opts
  );
  t.equal(unscaled(lines[0].minor, 2), '99.99');
  t.end();
});

test('scaled: more decimals than the currency has are refused, zeros allowed', (t) => {
  t.equal(scaled('250.10', 2, 'x'), 25010n);
  t.equal(scaled('250.100', 2, 'x'), 25010n);
  t.throws(() => scaled('250.105', 2, 'perUnit'), /more than 2 decimals/);
  t.throws(() => scaled('1e3', 2, 'perUnit'), /decimal number/);
  t.throws(
    () =>
      splitAssessment(
        [{ name: 'A', share: '100.00001' }],
        { basis: 'share', periodTotal: '1' },
        opts
      ),
    /more than 4 decimals/
  );
  t.end();
});
