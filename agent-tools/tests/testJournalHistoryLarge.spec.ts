/**
 * Issue 237: which accounts and pairs of accounts were used on which days,
 * read for every journal entry's draft. In large books most documents share a
 * few accounts, so the time may only grow with their number. Synthetic.
 */
import test from 'tape';
// First: the two files import each other.
import '../controls/findings';
import { historyOf } from '../controls/journal';
import { parseUnits, ZERO } from '../decimal';

const M = parseUnits('1000000')!;
type Rows = Parameters<typeof historyOf>[0];
const row = (
  doc: string,
  account: string,
  side: 'debit' | 'credit',
  date: string,
  more: Partial<Rows[number]> = {}
): Rows[number] => ({
  doc,
  account,
  debit: side === 'debit' ? M : ZERO,
  credit: side === 'credit' ? M : ZERO,
  date,
  reverted: false,
  reverts: false,
  ...more,
});

test('issue 237: the days of each account and pair', (t) => {
  const { pairs, accounts, first } = historyOf(
    [
      row('b', '6422', 'debit', '2026-03-02'),
      row('b', '1111', 'credit', '2026-03-02'),
      // Two lines on one account are one use of it.
      row('a', '6422', 'debit', '2026-01-05'),
      row('a', '6422', 'debit', '2026-01-05'),
      row('a', '1331', 'debit', '2026-01-05'),
      row('a', '1111', 'credit', '2026-01-05'),
      row('gone', '6422', 'debit', '2026-02-01', { reverted: true }),
      row('gone', '1121', 'credit', '2026-02-01', { reverted: true }),
      // An account against itself is no pair.
      row('self', '1111', 'debit', '2026-03-02'),
      row('self', '1111', 'credit', '2026-03-02'),
    ],
    '2025-12-31'
  );
  t.deepEqual([...accounts].sort(), [
    ['1111', ['2026-01-05', '2026-03-02', '2026-03-02']],
    ['1331', ['2026-01-05']],
    ['6422', ['2026-01-05', '2026-03-02']],
  ]);
  t.deepEqual([...pairs].map(([k, v]) => [k.split('\u0000'), v]).sort(), [
    [['1331', '1111'], ['2026-01-05']],
    [
      ['6422', '1111'],
      ['2026-01-05', '2026-03-02'],
    ],
  ]);
  t.equal(first, '2025-12-31');
  t.end();
});

test('issue 237: 100,000 documents on the same two accounts', (t) => {
  const rows: Rows = [];
  for (let i = 0; i < 100_000; i++)
    rows.push(
      row(String(i), '6422', 'debit', '2026-03-02'),
      row(String(i), '1121', 'credit', '2026-03-02')
    );
  const began = Date.now();
  const { accounts } = historyOf(rows, '2026-03-02');
  const took = Date.now() - began;
  t.equal(accounts.get('1121')?.length, 100_000);
  // It takes well under a second; with a list copied each time, minutes.
  t.ok(took < 10_000, `${took} ms`);
  t.end();
});
