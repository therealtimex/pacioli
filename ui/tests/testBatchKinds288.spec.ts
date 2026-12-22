/**
 * Issue 288: a batch's summary names credit and debit notes as its list does.
 * Synthetic data.
 */
import test from 'tape';
import { batchKinds } from '../src/lib/docTypes';
import { translate } from '../src/lib/i18n';

test('issue 288: what a batch holds, in words', (t) => {
  const said = (
    lang: 'en' | 'vi' | 'pl',
    summary: Parameters<typeof batchKinds>[1]
  ) => batchKinds((key) => translate(lang, key), summary);
  const mixed = {
    bySchema: { SalesInvoice: 5, PurchaseInvoice: 1, Payment: 2 },
    returns: { SalesInvoice: 3, PurchaseInvoice: 1 },
  };
  t.equal(
    said('en', mixed),
    'Sales invoice × 2, Credit note × 3, Debit note × 1, Payment × 2'
  );
  const only = { bySchema: { SalesInvoice: 3 }, returns: { SalesInvoice: 3 } };
  t.equal(said('en', only), 'Credit note × 3');
  t.equal(said('vi', only), 'Chứng từ hàng bán trả lại × 3');
  t.equal(said('pl', only), 'Faktura korygująca sprzedaży × 3');
  t.equal(
    said('en', { bySchema: { SalesInvoice: 2 } }),
    'Sales invoice × 2',
    'none returned, or a server that doesn’t say'
  );
  t.equal(said('en', undefined), '', 'still loading');
  t.end();
});
