import { h } from 'vue';
import InputVatChangeNote from '../../src/components/InputVatChangeNote.vue';
import type { InputVatChange } from '../../src/lib/api';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

const LEFT: InputVatChange = {
  left: { date: '2026-09-30', amount: '1250000.00' },
};
const show = (change: InputVatChange, lang?: 'vi' | 'pl') => () =>
  as({ ...SIGNED_IN.vnOwner, lang }, () => h(InputVatChangeNote, { change }));

export default defineEntry({
  id: 'input-vat-change-note',
  title: 'Settings: after VAT stops or starts being deducted',
  group: 'Setup',
  source: 'InputVatChangeNote.vue',
  about:
    'Issue 287: under the row that decides whether a Vietnamese company deducts VAT (its method, or its tax group). After stopping: what the last return left, until account 133 is empty. After starting: earlier purchases keep their VAT in the cost.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'After stopping',
      render: show(LEFT),
    },
    {
      id: 'started',
      kind: 'other',
      label: 'After starting',
      render: show({ startedOn: '2026-10-01' }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'After stopping, Vietnamese',
      render: show(LEFT, 'vi'),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'After starting, Polish',
      render: show({ startedOn: '2026-10-01' }, 'pl'),
    },
  ],
  notApplicable: {
    focus: 'Its one control is a link, drawn as every link.',
    disabled: 'A note: nothing to switch off.',
    loading: 'The page shows it once its settings are read.',
    error: 'The page says what went wrong.',
  },
});
