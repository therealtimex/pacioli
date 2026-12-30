/**
 * Issue 340: the sentence above the decision on a part of a VAT invoice, in
 * en, vi and pl. Issue 465: also where one part has no goods receipt. Synthetic values only (rule 9).
 */
import test from 'tape';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import { partsAbove, partsTitle, toComeAbove } from '../src/lib/partOfInvoice';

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

test('465: the rest, and what of it has not come', (t) => {
  const rest = {
    ...part,
    rest: 'PINV-1002',
    toCome: [{ item: 'Ghế Mẫu', units: 6 }],
    waitsOn: 'Hàng chưa có hóa đơn - 3389',
  };
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const say = (k: string, p?: Record<string, string | number>) =>
      translate(lang, k, p);
    const text = partsAbove(rest, say);
    t.ok(
      ['1C26TAA', 'PINV-1001', 'PINV-1002'].every((x) => text.includes(x)) &&
        /1\D100\D000/.test(text),
      `${lang}: ${text}`
    );
    t.notOk(/\{|partOfInvoice/.test(text), `${lang}: no gap`);
    const coming = toComeAbove(rest, say);
    t.ok(coming.includes('Ghế Mẫu (6)') && coming.includes('3389'), coming);
    t.notOk(/\{|partOfInvoice/.test(coming), `${lang}: no gap`);
    t.notEqual(say(partsTitle(rest)), say(partsTitle(part)), lang);
    t.notEqual(say(partsTitle(rest)), partsTitle(rest), lang);
  }
  t.end();
});
