import { h } from 'vue';
import KeptVatNotice from '../../src/components/KeptVatNotice.vue';
import type { KeptVat } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

/** As agent-tools/keptVatNote.ts words them. */
const fills: KeptVat = {
  bills: ['PINV-1001'],
  documents: [{ schemaName: 'Shipment', name: 'SHPM-1001' }],
  amount: '40000',
  unknown: false,
  words: {
    en: 'Bill PINV-1001 was cancelled, but SHPM-1001 kept its VAT in their cost. That left the goods in stock 40,000 đồng too low. This bill puts that amount back on them, not in the cost of sales again.',
    vi: 'Hóa đơn PINV-1001 đã bị hủy, nhưng SHPM-1001 vẫn giữ thuế GTGT của hóa đơn đó trong giá vốn. Vì vậy giá trị hàng còn lại bị ghi thiếu 40.000 đồng. Hóa đơn này ghi bù số đó vào hàng tồn kho, không tính lại vào giá vốn hàng bán.',
    pl: 'Faktura PINV-1001 została anulowana, ale jej VAT pozostał w koszcie dokumentów: SHPM-1001. Dlatego wartość towaru w magazynie jest za niska o 40 000 đồng. Ta faktura dodaje tę kwotę do zapasów, a nie ponownie do kosztu sprzedaży.',
  },
};
const names = [2, 3, 4, 5, 6, 7, 8].map((n) => `SHPM-100${n}`);
const cantTell: KeptVat = {
  bills: ['PINV-1002'],
  documents: names.map((name) => ({ schemaName: 'Shipment', name })),
  amount: null,
  unknown: true,
  words: {
    en: `Bill PINV-1002 was cancelled, but ${names
      .slice(0, 5)
      .join(
        ', '
      )}, … kept its VAT in their cost. Pacioli can't work out how much of it is missing from the goods in stock. So this bill can count part of the VAT in the cost of sales twice. Ask your accountant before you approve it.`,
    vi: 'vi',
    pl: 'pl',
  },
};
const note = (notes: KeptVat[], lang: 'en' | 'vi' = 'en') =>
  as({ ...SIGNED_IN.vnOwner, lang }, () => h(KeptVatNotice, { notes }));

export default defineEntry({
  id: 'kept-vat-notice',
  title: 'VAT of a cancelled bill',
  group: 'Document',
  source: 'KeptVatNotice.vue',
  about:
    'A supplier’s bill entered again after a sale kept the VAT of the cancelled one (issue 330): what this bill puts back on the goods in stock, or that Pacioli can’t work it out. On its approval and its own page; in a batch once per bill. Display only: the person can still approve.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'The amount goes back on the goods',
      render: () => note([fills]),
    },
    {
      id: 'batch',
      kind: 'other',
      label: 'A batch: two bills, one that can’t be worked out',
      render: () =>
        note([
          { ...fills, schemaName: 'PurchaseInvoice', name: 'PINV-1007' },
          { ...cantTell, schemaName: 'PurchaseInvoice', name: 'PINV-1008' },
        ]),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      render: () => note([fills], 'vi'),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Seven documents: five in the words, the rest behind “and 2 more”',
      render: () => note([cantTell]),
    },
  ],
  notApplicable: {
    focus: 'Its links take focus as every document link does.',
    disabled: '“And 2 more” always works.',
    loading: 'Shown with the page’s data, never on its own.',
    error: 'It reads what the page already has; the page shows its errors.',
  },
});
