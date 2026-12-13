/** Synthetic, balanced purchase used by the InvoiceNow approval gallery states. */
import type { SampleSnapshot } from './documentPage';
export const INVOICE_NOW_PURCHASE: SampleSnapshot = {
  schemaName: 'PurchaseInvoice',
  name: 'PINV-SAMPLE-1',
  party: 'Synthetic Supplier',
  account: 'Creditors',
  currency: 'SGD',
  date: '2026-03-10',
  netTotal: '100.00',
  grandTotal: '100.00',
  baseGrandTotal: '100.00',
  items: [
    {
      item: 'Synthetic service',
      account: 'Legal and Professional Fees',
      quantity: 1,
      rate: '100.00',
      amount: '100.00',
    },
  ],
  taxes: [],
};
