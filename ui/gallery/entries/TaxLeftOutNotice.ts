import { h } from 'vue';
import type { VNodeChild } from 'vue';
import TaxLeftOutNotice from '../../src/components/TaxLeftOutNotice.vue';
import type { TaxLeftOut } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

/** A made-up customer and made-up goods. */
const line = (n: number, item = 'Bolts') => ({
  ...{ line: n, item },
  tax: 'Florida sales tax 6%',
});
const NOTE: TaxLeftOut = {
  customer: 'Example Buyer',
  certificate: 'Resale certificate 12-3456, Florida',
  lines: [line(1)],
};
const BARE: TaxLeftOut = { ...NOTE, certificate: null };
const shown =
  (notes: TaxLeftOut[], more: { decided?: boolean; lang?: 'vi' } = {}) =>
  (): VNodeChild =>
    as({ ...SIGNED_IN.vnOwner, lang: more.lang }, () =>
      h(TaxLeftOutNotice, { notes, decided: more.decided })
    );

export default defineEntry({
  id: 'tax-left-out-notice',
  title: 'Approvals: an exempt sale without the usual sales tax',
  group: 'Document',
  source: 'TaxLeftOutNotice.vue',
  about:
    'United States (issue 407): a customer is marked as exempt from sales tax, and lines of the sale have no tax though their item usually has one. The page names the lines and the tax, and what a person has to check, as only a person can approve it. After the decision only the facts stay.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'One line, with a certificate',
      render: shown([NOTE]),
    },
    {
      id: 'bare',
      kind: 'other',
      label: 'No certificate recorded',
      render: shown([BARE]),
    },
    {
      id: 'many',
      kind: 'other',
      label: 'More than five lines',
      render: shown([
        { ...NOTE, lines: [1, 2, 3, 5, 6, 8, 9].map((n) => line(n)) },
      ]),
    },
    {
      id: 'batch',
      kind: 'other',
      label: 'A batch: two of its sales, one without a certificate',
      render: shown([
        { ...NOTE, schemaName: 'SalesInvoice', name: 'SINV-1021' },
        {
          ...{ ...BARE, customer: 'Example School', lines: [line(1), line(2)] },
          ...{ schemaName: 'SalesInvoice', name: 'SINV-1024' },
        },
      ]),
    },
    {
      id: 'decided',
      kind: 'other',
      label: 'After the decision',
      render: shown([NOTE], { decided: true }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'An item with one unbroken word',
      render: shown([{ ...NOTE, lines: [line(1, LONG_WORD)] }]),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      alone: true,
      render: shown([NOTE], { lang: 'vi' }),
    },
  ],
  notApplicable: {
    focus: 'Words and links only: the decision is the page’s.',
    disabled: 'Words only.',
    loading: 'Shown with the approval or batch, never on its own.',
    error: 'It is itself the notice; the page shows its own errors.',
  },
});
