/**
 * Issue 238: the supplier's bill number in the pages.
 *
 * - The New purchase invoice form sends `supplierReference` only when given
 *   (trimmed), and a sale never sends it.
 * - The approval page's document facts show it on a purchase invoice when
 *   it was signed, and no row when it wasn't.
 * - Its words exist in en, vi and pl.
 *
 * Synthetic values only (rule 9).
 */
import test from 'tape';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import {
  invoiceBody,
  newInvoiceForm,
  supplierReferenceShown,
} from '../src/lib/draftForm';
import { documentView } from '../src/lib/view';
import type { Snapshot } from '../src/lib/view';

const line = { item: 'BN Service', quantity: '1', rate: '10', tax: '' };

test('the form sends the bill number on a purchase only, when given, trimmed', (t) => {
  const form = {
    ...newInvoiceForm('2026-03-02'),
    party: 'BN Supplier',
    items: [{ ...newInvoiceForm('x').items[0], ...line }],
  };
  t.equal(newInvoiceForm('2026-03-02').supplierReference, '', 'empty at first');
  const body = (f: typeof form, side: 'sales' | 'purchase') =>
    invoiceBody(f, side, 'Lan', 'inv-key-0238', 2) as Record<string, unknown>;
  t.equal(
    body({ ...form, supplierReference: '  INV-00457 ' }, 'purchase')
      .supplierReference,
    'INV-00457',
    'a purchase: sent, trimmed'
  );
  t.notOk(
    'supplierReference' in
      body({ ...form, supplierReference: '  ' }, 'purchase'),
    'blank: not sent'
  );
  t.notOk(
    'supplierReference' in body({ ...form, supplierReference: 'X-1' }, 'sales'),
    'a sale: never sent'
  );
  t.end();
});

test('the form shows the field on a purchase, outside Vietnam, once the country is known (lead Q3)', (t) => {
  t.deepEqual(
    [
      supplierReferenceShown('purchase', 'United States'),
      supplierReferenceShown('purchase', 'Singapore'),
      supplierReferenceShown('purchase', 'Vietnam'),
      supplierReferenceShown('sales', 'United States'),
      supplierReferenceShown('purchase', null),
    ],
    [true, true, false, false, false],
    'US and Singapore purchases: shown; Vietnam, a sale, no country: not'
  );
  t.end();
});

test('the approval page shows the signed number on a purchase invoice; no row without one', (t) => {
  const snap = (extra: Record<string, unknown>) =>
    ({
      schemaName: 'PurchaseInvoice',
      name: 'PINV-1001',
      date: '2026-03-02',
      party: 'BN Supplier',
      currency: 'USD',
      items: [],
      ...extra,
    } as unknown as Snapshot);
  const row = (s: Snapshot) =>
    documentView(s, 'USD').fields.find(
      ([k]) => k === 'field.supplierReference'
    ) ?? null;
  t.deepEqual(
    row(snap({ supplierReference: 'INV-00457' })),
    ['field.supplierReference', 'INV-00457'],
    'set: the row, as signed'
  );
  t.equal(row(snap({})), null, 'not signed: no row');
  t.end();
});

test('the words, in en, vi and pl', (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[])
    for (const key of [
      'draft.supplierReference',
      'draft.supplierReferenceHelp',
      'field.supplierReference',
    ])
      t.notEqual(translate(lang, key), key, `${lang} ${key}`);
  t.equal(
    translate('en', 'field.supplierReference'),
    'Supplier’s bill number',
    'en: the label'
  );
  t.end();
});
