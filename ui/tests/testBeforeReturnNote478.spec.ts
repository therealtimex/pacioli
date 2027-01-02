/**
 * Issue 478: what the approval page says beside a stock document dated before
 * goods went back to the supplier, with that return in the books. Synthetic.
 */
import path from 'path';
import test from 'tape';
import { session } from '../src/lib/session';
import type { BeforeReturnView } from '../src/lib/view';
import { renderSfc } from './sfc';

const file = path.resolve(__dirname, '../src/components/BeforeReturnNote.vue');
const said = async (
  rows: BeforeReturnView[],
  lang: typeof session.lang = 'en'
) => {
  const was = session.lang;
  session.lang = lang;
  try {
    return (await renderSfc(file, { rows }))
      .replace(/<[^>]+>/g, ' ')
      .replace(/&#39;/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
  } finally {
    session.lang = was;
  }
};
const row: BeforeReturnView = {
  item: 'Synthetic tea',
  date: '2026-11-05',
  return: 'PREC-1002',
  returnDate: '2026-11-10',
};

test('issue 478: the return, both days, and what to do', async (t) => {
  const one = await said([row]);
  t.match(one, /Synthetic tea: .*PREC-1002/, 'the item and the return');
  t.match(one, /Before approving, check when/, 'what to do');
  t.match(one, /Only if the draft date is wrong/, 'a right date stays');
  t.notOk(/later day/.test(one), 'and no other date is advised');
  t.notOk(/[₫$]|VND/.test(one), 'no amount');
  const rows = Array.from({ length: 7 }, (_, i) => ({
    ...row,
    item: `Tea ${i + 1}.`,
  }));
  const seven = await said(rows);
  t.match(seven, /Tea 5\..*Show .*2/, 'five, and how many more');
  t.notOk(/Tea 6/.test(seven), 'the others on request');
  t.equal(seven.split('Before approving').length, 2, 'what to do, once');
  for (const lang of ['vi', 'pl'] as const) {
    const text = await said([row], lang);
    t.match(text, /Synthetic tea.*PREC-1002/, lang);
    t.notOk(/[{}]|beforeReturn|supplier/.test(text), `${lang}: ${text}`);
  }
  t.end();
});
