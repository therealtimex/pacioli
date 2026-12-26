import { h } from 'vue';
import type { AskAnswerView } from '../../../agent-tools/asking/viewTypes';
import AskAnswers from '../../src/components/AskAnswers.vue';
import { as, SIGNED_IN } from '../as';
import {
  ANSWERS,
  MATCHED,
  MESSAGES,
  NEW_ADDRESS,
  PUT_ASIDE,
} from '../sample/asking';
import { defineEntry } from '../types';

const LONG = 'A person of a customer with a very long name (sample)';
const at =
  (answers: AskAnswerView[], waiting: boolean, busy: number | null = null) =>
  () =>
    as(SIGNED_IN.owner, () =>
      h(AskAnswers, { answers, messages: MESSAGES, waiting, busy })
    );

export default defineEntry({
  id: 'ask-answers',
  title: 'Asking people: answers',
  group: 'Setup',
  source: 'AskAnswers.vue',
  about:
    'What people answered (issue 310), on the owner’s page. What waits for the owner stands first: where an answer belongs, or that it came after the posting.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'They wait for the owner',
      render: at(ANSWERS, true),
    },
    {
      id: 'others',
      kind: 'other',
      label: 'Put aside, its text removed, kept for the owner',
      render: at([...PUT_ASIDE, ...ANSWERS], false),
    },
    {
      id: 'matched',
      kind: 'other',
      label: 'Matched by the owner, from another address',
      render: at([MATCHED, NEW_ADDRESS], false),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'It is being noted',
      render: at(ANSWERS, true, 2),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long name and a long answer',
      render: at(
        ANSWERS.map((a) => ({ ...a, person: LONG, text: a.text.repeat(8) })),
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
