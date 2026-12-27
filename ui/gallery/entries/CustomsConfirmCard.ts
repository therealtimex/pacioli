import { h } from 'vue';
import type { VNodeChild } from 'vue';
import CustomsConfirmCard from '../../src/components/CustomsConfirmCard.vue';
import type { CustomsApprovalFacts } from '../../../agent-tools/viewTypes';
import { LONG_WORD } from '../demo';
import { as, SIGNED_IN } from '../as';
import { approval } from '../sample/approvals';
import { defineEntry } from '../types';

const DECLARATION: CustomsApprovalFacts = {
  declarationNo: '107000000001',
  date: '2026-08-05',
  party: 'Shenzhen Tools Co., Ltd (sample)',
  goods: [
    {
      goods: 'Máy ép thủy lực 20 tấn (sample)',
      customsValue: '300000000',
      duty: '30000000',
      vat: '33000000',
      bill: 'PINV-1001',
      billShare: '12000',
    },
    {
      goods: 'Khuôn dập (sample)',
      customsValue: '50000000',
      duty: '0',
      otherTaxes: '2000000',
      vat: '5200000',
    },
  ],
  vat: '38200000',
  entry: 'JV-1015',
  slips: [
    {
      slipNo: 'GNT-2608-001',
      date: '2026-08-06',
      vat: '38200000',
      duty: '30000000',
      otherTaxes: '2000000',
      paidBy: 'JV-1016',
    },
  ],
  vatPaid: '38200000',
  status: 'draft',
  entries: [
    { name: 'JV-1015', status: 'posted' },
    { name: 'JV-1016', status: 'posted' },
  ],
};
const PART: CustomsApprovalFacts = {
  ...DECLARATION,
  slips: [
    {
      slipNo: 'GNT-2608-001',
      date: '2026-08-06',
      vat: '20000000',
      paidBy: 'JV-1016',
    },
  ],
  vatPaid: '20000000',
  entries: [
    { name: 'JV-1015', status: 'posted' },
    { name: 'JV-1016', status: 'draft' },
  ],
};
const EMPTY: CustomsApprovalFacts = {
  ...DECLARATION,
  goods: DECLARATION.goods?.slice(1),
  vat: '5200000',
  entry: undefined,
  slips: [],
  vatPaid: '0',
  entries: [],
};
const SLIP: CustomsApprovalFacts = {
  declarationNo: DECLARATION.declarationNo,
  slip: {
    slipNo: 'GNT-2609-014',
    date: '2026-09-04',
    vat: '18200000',
    paidBy: 'JV-1031',
  },
  vatPaid: '18200000',
  status: 'draft',
  entries: [{ name: 'JV-1031', status: 'posted' }],
};
const BOOKING: CustomsApprovalFacts = {
  declarationNo: DECLARATION.declarationNo,
  entry: 'JV-1040',
  vatPaid: '0',
  status: 'draft',
  entries: [{ name: 'JV-1040', status: 'posted' }],
};

const card =
  (
    customs: CustomsApprovalFacts,
    schemaName = 'CustomsDeclaration',
    more: { lang?: 'vi'; action?: 'cancel' } = {}
  ) =>
  (): VNodeChild =>
    as({ ...SIGNED_IN.vnOwner, lang: more.lang }, () =>
      h(CustomsConfirmCard, {
        approval: approval({
          id: 'APR-1210',
          schemaName,
          name: '1',
          action: more.action ?? 'confirm',
          status: 'pending',
          effectiveStatus: 'pending',
          documentStatus: null,
          customs,
        }),
      })
    );

export default defineEntry({
  id: 'customs-confirm-card',
  title: 'Approvals: confirming customs papers',
  group: 'Document',
  source: 'CustomsConfirmCard.vue',
  about:
    'Issue 403 (Vietnam): a customs declaration as it is signed, to compare with the paper: the goods with their value, taxes and the supplier’s bill, the entry that booked the VAT and the payment slips, each with the state of its entry. First what confirming does for the VAT return; last that nothing is posted. A later slip or books entry has the same card, with only its own part.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Two kinds of goods, booked and paid in full',
      alone: true,
      render: card(DECLARATION),
    },
    {
      id: 'part',
      kind: 'other',
      label: 'Paid in part, and the payment isn’t posted yet: both are said',
      render: card(PART),
    },
    {
      id: 'empty',
      kind: 'other',
      label: 'Neither booked nor paid: its VAT is on no return yet',
      render: card(EMPTY),
    },
    {
      id: 'slip',
      kind: 'other',
      label: 'A slip that came later',
      render: card(SLIP, 'CustomsSlip'),
    },
    {
      id: 'booking',
      kind: 'other',
      label: 'The entry that booked it, named later',
      render: card(BOOKING, 'CustomsBooking'),
    },
    {
      id: 'cancel',
      kind: 'other',
      label: 'A cancellation: what it takes off, and what stays',
      render: card(DECLARATION, 'CustomsDeclaration', { action: 'cancel' }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Goods with one word longer than the line: it wraps',
      render: card({
        ...DECLARATION,
        goods: [
          { ...DECLARATION.goods![0], goods: `Máy ép ${LONG_WORD}` },
          DECLARATION.goods![1],
        ],
      }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      alone: true,
      render: card(PART, 'CustomsDeclaration', { lang: 'vi' }),
    },
  ],
  notApplicable: {
    focus: 'Only its links take focus, as every link does.',
    disabled: 'What is signed: nothing to act on.',
    loading: 'Shown with the approval, never on its own.',
    error: 'The approval page shows its own errors.',
  },
});
