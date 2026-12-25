import { h } from 'vue';
import ContractorVatNotice from '../../src/components/ContractorVatNotice.vue';
import type { ContractorVat } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

/** As agent-tools/contractorVatNote.ts words them. */
const withheld: ContractorVat = {
  party: 'Alpha Consulting',
  mayCharge: false,
  isReturn: false,
  lines: [{ line: 1, tax: 'VAT-10-IN' }],
  words: {
    en: 'Alpha Consulting is a foreign contractor whose tax you withhold, so their invoice normally carries no Vietnamese VAT. With a VAT template (VAT-10-IN), this bill can make you owe them VAT that they didn’t charge, and that VAT can’t be deducted. Take the tax off. Only if they gave you a Vietnamese VAT invoice, leave it, and have that invoice’s series and number entered on this bill.',
    vi: 'Alpha Consulting là nhà thầu nước ngoài mà bạn giữ lại và nộp thay thuế, nên thông thường hóa đơn của họ không có thuế GTGT của Việt Nam. Vì có mẫu thuế GTGT (VAT-10-IN), hóa đơn này có thể làm bạn nợ họ cả số thuế GTGT mà họ không tính, và số thuế đó không được khấu trừ. Hãy bỏ mẫu thuế. Chỉ khi họ đã giao cho bạn hóa đơn GTGT của Việt Nam thì mới giữ nguyên, và nhập ký hiệu và số của hóa đơn đó vào đây.',
    pl: 'pl',
  },
};
const invoiced: ContractorVat = {
  ...withheld,
  vatInvoice: { series: '1C26TAA', number: '100' },
  words: {
    en: 'This bill has the series and number of a Vietnamese VAT invoice (1C26TAA 100), but you withhold the VAT of Alpha Consulting, a foreign contractor. For one bill only one can be right: they charge the VAT, or you withhold it. Leave the tax (VAT-10-IN) as the invoice shows it, and ask your accountant before you approve or pay the bill.',
    vi: 'Hóa đơn này có ký hiệu và số của một hóa đơn GTGT của Việt Nam (1C26TAA 100), nhưng bạn đang giữ lại và nộp thay thuế GTGT cho Alpha Consulting, một nhà thầu nước ngoài. Với một hóa đơn chỉ có thể đúng một trong hai: họ tính thuế GTGT, hoặc bạn giữ lại và nộp thay. Hãy để thuế (VAT-10-IN) như trên hóa đơn, và hỏi kế toán trước khi duyệt hoặc thanh toán.',
    pl: 'pl',
  },
};
const mayCharge: ContractorVat = {
  party: 'Beta Engineering',
  mayCharge: true,
  isReturn: false,
  lines: [{ line: 1, tax: 'VAT-10-IN' }],
  words: {
    en: 'Beta Engineering is a foreign contractor for whom you withhold no VAT, but this bill has a VAT template (VAT-10-IN). The VAT can be deducted only if they gave you a Vietnamese VAT invoice. Check the invoice before you approve the bill.',
    vi: 'vi',
    pl: 'pl',
  },
};
const note = (notes: ContractorVat[], lang: 'en' | 'vi' = 'en') =>
  as({ ...SIGNED_IN.vnOwner, lang }, () => h(ContractorVatNotice, { notes }));

export default defineEntry({
  id: 'contractor-vat-notice',
  title: 'VAT on a foreign contractor’s bill',
  group: 'Document',
  source: 'ContractorVatNotice.vue',
  about:
    'A bill draft with a VAT template from a supplier marked as a foreign contractor (issue 298). On its approval and its own page; in a batch once per bill. Display only: the person can still approve.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'The company withholds their tax',
      render: () => note([withheld]),
    },
    {
      id: 'vat-invoice',
      kind: 'other',
      label: 'The bill has a Vietnamese VAT invoice’s series and number',
      render: () => note([invoiced]),
    },
    {
      id: 'batch',
      kind: 'other',
      label: 'A batch: two bills, one from a contractor with no VAT withheld',
      render: () =>
        note([
          { ...withheld, schemaName: 'PurchaseInvoice', name: 'PINV-1007' },
          { ...mayCharge, schemaName: 'PurchaseInvoice', name: 'PINV-1008' },
        ]),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      render: () => note([withheld, invoiced], 'vi'),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long name and four templates',
      render: () =>
        note([
          {
            ...withheld,
            words: {
              ...withheld.words,
              en: withheld.words.en
                .replace(
                  'Alpha Consulting',
                  'Alpha International Engineering Consulting and Project Management Services (Asia Pacific) Pte Ltd'
                )
                .replace(
                  'VAT-10-IN',
                  'VAT-10-IN, VAT-8-IN, VAT-5-IN, VAT-10-IN-TSCD'
                ),
            },
          },
        ]),
    },
  ],
  notApplicable: {
    focus: 'Its links take focus as every document link does.',
    disabled: 'It has nothing to press.',
    loading: 'Shown with the page’s data, never on its own.',
    error: 'It reads what the page already has; the page shows its errors.',
  },
});
