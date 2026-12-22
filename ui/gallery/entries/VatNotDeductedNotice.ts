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
  way: 'change',
  goods: false,
  receipts: [],
  template: null,
};
const show =
  (
    more: Partial<VatNotDeducted> = {},
    context: 'approval' | 'batch' | 'draft' = 'approval',
    name?: string,
    lang?: 'vi' | 'pl'
  ) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang }, () =>
      h(VatNotDeductedNotice, {
        note: { ...NOTE, ...more },
        currency: 'VND',
        context,
        name,
      })
    );
const RECEIVED: Partial<VatNotDeducted> = {
  way: 'again',
  goods: true,
  receipts: ['PREC-1001'],
};

export default defineEntry({
  id: 'vat-not-deducted-notice',
  title: 'Approval: VAT this company can’t deduct',
  group: 'Document',
  source: 'VatNotDeductedNotice.vue',
  about:
    'On a draft, its approval and its batch, in Vietnam: it puts VAT on account 133, though a micro-enterprise paying VAT on revenue, a household business or a landlord can’t deduct it (issue 287). It says what that changes and the one way out that works for this draft. It is for the reader only: the person can still approve.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A typed bill, tax group 2',
      render: show(),
    },
    {
      id: 'received',
      kind: 'other',
      label: 'Goods in stock already at the price without VAT',
      render: show(RECEIVED),
    },
    {
      id: 'claim',
      kind: 'other',
      label: 'From a claim, in a batch, household on revenue',
      render: show(
        { who: 'household', group: null, incomeTax: false, way: 'claim' },
        'batch',
        'PINV-1042'
      ),
    },
    {
      id: 'draft',
      kind: 'other',
      label: 'On the draft’s own page, from a recurring template',
      render: show({ template: 'Tiền thuê văn phòng' }, 'draft'),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'Vietnamese',
      render: show(RECEIVED, 'approval', undefined, 'vi'),
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'Polish',
      render: show(RECEIVED, 'approval', undefined, 'pl'),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Several receipts, from a recurring template',
      render: show({
        ...RECEIVED,
        receipts: ['PREC-1001', 'PREC-1002', 'PREC-1003', 'PREC-1004'],
        template: 'Nguyên liệu nhập hằng tháng cho xưởng số 2',
      }),
    },
  ],
  notApplicable: {
    focus: 'Nothing in it takes the focus.',
    disabled: 'Nothing in it can be used.',
    loading: 'It comes with the approval, never on its own.',
    error: 'It comes with the approval, never on its own.',
  },
});
