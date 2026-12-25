import { h } from 'vue';
import WaitingChange from '../../src/components/WaitingChange.vue';
import type { ChangeToSign } from '../../src/lib/device';
import { as, SIGNED_IN, steps } from '../as';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

type Props = InstanceType<typeof WaitingChange>['$props'];
const CHANGE: Props = {
  change: {
    change: 'CHG-000012',
    route: 'POST /api/agent-access/always',
    member: 'always',
    proposedBy: 'owner',
    proposedAt: '2026-12-12T09:14:00.000Z',
    expiresAt: '2026-12-13T09:14:00.000Z',
    reason: 'The agent runs only on this computer',
  },
  by: 'PK-000001',
  mine: true,
};
const shown = (statement: ChangeToSign['statement']): Answers => ({
  // No gallery browser signs: this is only drawn.
  startChange: { ceremony: 'sample', options: {} as never, statement },
});
const ALWAYS = shown({
  does: [
    {
      action: 'set_agent_key_always',
      detail: { before: 'on', after: 'off' },
    },
  ],
  new: {},
});
const LOOK = '[data-test=change-look]';
const at =
  (
    answers: Answers,
    presses: string[] = [],
    o: Partial<Props> = {},
    lang?: 'vi'
  ) =>
  () =>
    as({ ...SIGNED_IN.owner, lang, device: true }, () =>
      answered(answers, () =>
        steps(presses, () =>
          h('ul', null, [h(WaitingChange, { ...CHANGE, ...o })])
        )
      )
    );

export default defineEntry({
  id: 'waiting-change',
  title: 'Approvals: a change that waits for a passkey',
  group: 'Document',
  source: 'WaitingChange.vue',
  about:
    'One change to the approval settings that somebody asked for with this person’s key. They see what it does before their passkey signs it, and are told to discard what they didn’t ask for.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'It waits: who asked can look at it or discard it',
      render: at(ALWAYS),
    },
    {
      id: 'shown',
      kind: 'other',
      label: 'What it does, before the passkey signs',
      render: at(ALWAYS, [LOOK]),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'It is being read',
      render: at({ startChange: WAITING }, [LOOK]),
    },
    {
      id: 'not-tried',
      kind: 'other',
      label: 'Pacioli couldn’t try it, and says so',
      render: at(shown({ does: null, new: {} }), [LOOK]),
    },
    {
      id: 'code',
      kind: 'other',
      label: 'A new address needs the recovery code too',
      render: at(
        {
          startChange: refused(400, 'VALIDATION_ERROR', 'not a code', {
            reason: 'NOT_A_CODE',
          }),
        },
        [LOOK]
      ),
    },
    {
      id: 'gone',
      kind: 'error',
      label: 'It no longer waits',
      render: at(
        {
          startChange: refused(409, 'CONFLICT', 'not pending', {
            reason: 'NOT_PENDING',
          }),
        },
        [LOOK]
      ),
    },
    {
      id: 'others',
      kind: 'other',
      label: 'Somebody else’s: the owner can only discard it',
      render: at(ALWAYS, [], { mine: false }),
    },
    {
      id: 'vi',
      kind: 'long',
      label: 'In Vietnamese',
      alone: true,
      render: at(ALWAYS, [LOOK], {}, 'vi'),
    },
  ],
  notApplicable: {
    focus: 'Its buttons are Buttons, shown there.',
    disabled: 'While one of its buttons works the others are off: see Loading.',
  },
});
