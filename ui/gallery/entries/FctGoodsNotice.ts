import { h } from 'vue';
import type { FctGoodsNoteView } from '../../../agent-tools/viewTypes';
import FctGoodsNotice from '../../src/components/FctGoodsNotice.vue';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

type Note = FctGoodsNoteView & { name?: string };
const of = { party: 'Delta Rig Pte', message: '' };
const changed: Note = {
  ...of,
  kind: 'changed',
  bill: 'PINV-1001',
  drafted: '400000.00',
  now: '130000.00',
};
const ask: Note = {
  ...of,
  kind: 'ask',
  bill: 'PINV-1002',
  drafted: '400000.00',
  less: '270000.00',
};
const unticked: Note = {
  ...of,
  kind: 'unticked',
  bill: 'PINV-1003',
  drafted: '400000.00',
};
const notice = (
  notes: Note[],
  lang: 'en' | 'vi' = 'en',
  who: Partial<typeof SIGNED_IN.vnOwner> = {}
) =>
  as({ ...SIGNED_IN.vnOwner, ...who, lang }, () =>
    h(FctGoodsNotice, { notes, currency: 'VND' })
  );

export default defineEntry({
  id: 'fct-goods-notice',
  title: 'A foreign contractor’s tax on goods',
  group: 'Document',
  source: 'FctGoodsNotice.vue',
  about:
    'On the approval of a drafted payment to a foreign contractor, and in a batch (issue 382): it withholds another tax than one drafted now would, as after the owner’s answer about goods and services; nobody has answered, and the tax would be lower with a yes; or the answer is yes, and no line of the bill is ticked as imported goods. Display only: the person can still approve.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'The owner answered while it waits',
      render: () => notice([changed]),
    },
    {
      id: 'ask',
      kind: 'other',
      label: 'Nobody has answered yet',
      render: () => notice([ask]),
    },
    {
      id: 'ask-owner',
      kind: 'other',
      label: 'Nobody has answered yet, and somebody else decides',
      render: () =>
        notice([ask], 'en', {
          name: SIGNED_IN.namedApprover.name,
          credential: SIGNED_IN.namedApprover.credential,
          owner: false,
        }),
    },
    {
      id: 'unticked',
      kind: 'other',
      label: 'A yes, and nothing ticked on the bill',
      render: () => notice([unticked]),
    },
    {
      id: 'batch',
      kind: 'other',
      label: 'A batch: two payments, each by its entry',
      render: () =>
        notice([
          { ...changed, name: 'JV-1010' },
          { ...ask, name: 'JV-1011' },
        ]),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      render: () => notice([changed, ask, unticked], 'vi'),
    },
  ],
  notApplicable: {
    focus: 'Its links take focus as every link does.',
    disabled: 'Its links always work.',
    long: 'One or two sentences for each payment; a batch lists them.',
    loading: 'Shown with the page’s data, never on its own.',
    error: 'It reads what the page already has; the page shows its errors.',
  },
});
