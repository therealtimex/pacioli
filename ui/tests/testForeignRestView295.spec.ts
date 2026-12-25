/**
 * Issue 295: the approval page says it when a return in another currency also
 * takes what rounding left of its invoice. Made-up names.
 */
import test from 'tape';
import { documentView } from '../src/lib/view';
import en from '../src/locales/en';
import pl from '../src/locales/pl';
import vi from '../src/locales/vi';

const fields = (extra: Record<string, unknown>) =>
  documentView(
    {
      schemaName: 'SalesInvoice',
      name: 'CN-3',
      party: 'A Customer',
      date: '2026-03-05',
      isReturn: true,
      returnAgainst: 'INV-1',
      currency: 'EUR',
      exchangeRate: '1.1115',
      grandTotal: '-10.00',
      baseGrandTotal: '-11.11',
      ...extra,
    } as never,
    'USD'
  ).fields;

test('a return that takes some says how much', (t) => {
  const with295 = fields({
    foreignRest: { largest: '0.01', lines: { 0: '0.01' }, taxes: {} },
  });
  const keys = with295.map(([k]) => k);
  t.equal(
    keys.indexOf('field.foreignRest'),
    keys.indexOf('field.baseGrandTotal') + 1,
    'right after the total in the company currency'
  );
  t.deepEqual(
    with295.find(([k]) => k === 'field.foreignRest'),
    ['field.foreignRest', '0.01'],
    'the most that anything differs by'
  );
  t.notOk(
    fields({}).some(([k]) => k === 'field.foreignRest'),
    'one that takes none says nothing'
  );
  for (const words of [en, vi, pl]) {
    // An invoice's first and only return can take some too.
    const text = JSON.stringify(words);
    t.notOk(
      /"doc\.foreignRest":"[^"]*(earlier return|lần trả hàng trước|wcześniejszych)/.test(
        text
      ),
      'it speaks of no earlier return'
    );
    t.ok(/"field\.foreignRest":"[^"]+"/.test(text), 'a label');
    for (const part of ['{currency}', '{invoice}', '{amount}'])
      t.ok(
        text.match(/"doc\.foreignRest":"([^"]+)"/)?.[1].includes(part),
        `the sentence has ${part}`
      );
  }
  t.end();
});
