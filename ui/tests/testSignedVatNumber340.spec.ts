/**
 * Issue 340: the approval page shows the VAT invoice's series and number, as
 * signed, on a bill and on a sale, and no row without them. In en, vi and pl.
 * Synthetic values only (rule 9).
 */
import test from 'tape';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import { documentView } from '../src/lib/view';
import type { Snapshot } from '../src/lib/view';

const rows = (schemaName: string, extra: Record<string, unknown>) =>
  documentView(
    {
      schemaName,
      name: 'INV-1001',
      date: '2026-07-03',
      party: 'Công ty Mẫu',
      currency: 'VND',
      items: [],
      ...extra,
    } as unknown as Snapshot,
    'VND'
  ).fields.filter(([k]) => /^field\.invoice(Series|Number)$/.test(k));

test('the approval page: both rows as signed; none without them', (t) => {
  for (const s of ['PurchaseInvoice', 'SalesInvoice']) {
    t.deepEqual(
      rows(s, { invoiceSeries: '1C26TAA', invoiceNumber: '340' }),
      [
        ['field.invoiceSeries', '1C26TAA'],
        ['field.invoiceNumber', '340'],
      ],
      `${s}: both`
    );
    t.deepEqual(rows(s, {}), [], `${s}: none`);
  }
  t.end();
});

test('the words, in en, vi and pl', (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[])
    for (const key of ['field.invoiceSeries', 'field.invoiceNumber'])
      t.notEqual(translate(lang, key), key, `${lang} ${key}`);
  t.end();
});
