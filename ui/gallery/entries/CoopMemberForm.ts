import { h } from 'vue';
import CoopMemberForm from '../../src/components/CoopMemberForm.vue';
import { COOP } from '../sample/cooperative';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

const form = (action: 'admit' | 'change' | 'leave', party?: string) =>
  h(CoopMemberForm, { register: COOP.members, action, party });

export default defineEntry({
  id: 'coop-member-form',
  title: 'Cooperative member change',
  group: 'Setup',
  source: 'CoopMemberForm.vue',
  about:
    'task k113 (issue 113 C7; Product/UX Q2): the owner’s one change to a cooperative’s members register: admit a member (above the table), change a member’s kind or record their leaving (right under the member’s row), with a reason, recorded. Focus goes to the first field.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Admit a member',
      render: () => form('admit'),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on the member’s name',
      focus: '#coop-member-party',
      render: () => form('admit'),
    },
    {
      id: 'change',
      kind: 'other',
      label: 'Change a member’s kind',
      render: () => form('change', 'Trần Thị Bình'),
    },
    {
      id: 'leave',
      kind: 'other',
      label: 'Record a member leaving',
      render: () => form('leave', 'Nguyễn Văn An'),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long member name in the heading',
      render: () => form('leave', LONG_WORD),
    },
  ],
  notApplicable: {
    disabled: 'Only the owner sees the form; anyone else sees no button.',
    loading: 'Opens with the register already read.',
    error:
      'A refusal shows once the owner sends the change: the server’s words in an alert above the buttons.',
  },
});
