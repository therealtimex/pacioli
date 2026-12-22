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
  receiptsToCheck: false,
  template: null,
};
const show =
  (
    more: Partial<VatNotDeducted> = {},
    context: 'approval' | 'batch' | 'draft' = 'approval',
    name?: string,
    lang?: 'vi' | 'pl',
    status = 'pending'
  ) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang }, () =>
      h(VatNotDeductedNotice, {
        notes: [{ ...NOTE, ...more, schemaName: 'PurchaseInvoice', name }],
        currency: 'VND',
        context,
        status,
      })
    );
/** A batch of so many bills, every fifth for goods in stock already. */
const batch = (count: number, lang?: 'vi' | 'pl') => () =>
  as({ ...SIGNED_IN.vnOwner, lang }, () =>
    h(VatNotDeductedNotice, {
      notes: Array.from({ length: count }, (_, i) => ({
        ...NOTE,
        ...(i % 5 === 4 ? { ...RECEIVED, receipts: [`PREC-${1001 + i}`] } : {}),
        schemaName: 'PurchaseInvoice',
        name: `PINV-${1042 + i}`,
      })),
      currency: 'VND',
      context: 'batch' as const,
      status: 'pending',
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
    'On a draft, its approval and its batch, in Vietnam: it puts VAT on account 133, though a micro-enterprise paying VAT on revenue, a household business or a landlord can’t deduct it (issue 287). It says what that changes and the one way out that works for this draft. A batch has one notice: the reason once, then each way out with its documents. It is for the reader only: the person can still approve.',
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
      id: 'batch',
      kind: 'other',
      label: 'A batch of ten bills, two for goods in stock already',
      render: batch(10),
    },
    {
      id: 'batch-vi',
      kind: 'other',
      label: 'A batch of ten bills, Vietnamese',
      render: batch(10, 'vi'),
    },
    {
      id: 'batch-pl',
      kind: 'other',
      label: 'A batch of ten bills, Polish',
      render: batch(10, 'pl'),
    },
    {
      id: 'batch-many',
      kind: 'long',
      label: 'A batch of thirty bills: ten, then all',
      render: batch(30),
    },
    {
      id: 'draft',
      kind: 'other',
      label: 'On the draft’s own page, from a recurring template',
      render: show({ template: 'Tiền thuê văn phòng' }, 'draft'),
    },
    {
      id: 'approved',
      kind: 'other',
      label: 'Approved already, not posted; two receipts fit',
      render: show(
        {
          ...RECEIVED,
          receipts: ['PREC-1001', 'PREC-1002'],
          receiptsToCheck: true,
        },
        'approval',
        undefined,
        undefined,
        'approved'
      ),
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
    focus: 'Its links and its button have the app’s own focus ring.',
    disabled: 'Nothing in it can be used.',
    loading: 'It comes with the approval, never on its own.',
    error: 'It comes with the approval, never on its own.',
  },
});
