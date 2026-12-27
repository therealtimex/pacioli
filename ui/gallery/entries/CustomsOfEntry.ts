import { h } from 'vue';
import type { CustomsOfEntry as Papers } from '../../../agent-tools/viewTypes';
import CustomsOfEntry from '../../src/components/CustomsOfEntry.vue';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

const no = '107000000001';
const of = (papers: Papers[], lang?: 'vi') => () =>
  as({ ...SIGNED_IN.vnOwner, lang }, () => h(CustomsOfEntry, { papers }));

export default defineEntry({
  id: 'customs-of-entry',
  title: 'Approvals: a journal entry that customs papers name',
  group: 'Document',
  source: 'CustomsOfEntry.vue',
  about:
    'Issue 403 (Vietnam): approving the entry doesn’t confirm the customs papers. It says so, and names the declaration.',
  notApplicable: {
    disabled: 'It only links.',
    loading: 'Shown with the approval, never on its own.',
    error: 'The approval page shows its own errors.',
  },
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'It booked a declaration’s VAT',
      render: of([{ declarationNo: no, part: 'entry' }]),
    },
    {
      id: 'two',
      kind: 'other',
      label: 'It booked one and paid another',
      render: of([
        { declarationNo: no, part: 'entry' },
        { declarationNo: '107000000002', part: 'payment' },
      ]),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the declaration',
      focus: 'a',
      render: of([{ declarationNo: no, part: 'entry' }]),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese',
      render: of([{ declarationNo: no, part: 'payment' }], 'vi'),
    },
  ],
});
