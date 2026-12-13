import { h } from 'vue';
import { LONG_WORD } from '../demo';
import DeciderLabel from '../../src/components/DeciderLabel.vue';
import { as, SIGNED_IN } from '../as';
import { APPROVED, DELEGATE } from '../sample/approvals';
import { defineEntry } from '../types';

const label = (approverKind: string, approverId: string) => () =>
  h(DeciderLabel, { decision: { approverKind, approverId } });

export default defineEntry({
  id: 'decider-label',
  title: 'Approvals: who decided',
  group: 'Document',
  source: 'DeciderLabel.vue',
  about:
    'Who decided, as recorded: a Human (accent, solid edge, a person) or a Delegate (violet, dashed edge, a shield), so the two differ at a glance and not by the word alone (docs/design.md, Roles). An id without spaces never breaks.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A Human: the owner',
      render: label('human', APPROVED.approverId),
    },
    {
      id: 'delegate',
      kind: 'other',
      label: 'A Delegate: a written policy',
      render: label('delegate', DELEGATE.approverId),
    },
    {
      id: 'long',
      kind: 'long',
      label:
        'A long Human name wraps between its words; an id without spaces moves to its own line whole, and breaks only when longer than a line',
      render: () =>
        h('div', { class: 'flex flex-wrap gap-2' }, [
          label(
            'human',
            'Nguyễn Thị Minh Khai Phương Thảo (sample approver, kế toán trưởng)'
          )(),
          label('delegate', 'delegate:supplier-payments-v12')(),
          label('delegate', `delegate:${LONG_WORD}-supplier-payments`)(),
        ]),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese: a Human and a Delegate',
      alone: true,
      render: () =>
        as({ ...SIGNED_IN.vnOwner, lang: 'vi' }, () =>
          h('div', { class: 'flex flex-wrap gap-2' }, [
            label('human', APPROVED.approverId)(),
            label('delegate', DELEGATE.approverId)(),
          ])
        ),
    },
  ],
  notApplicable: {
    focus: 'A label: nothing to act on.',
    disabled: 'A label: nothing to act on.',
    loading: 'Shown with its decision, never on its own.',
    error: 'A recorded decision always names who made it.',
  },
});
