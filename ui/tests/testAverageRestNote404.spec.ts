/**
 * Issue 404: what the approval page says beside a goods return to a supplier,
 * at average cost, whose goods the books have at another price. Synthetic.
 */
import path from 'path';
import test from 'tape';
import { session } from '../src/lib/session';
import type { AverageRestView } from '../src/lib/view';
import { renderSfc } from './sfc';

const file = path.resolve(__dirname, '../src/components/AverageRestNote.vue');
const said = async (
  rests: AverageRestView[],
  lang: typeof session.lang = 'en'
) => {
  const was = session.lang;
  session.lang = lang;
  try {
    return (await renderSfc(file, { rests, currency: 'VND' }))
      .replace(/<[^>]+>/g, ' ')
      .replace(/&#39;/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
  } finally {
    session.lang = was;
  }
};
const more: AverageRestView = {
  item: 'Synthetic tea',
  location: 'Shop',
  credit: '500000.00',
  books: '550000.00',
  diff: '50000.00',
  account: '632 - Cost',
  left: 0,
};
const less: AverageRestView = {
  ...more,
  credit: '480000.00',
  books: '450000.00',
  diff: '-30000.00',
  left: 1,
  each: '100000.00',
};

test('issue 404: where the difference to the average cost goes', async (t) => {
  const dearer = await said([more]);
  t.match(
    dearer,
    /credits .*500,000.* the books have them at .*550,000.*difference of .*50,000.* is added to 632 - Cost: .* cost that much more\.$/
  );
  t.notOk(/stay in stock|accountant|Synthetic tea/.test(dearer), 'no more');
  const cheaper = await said([less]);
  t.match(cheaper, /difference of [^-]*30,000.* is taken off 632 - Cost/);
  t.match(cheaper, /Units that stay in stock: 1, at .*100,000.* each\.$/);
  t.match(
    await said([{ ...more, ask: true }]),
    /used, not sold\. Ask your accountant whether .* belongs in 632 - Cost\.$/
  );
  const both = await said([more, { ...less, item: 'Synthetic rice' }]);
  t.match(both, /Synthetic tea at Shop .*Synthetic rice at Shop/, 'which');
  const goods = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ ...more, item: `Tea ${i + 1}.` }));
  const five = await said(goods(5));
  t.match(five, /Tea 5\. at Shop/);
  t.notOk(/Show/.test(five), 'five: all of them');
  const seven = await said(goods(7));
  t.match(
    seven,
    /Tea 5\. at Shop .*Show .*2/,
    'seven: five, and how many more'
  );
  t.notOk(/Tea 6/.test(seven), 'the others on request');
  for (const lang of ['vi', 'pl'] as const)
    for (const rests of [[more], [less], [{ ...more, ask: true as const }]]) {
      const text = await said(rests, lang);
      t.notOk(/[{}]|averageRest|supplier/.test(text), `${lang}: ${text}`);
    }
  t.end();
});
