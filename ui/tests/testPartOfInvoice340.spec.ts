/**
 * Issue 340: the sentence above the decision on a part of a VAT invoice, in
 * en, vi and pl. Synthetic values only (rule 9).
 */
import test from 'tape';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import { partsAbove } from '../src/lib/partOfInvoice';

const part = {
  series: '1C26TAA',
  number: '123',
  parts: ['PINV-1001', 'PINV-1002'],
  together: '1100000',
  currency: 'VND',
};

test('names the invoice, all parts and the sum, and asks to compare', (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const say = (k: string, p?: Record<string, string | number>) =>
      translate(lang, k, p);
    const text = partsAbove(part, say);
    t.ok(
      ['1C26TAA', '123', 'PINV-1001, PINV-1002'].every((x) =>
        text.includes(x)
      ) && /1\D100\D000/.test(text),
      `${lang}: ${text}`
    );
    t.notOk(/\{|partOfInvoice/.test(text), `${lang}: no gap`);
    t.notOk(
      /1\D100\D000/.test(partsAbove({ ...part, together: null }, say)),
      `${lang}: no sum in two currencies`
    );
    t.notEqual(say('partOfInvoice.title'), 'partOfInvoice.title', lang);
  }
  t.end();
});
