/**
 * Issue 208: what the note says where goods go out at a cost of 0. Synthetic
 * data.
 */
import path from 'path';
import test from 'tape';
import { session } from '../src/lib/session';
import type { CostsNothingRow } from '../src/lib/view';
import { renderSfc } from './sfc';

const file = path.resolve(__dirname, '../src/components/CostsNothingNote.vue');
const tea = {
  item: 'Green tea',
  location: 'Shop',
  quantity: 2,
  reason: 'BELOW_ZERO' as const,
  posted: false,
};
const said = async (
  rows: CostsNothingRow[],
  posting: unknown[] = [],
  lang: typeof session.lang = 'en'
) => {
  const was = session.lang;
  session.lang = lang;
  try {
    return (
      await renderSfc(file, { rows, content: { posting }, currency: 'USD' })
    )
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  } finally {
    session.lang = was;
  }
};

test('issue 208: the note on goods out at a cost of 0', async (t) => {
  const one = await said(
    [{ ...tea, worth: '-39.30' }],
    [
      { account: 'Stock In Hand', debit: '0', credit: '0' },
      { account: 'Cost of Goods Sold', debit: '0', credit: '0' },
    ]
  );
  t.ok(
    one.startsWith('Green tea at Shop goes out at a cost of 0: ') &&
      /less than nothing \(.*39\.30.*\)\./.test(one) &&
      one.endsWith(
        '). That is why it posts no amount to the ledger. The next goods in make up for it; you don’t have to do anything.'
      ),
    one
  );
  const two = await said(
    [
      { ...tea, worth: '-39.30' },
      { ...tea, item: 'Black tea', reason: 'MADE_UP', worth: null },
    ],
    [{ account: 'Cost of Goods Sold', debit: '12.00', credit: '0' }]
  );
  t.ok(
    two.startsWith('These goods go out at a cost of 0') &&
      two.includes('Black tea at Shop: its value made up for stock there') &&
      !two.includes('no amount'),
    two
  );
  const all = await said([
    { ...tea, worth: '-39.30' },
    { ...tea, item: 'Black tea', reason: 'MADE_UP', worth: null },
  ]);
  t.ok(
    all.startsWith('These goods go out at a cost of 0: Green tea') &&
      all.includes('That is why it posts no amount to the ledger.') &&
      all.endsWith('you don’t have to do anything.'),
    `several, and nothing else posts: ${all}`
  );
  const posted = await said([{ ...tea, posted: true, worth: null }]);
  t.ok(
    posted.startsWith('Green tea at Shop went out at a cost of 0') &&
      !posted.includes('(') &&
      !posted.includes('have to do'),
    posted
  );
  const made = await said([{ ...tea, reason: 'MADE_UP', worth: null }]);
  t.notOk(made.includes('have to do'), `made up already: ${made}`);
  for (const lang of ['vi', 'pl'] as const) {
    const other = await said([{ ...tea, worth: '-39.30' }], [], lang);
    t.ok(
      other.includes('Green tea') && !other.includes('costsNothing.'),
      other
    );
  }
});
