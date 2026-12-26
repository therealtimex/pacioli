import { h } from 'vue';
import RevenueTaxCard from '../../src/components/RevenueTaxCard.vue';
import type { RevenueTaxSpan } from '../../src/lib/revenueTax';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';
import { REVENUE_TAX_GROUPS, REVENUE_TAX_Q4 } from '../sample/revenueTax';

const card = (span: RevenueTaxSpan, several = false) =>
  h(RevenueTaxCard, { span, several });
const Q4 = REVENUE_TAX_Q4.spans[0];
const [, CIT_ONLY, NEITHER] = REVENUE_TAX_GROUPS.spans;

export default defineEntry({
  id: 'revenue-tax-card',
  title: 'Tax on revenue, by kind of business',
  group: 'Statements',
  source: 'RevenueTaxCard.vue',
  about:
    'A micro-enterprise’s VAT and corporate income tax on its revenue while one tax group is in force (issue 116), a preview. The result first with what it leaves out, then what only the owner can know, never in a fold. One row per kind of business with its lines and rates; revenue with no kind yet is listed with its amount and no tax. A tax that isn’t on revenue in the group has no column.',
  notApplicable: {
    focus: 'One fold; its focus ring is the browser’s.',
    disabled: 'Read-only: nothing to turn off.',
    loading: 'The page’s StateBlock shows it.',
    error: 'The page’s StateBlock shows it.',
  },
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Group 1: every kind, agents with no VAT figure, some to sort',
      render: () => card(Q4),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long business line with an unbroken word, a large amount',
      render: () =>
        card({
          ...Q4,
          tax: {
            ...Q4.tax!,
            kinds: Q4.tax!.kinds.slice(0, 2).map((k) => ({
              ...k,
              businessLines: [...k.businessLines, `Sửa chữa ${LONG_WORD}`],
              revenue: '987654321098.00',
            })),
          },
        }),
    },
    {
      id: 'spread',
      kind: 'other',
      label: 'A month of income paid ahead, whose VAT was on its invoice',
      render: () =>
        card({
          ...Q4,
          tax: {
            ...Q4.tax!,
            toSort: [
              {
                line: null,
                year: null,
                revenue: '1000000.00',
                spread: {
                  entry: 'JV-1001',
                  documents: [
                    { schemaName: 'JournalEntry', name: 'JV-1001' },
                    { schemaName: 'SalesInvoice', name: 'SINV-1001' },
                  ],
                  words: [
                    {
                      en: "Since 2027-10-01 this company pays VAT as a percentage of revenue. This month's 1,000,000 was on invoice SINV-1001, with its VAT, before that. It shouldn't be in the VAT again. Ask your accountant before you file.",
                      vi: 'Từ ngày 01/10/2027, công ty nộp thuế GTGT theo tỷ lệ % trên doanh thu. Khoản 1.000.000 của tháng này đã nằm trên hóa đơn SINV-1001 trước ngày đó và đã tính thuế GTGT, nên không tính thuế GTGT lần nữa. Hãy hỏi kế toán trước khi nộp tờ khai.',
                      pl: 'Od 01.10.2027 ta firma płaci VAT jako procent przychodu. Kwota 1 000 000 za ten miesiąc była wcześniej w fakturze SINV-1001, razem z VAT. Nie powinna być objęta VAT ponownie. Zapytaj księgowego przed złożeniem deklaracji.',
                    },
                  ],
                },
              },
            ],
          },
        }),
    },
    {
      id: 'empty',
      kind: 'other',
      label: 'No revenue in these days',
      render: () =>
        card({
          ...Q4,
          tax: {
            ...Q4.tax!,
            kinds: [],
            toSort: [],
            totals: {
              revenue: '0.00',
              vat: '0.00',
              cit: '0.00',
              vatComplete: true,
              citComplete: true,
            },
          },
        }),
    },
    {
      id: 'cit-only',
      kind: 'other',
      label:
        'Group 3 for part of the quarter: CIT only, financial income beside it, a return to sort by its sale’s year',
      render: () => card(CIT_ONLY, true),
    },
    {
      id: 'neither',
      kind: 'other',
      label: 'Group 4: neither tax is on revenue, in words',
      render: () => card(NEITHER, true),
    },
  ],
});
