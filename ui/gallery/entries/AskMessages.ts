import { h } from 'vue';
import type { AskMessageView } from '../../../agent-tools/asking/viewTypes';
import AskMessages from '../../src/components/AskMessages.vue';
import { as, SIGNED_IN } from '../as';
import { MESSAGES } from '../sample/asking';
import { defineEntry } from '../types';

const LONG = 'A person of a customer with a very long name (sample)';
const at =
  (
    messages: AskMessageView[],
    unsettled: boolean,
    busy: number | null = null
  ) =>
  () =>
    as(SIGNED_IN.owner, () =>
      h(AskMessages, { messages, unsettled, busy, answered: [] })
    );

export default defineEntry({
  id: 'ask-messages',
  title: 'Asking people: messages',
  group: 'Setup',
  source: 'AskMessages.vue',
  about:
    'The messages handed to the agent (issue 310). One of which nobody knows whether it was sent stands open with two buttons; the others are folded.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Nobody knows whether it was sent',
      render: at(MESSAGES, true),
    },
    {
      id: 'settled',
      kind: 'other',
      label: 'Sent, and not sent',
      render: at(
        MESSAGES.map((m) => ({
          ...m,
          outcome: m.number === 1 ? 'sent' : 'failed',
        })),
        false
      ),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'It is being noted',
      render: at(MESSAGES, true, 2),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long name',
      render: at(
        MESSAGES.map((m) => ({ ...m, person: LONG })),
        true
      ),
    },
  ],
  notApplicable: {
    focus: 'Its buttons are Button, shown there.',
    disabled: 'While it is being noted its buttons are: see that state.',
    error: 'The page says it, above: see the whole page.',
  },
});
