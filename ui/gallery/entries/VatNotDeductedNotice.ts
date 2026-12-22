import { h } from 'vue';
import VatNotDeductedNotice from '../../src/components/VatNotDeductedNotice.vue';
import type { VatNotDeducted } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

/** Issue 287: agent-tools/vatNotDeducted.ts. Made-up documents. */
const NOTE: VatNotDeducted = {
  who: 'micro',
  group: 2,
  amount: '1200000.00',
  incomeTax: true,
  template: null,
};
const show =
  (
    count = 1,
    context: 'approval' | 'batch' | 'draft' = 'approval',
    more: Partial<VatNotDeducted> = {},
    lang?: 'vi' | 'pl',
    status = 'pending'
  ) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang }, () =>
      h(VatNotDeductedNotice, {
        notes: Array.from({ length: count }, (_, i) => ({
          ...NOTE,
          ...more,
          schemaName: 'JournalEntry',
          name: `JV-${1042 + i}`,
        })),
        currency: 'VND',
        context,
        status,
      })
    );

export default defineEntry({
  id: 'vat-not-deducted-notice',
  title: 'Approval: an entry with VAT this company can’t deduct',
  group: 'Document',
  source: 'VatNotDeductedNotice.vue',
  about:
    'On a journal entry draft, its approval and its batch, in Vietnam: it puts VAT on account 133, though a micro-enterprise paying VAT on revenue, a household business or a landlord can’t deduct it (issue 287). It says what that changes and the way out. A batch has one notice. It is for the reader only: the person can still approve. A purchase invoice has the notice “VAT in the cost”.',
  states: [
    { id: 'default', kind: 'default', label: 'Tax group 2', render: show() },
    {
      id: 'approved',
      kind: 'other',
      label: 'Approved already, not posted',
      render: show(1, 'approval', {}, undefined, 'approved'),
    },
    {
      id: 'draft',
      kind: 'other',
      label: 'On the draft’s own page, from a recurring template',
      render: show(1, 'draft', { template: 'Tiền thuê văn phòng' }),
    },
    {
      id: 'batch',
      kind: 'other',
      label: 'A batch of three',
      render: show(3, 'batch'),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'Vietnamese',
      render: show(1, 'approval', {}, 'vi'),
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'Polish',
      render: show(1, 'approval', {}, 'pl'),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A batch of thirty: ten, then all',
      render: show(30, 'batch'),
    },
  ],
  notApplicable: {
    focus: 'Its links and its button have the app’s own focus ring.',
    disabled: 'Nothing in it can be used.',
    loading: 'It comes with the approval, never on its own.',
    error: 'It comes with the approval, never on its own.',
  },
});
