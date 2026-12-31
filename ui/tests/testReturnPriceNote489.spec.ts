/**
 * Issue 489: what the approval page says beside a goods return that posts
 * another amount than its units at the prices it states. Synthetic.
 */
import path from 'path';
import test from 'tape';
import { session } from '../src/lib/session';
import type { ReturnPriceView } from '../src/lib/view';
import { renderSfc } from './sfc';

const file = path.resolve(__dirname, '../src/components/ReturnPriceNote.vue');
const said = async (
  rows: ReturnPriceView[],
  lang: typeof session.lang = 'en'
) => {
  const was = session.lang;
  session.lang = lang;
  try {
    return (await renderSfc(file, { rows, currency: 'VND' }))
      .replace(/<[^>]+>/g, ' ')
      .replace(/&#39;/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
  } finally {
    session.lang = was;
  }
};
const row: ReturnPriceView = {
  item: 'Synthetic tea',
  account: '3389 - Received',
  posts: '80000.00',
  atPrice: '120000.00',
};

test('issue 489: both amounts, and what to do', async (t) => {
  const less = await said([row]);
  t.match(less, /for Synthetic tea is .*120,000.* would debit .*80,000/);
  t.match(less, /Before approving, .*accountant both amounts/);
  const credit = await said([{ ...row, posts: '-50000.00' }]);
  t.match(credit, /would credit [^-]*50,000.* instead/, 'no minus');
  const none = await said([{ ...row, posts: '0.00' }]);
  t.match(none, /120,000.* would post nothing to this account/);
  t.notOk(/would (debit|credit)/.test(none), 'no line is claimed');
  const rows = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ ...row, item: `Tea ${i + 1}.` }));
  const seven = await said(rows(7));
  t.match(seven, /for Tea 5\. is .*Show .*2/, 'five, and how many more');
  t.notOk(/Tea 6/.test(seven), 'the others on request');
  t.equal(seven.split('Before approving').length, 2, 'what to do, once');
  for (const lang of ['vi', 'pl'] as const)
    for (const posts of ['80000.00', '-50000.00', '0.00']) {
      const text = await said([{ ...row, posts }], lang);
      t.notOk(/[{}]|returnPrice|supplier/.test(text), `${lang}: ${text}`);
    }
  t.end();
});
