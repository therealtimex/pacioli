import { h } from 'vue';
import RepairSteps from '../../src/components/RepairSteps.vue';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

const STEPS = {
  en: [
    'Have your agent cancel SHPM-1021, SHPM-1022, the last one entered first.',
    'Have it cancel PREC-1007.',
    'Have the goods return entered again, on the day that PREC-1007 had.',
  ],
  vi: [
    'Yêu cầu agent hủy SHPM-1021, SHPM-1022, chứng từ nhập sau cùng thì hủy trước.',
    'Yêu cầu agent hủy PREC-1007.',
    'Yêu cầu nhập lại phiếu trả hàng, đúng ngày của PREC-1007.',
  ],
};
const show = (isOpen: boolean, lang?: 'vi') => () =>
  as({ ...SIGNED_IN.vnOwner, lang }, () =>
    h(RepairSteps, {
      isOpen,
      steps: STEPS[lang ?? 'en'],
      documents: [
        { schemaName: 'Shipment', name: 'SHPM-1021' },
        { schemaName: 'Shipment', name: 'SHPM-1022' },
        { schemaName: 'PurchaseReceipt', name: 'PREC-1007' },
      ],
    })
  );

export default defineEntry({
  id: 'repair-steps',
  title: 'Repair steps',
  group: 'Document',
  source: 'RepairSteps.vue',
  about:
    'How to put documents right, one step after the other, in the notice that asks whether it has to be done. Closed at first: the person decides before reading them.',
  states: [
    { id: 'default', kind: 'default', label: 'Closed', render: show(false) },
    { id: 'open', kind: 'default', label: 'Open', render: show(true) },
    {
      id: 'vi',
      kind: 'long',
      label: 'Open, in Vietnamese',
      render: show(true, 'vi'),
    },
  ],
  notApplicable: {
    focus: 'Its control and links have the app’s own focus ring.',
    disabled: 'Its control can always be used.',
    loading: 'It comes with its notice, never on its own.',
    error: 'It comes with its notice, never on its own.',
  },
});
