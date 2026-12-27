/**
 * Sweep 12-19, item 17 (PUX SG9b S4-3): a line's ITEM_DEFAULT_TAX refusal
 * (agent-tools/tests/testSweepWords1219 pins the code and its facts) reads
 * in the page's words in en, vi and pl, naming the item and the template.
 */
import test from 'tape';
import { lineRefusalWords } from '../src/lib/draftForm';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';

test('ITEM_DEFAULT_TAX: the page’s words, the item and the template named', (t) => {
  const w = lineRefusalWords({
    code: 'ITEM_DEFAULT_TAX',
    facts: { item: 'Sweep Widget', tax: 'GST-18' },
  });
  t.deepEqual(w, {
    key: 'draft.lineRefusal.itemDefaultTax',
    params: { item: 'Sweep Widget', tax: 'GST-18' },
  });
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const s = translate(lang, w!.key, w!.params);
    t.ok(
      s.includes('Sweep Widget') &&
        s.includes('GST-18') &&
        !/[{}]|pass tax/.test(s),
      `${lang}: ${s}`
    );
  }
  t.equal(
    lineRefusalWords({ code: 'ITEM_DEFAULT_TAX', facts: { item: 'X' } }),
    null,
    'without the template: the agent’s message stays'
  );
  t.end();
});

test('ITEM_DEFAULT_TAX_EXEMPT: the customer too, and no 0% (issue 407)', (t) => {
  const facts = { item: 'Repair', tax: 'FL 6%', customer: 'Buyer' };
  const code = 'ITEM_DEFAULT_TAX_EXEMPT';
  const w = lineRefusalWords({ code, facts });
  t.deepEqual(w, {
    key: 'draft.lineRefusal.itemDefaultTaxExempt',
    params: facts,
  });
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const s = translate(lang, w!.key, w!.params);
    t.ok(
      [...Object.values(facts), ' 0%'].every((x) => s.includes(x)) &&
        !/[{}]|pass tax/.test(s),
      `${lang}: ${s}`
    );
  }
  t.end();
});
