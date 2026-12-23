import { h } from 'vue';
import BilledAgainNotice from '../../src/components/BilledAgainNotice.vue';
import type { BilledAgain } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

/** As agent-tools/billedAgainNote.ts words them. */
export const again: BilledAgain = {
  receipt: 'PREC-1001',
  units: [{ item: 'Hàng 1', quantity: 4 }],
  notes: ['PINV-1002'],
  before: [],
  words: {
    en: 'Billed again from PREC-1001: 4 × Hàng 1. Debit notes that took these units off: PINV-1002.',
    vi: 'Hóa đơn này tính lại hàng của PREC-1001: 4 × Hàng 1. Chứng từ trả lại hàng mua đã trừ số hàng này: PINV-1002.',
    pl: 'Ponownie zafakturowano z PREC-1001: 4 × Hàng 1. Faktury korygujące, które wcześniej odjęły te jednostki: PINV-1002.',
  },
};
const twice: BilledAgain = {
  receipt: 'PREC-1004',
  units: [
    { item: 'Hàng 1', quantity: 4 },
    { item: 'Hàng 2', quantity: 2 },
  ],
  notes: ['PINV-1012', 'PINV-1015'],
  before: ['PINV-1013'],
  words: {
    en: 'Billed again from PREC-1004: 4 × Hàng 1, 2 × Hàng 2. Debit notes that took these units off: PINV-1012, PINV-1015. Billed again before: PINV-1013.',
    vi: 'Hóa đơn này tính lại hàng của PREC-1004: 4 × Hàng 1, 2 × Hàng 2. Chứng từ trả lại hàng mua đã trừ số hàng này: PINV-1012, PINV-1015. Đã tính lại trước đó: PINV-1013.',
    pl: 'Ponownie zafakturowano z PREC-1004: 4 × Hàng 1, 2 × Hàng 2. Faktury korygujące, które wcześniej odjęły te jednostki: PINV-1012, PINV-1015. Wcześniej zafakturowano ponownie: PINV-1013.',
  },
};
const note = (notes: BilledAgain[], lang: 'en' | 'vi' | 'pl' = 'en') =>
  as({ ...SIGNED_IN.vnOwner, lang }, () => h(BilledAgainNotice, { notes }));

export default defineEntry({
  id: 'billed-again-notice',
  title: 'A new bill after a debit note',
  group: 'Document',
  source: 'BilledAgainNotice.vue',
  about:
    'A supplier’s bill for units that a debit note took off an earlier bill of the same goods receipt (issue 343): the receipt, the units, the notes, and earlier bills of the same kind. On its approval and its own page; in a batch once per bill. Display only.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'One note',
      render: () => note([again]),
    },
    {
      id: 'batch',
      kind: 'other',
      label: 'A batch: two bills, one after two notes',
      render: () =>
        note([
          { ...again, schemaName: 'PurchaseInvoice', name: 'PINV-1003' },
          { ...twice, schemaName: 'PurchaseInvoice', name: 'PINV-1016' },
        ]),
    },
    {
      id: 'vi',
      kind: 'long',
      label: 'In Vietnamese',
      render: () => note([twice], 'vi'),
    },
    {
      id: 'pl',
      kind: 'long',
      label: 'In Polish',
      render: () => note([twice], 'pl'),
    },
  ],
  notApplicable: {
    focus: 'Its links have the app’s own focus ring.',
    disabled: 'Nothing in it can be used.',
    loading: 'It comes with its page, never on its own.',
    error: 'It comes with its page, never on its own.',
  },
});
