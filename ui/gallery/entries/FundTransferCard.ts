import { h } from 'vue';
import FundTransferCard from '../../src/components/FundTransferCard.vue';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

const TRANSFER = {
  from: 'Operating fund',
  to: 'Reserve fund',
  amount: '20,000.00',
  amountValue: '20000.00',
  sentence:
    'Moves 20,000.00 from the operating fund to the reserve fund. Nothing is spent.',
};
const card = (extra: Record<string, unknown> = {}) =>
  h(FundTransferCard, {
    transfer: { ...TRANSFER, ...extra },
    currency: 'USD',
  });

export default defineEntry({
  id: 'fund-transfer-card',
  title: 'A fund transfer, on its approval page',
  group: 'Document',
  source: 'FundTransferCard.vue',
  about:
    "An association's transfer between its funds (issue 104 P2) says what it does: the amount, from which fund to which, and that nothing is spent.",
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Into the reserve',
      render: () => card(),
    },
    {
      id: 'reverse',
      kind: 'default',
      label: 'Back to operating',
      render: () => card({ from: 'Reserve fund', to: 'Operating fund' }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Long fund names',
      render: () =>
        card({ from: `${LONG_WORD} fund`, to: `${LONG_WORD} reserve fund` }),
    },
  ],
  notApplicable: {
    focus: 'nothing in it takes focus',
    disabled: 'it only reads; nothing to switch off',
    loading: 'it comes with the approval, read once',
    error:
      'it has no error of its own: an approval without fundTransfer shows no card',
  },
});
