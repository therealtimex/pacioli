/** Issue 353: Month end's list as the server gives it; figures made up. */
import type { HeldTaxWrong, HeldTaxWrongList } from '../../src/lib/periodClose';

const HELD_OUT = '3388 - Phải trả, phải nộp khác';
const VAT_OUT = '33311 - Thuế GTGT đầu ra';
export const HELD_TOO_LITTLE: HeldTaxWrong = {
  kind: 'paid',
  schemaName: 'SalesInvoice',
  name: 'SINV-1004',
  held: HELD_OUT,
  account: VAT_OUT,
  moved: '0',
  right: '1000000',
  amount: '1000000',
  debit: HELD_OUT,
  credit: VAT_OUT,
  settledBy: [{ schemaName: 'Payment', name: 'PAY-1003', date: '2026-08-20' }],
};
export const HELD_TOO_MUCH: HeldTaxWrong = {
  kind: 'paid',
  schemaName: 'PurchaseInvoice',
  name: 'PINV-1007',
  held: '1388 - Phải thu khác',
  account: '1331 - Thuế GTGT được khấu trừ của hàng hóa, dịch vụ',
  moved: '1666667',
  right: '1000000',
  amount: '666667',
  debit: '1388 - Phải thu khác',
  credit: '1331 - Thuế GTGT được khấu trừ của hàng hóa, dịch vụ',
  settledBy: [{ schemaName: 'Payment', name: 'PAY-1006', date: '2026-08-24' }],
};
export const HELD_WRONG: HeldTaxWrongList = {
  count: 2,
  invoices: [HELD_TOO_LITTLE, HELD_TOO_MUCH],
  totals: [],
  isVat: true,
};

/** Issue 420: India, books from Frappe Books, with all three kinds. */
const INDIA = { schemaName: 'SalesInvoice', held: 'CGST', account: 'IGST' };
const by = (name: string) => [
  { schemaName: 'Payment', name, date: '2026-11-05' },
];
const paid = (name: string, payment: string): HeldTaxWrong => ({
  ...INDIA,
  kind: 'paid',
  name,
  moved: '20.35',
  right: '11.67',
  amount: '8.68',
  debit: 'IGST',
  credit: 'CGST',
  settledBy: by(payment),
});
export const HELD_THREE_KINDS: HeldTaxWrongList = {
  count: 5,
  invoices: [
    paid('SINV-1016', 'PAY-1031'),
    paid('SINV-1021', 'PAY-1032'),
    {
      ...INDIA,
      kind: 'open',
      name: 'SINV-1009',
      moved: '23.34',
      right: '11.67',
      amount: '11.67',
      settledBy: by('PAY-1010'),
    },
    { ...INDIA, kind: 'unknown', name: 'SINV-1018', settledBy: by('PAY-1019') },
    {
      ...INDIA,
      kind: 'unknown',
      name: 'SINV-1011',
      hasNote: true,
      settledBy: by('PAY-1012'),
    },
  ],
  totals: [
    { held: 'CGST', account: 'IGST', tooMuch: true, amount: '17.36', count: 2 },
  ],
  isVat: false,
};

/** Twenty of them, each with India's two taxes, beside the other kinds. */
export const HELD_MANY: HeldTaxWrongList = {
  count: 23,
  invoices: [
    ...Array.from({ length: 20 }, (_, i) => `SINV-${1101 + i}`).flatMap(
      (name, i) => [
        paid(name, `PAY-${1201 + i}`),
        { ...paid(name, `PAY-${1201 + i}`), held: 'SGST', credit: 'SGST' },
      ]
    ),
    ...HELD_THREE_KINDS.invoices
      .filter(({ kind }) => kind !== 'paid')
      .flatMap((x) => [x, { ...x, held: 'SGST' }]),
  ],
  totals: ['CGST', 'SGST'].map((held) => ({
    ...{ held, account: 'IGST', tooMuch: true, amount: '173.60', count: 20 },
  })),
  isVat: false,
};
