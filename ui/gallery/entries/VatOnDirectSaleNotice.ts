import { h } from 'vue';
import VatOnDirectSaleNotice from '../../src/components/VatOnDirectSaleNotice.vue';
import type { VatOnDirectSale } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

/** Issue 321: agent-tools/vatOnDirectSale.ts. Made-up documents. */
const NOTE: VatOnDirectSale = {
  who: 'direct',
  amount: '100000.00',
  issued: null,
  date: '2026-08-05',
  ask: null,
  since: null,
  till: null,
  template: null,
  items: [{ item: 'Cốc', group: null, priceLists: [], pricingRules: [] }],
};
const show =
  (
    notes: Partial<VatOnDirectSale>[] = [{}],
    context: 'approval' | 'batch' | 'draft' = 'approval',
    lang?: 'vi' | 'pl'
  ) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang }, () =>
      h(VatOnDirectSaleNotice, {
        notes: notes.map((n, i) => ({
          ...NOTE,
          ...n,
          schemaName: 'SalesInvoice',
          name: `SINV-${1042 + i}`,
        })),
        currency: 'VND',
        context,
        status: 'pending',
      })
    );
const many = (count: number, more: Partial<VatOnDirectSale> = {}) =>
  Array.from({ length: count }, () => more);

export default defineEntry({
  id: 'vat-on-direct-sale-notice',
  title: 'Approval: VAT added to a sale, though it is paid on revenue',
  group: 'Document',
  source: 'VatOnDirectSaleNotice.vue',
  about:
    'On a sales invoice draft, its approval and its batch, in Vietnam: it adds VAT, though a company on the direct method, a micro-enterprise in tax group 1 or 2, a household business or a landlord pays VAT as a percentage of revenue (issue 321). Three ways out: ask the accountant when the customer has a VAT invoice, approve a counted till session, else enter the sale again. Around a change of how VAT is paid, the day of delivery decides: it is asked for when it isn’t known, and where the law doesn’t say, only the accountant is named. It is for the reader only: the person can still approve.',
  states: [
    { id: 'default', kind: 'default', label: 'A sale', render: show() },
    {
      id: 'issued',
      kind: 'other',
      label: 'The customer has a VAT invoice',
      render: show([{ issued: '00000123' }]),
    },
    {
      id: 'draft',
      kind: 'other',
      label: 'On the draft’s own page, from a recurring template',
      render: show([{ who: 'micro', template: 'Phí thuê bao' }], 'draft'),
    },
    {
      id: 'till',
      kind: 'other',
      label: 'A till session of three sales',
      render: show(many(3, { till: 'TILL-1001' }), 'batch'),
    },
    {
      id: 'mixed',
      kind: 'other',
      label: 'A batch: one again, one with an invoice',
      render: show([{}, { issued: '00000124' }], 'batch'),
    },
    {
      id: 'since',
      kind: 'other',
      label: 'In the year after the change, the day of delivery not known',
      render: show([{ since: { day: '2026-08-01', taxpayer: false } }]),
    },
    {
      id: 'ask',
      kind: 'other',
      label: 'Only the accountant can say which VAT it has',
      render: show([{ ask: 'askMethod', date: '2026-07-30', items: [] }]),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'Vietnamese, a household',
      render: show([{ who: 'household' }], 'approval', 'vi'),
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'Polish',
      render: show([{}], 'approval', 'pl'),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A batch of thirty: ten, then all',
      render: show(many(30), 'batch'),
    },
  ],
  notApplicable: {
    focus: 'Its links and its button have the app’s own focus ring.',
    disabled: 'Nothing in it can be used.',
    loading: 'It comes with the approval, never on its own.',
    error: 'It comes with the approval, never on its own.',
  },
});
