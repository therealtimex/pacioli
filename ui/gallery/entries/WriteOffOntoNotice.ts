import { h } from 'vue';
import WriteOffOntoNotice from '../../src/components/WriteOffOntoNotice.vue';
import type { WriteOffOnto } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { WRITE_OFF_ONTO, WRITE_OFFS_MANY } from '../sample/draftCautions';
import { defineEntry } from '../types';

const show =
  (
    writeOffs: { name?: string; writeOffOnto: WriteOffOnto }[],
    lang?: 'vi' | 'pl'
  ) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang }, () =>
      h(WriteOffOntoNotice, { writeOffs })
    );
const one = [{ writeOffOnto: WRITE_OFF_ONTO }];

export default defineEntry({
  id: 'write-off-onto-notice',
  title: 'A write-off onto cash or a party’s account',
  group: 'Document',
  source: 'WriteOffOntoNotice.vue',
  about:
    'A payment writes off onto a cash, bank, receivable or payable account, as an older company file can have it (issue 245). Above the decision on an approval or a batch, and on the draft’s own page. It never refuses.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'One payment, onto cash',
      render: show(one),
    },
    {
      id: 'batch',
      kind: 'long',
      label: 'A batch, onto receivables, both ways',
      render: show(WRITE_OFFS_MANY),
    },
    {
      id: 'vi',
      kind: 'long',
      label: 'In Vietnamese',
      render: show(one, 'vi'),
    },
    {
      id: 'pl',
      kind: 'long',
      label: 'In Polish',
      render: show(one, 'pl'),
    },
  ],
  notApplicable: {
    focus: 'Its links and button have the app’s own focus ring.',
    disabled: 'Nothing in it can be disabled.',
    loading: 'It comes with its page, never on its own.',
    error: 'It comes with its page, never on its own.',
  },
});
