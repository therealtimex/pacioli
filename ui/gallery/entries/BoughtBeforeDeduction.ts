import { h } from 'vue';
import BoughtBeforeDeduction from '../../src/components/BoughtBeforeDeduction.vue';
import type { BoughtBeforeDeduction as Bought } from '../../src/lib/vatReturn';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

/** Issue 450: agent-tools/boughtBeforeDeduction.ts. Made-up documents. */
const bills = (count: number, party = 'Nội thất An Bình') => ({
  count,
  vat: `${count * 1000000}.00`,
  net: `${count * 10000000}.00`,
  currency: 'VND',
  sales: Array.from({ length: count }, (_, i) => ({
    name: `PINV-${1041 + i}`,
    party,
    invoiceDate: '2026-10-05',
    delivered: '2026-09-28',
    vat: '1000000.00',
    net: '10000000.00',
  })),
});
const show = (bought: Partial<Bought>) =>
  h(BoughtBeforeDeduction, {
    bought: { since: '2026-10-01', message: '', ...bought },
  });
const ALL: Partial<Bought> = {
  here: bills(2),
  maybe: {
    count: 5,
    vat: '820000.00',
    currency: 'VND',
    bills: Array.from({ length: 5 }, (_, i) => ({
      name: `PINV-${1051 + i}`,
      party: 'Điện lực Mẫu',
      invoiceDate: '2026-10-09',
      vat: '164000.00',
    })),
  },
};

export default defineEntry({
  id: 'bought-before-deduction',
  title: 'Bought before the change to the deduction method',
  group: 'Statements',
  source: 'BoughtBeforeDeduction.vue',
  about:
    'Above the figures of Vietnam’s VAT return (issue 450): bills dated after the company began to deduct VAT, for goods that came before it. Quiet on later returns, and for bills whose day of delivery the books don’t say. In no figure.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Two bills, and five without a day',
      render: () => show(ALL),
    },
    {
      id: 'default-vi',
      kind: 'other',
      label: 'The same, in Vietnamese',
      render: () => as({ ...SIGNED_IN.vnOwner, lang: 'vi' }, () => show(ALL)),
    },
    {
      id: 'still',
      kind: 'other',
      label: 'A later return: [22] can have the VAT',
      render: () => show({ still: bills(1) }),
    },
    {
      id: 'many',
      kind: 'other',
      label: 'Twenty-four bills: three are named',
      render: () => show({ here: bills(24) }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Show all bills has the focus',
      render: () => show({ here: bills(24) }),
      focus: '[data-test="vat-return-bought-here-toggle"]',
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Long numbers, and a supplier with a long, unbroken name',
      render: () => {
        const x = bills(4, LONG_WORD);
        x.sales.forEach((s, i) => (s.name = `PINV-2026-10-0010${41 + i}`));
        return show({ here: x });
      },
    },
  ],
  notApplicable: {
    disabled: 'Nothing here is disabled.',
    loading: 'Shown once the page has read its figures.',
    error: 'The page says its own errors.',
  },
});
