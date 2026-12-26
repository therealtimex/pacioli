import { h } from 'vue';
import type { AskingView } from '../../../agent-tools/asking/viewTypes';
import AskPeople from '../../src/components/AskPeople.vue';
import type { Lang } from '../../src/lib/money';
import { as, SIGNED_IN, steps } from '../as';
import {
  ASKING,
  COMPANY_PERSON,
  ENTERED,
  MESSAGES,
  PARTY_PERSON,
} from '../sample/asking';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

const PEOPLE = [PARTY_PERSON, COMPANY_PERSON];
const screen =
  (
    more: Partial<AskingView>,
    presses: string[] = [],
    { lang, answers }: { lang?: Lang; answers?: Answers } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.owner, lang }, () =>
      answered(
        {
          asking: { ...ASKING, ...more },
          enteredPerson: ENTERED,
          approvePerson: { id: ENTERED.entered.id },
          ...answers,
        },
        () => steps(presses, () => h(AskPeople))
      )
    );
/** The list changes with the approval, as it does in the app. */
const approving = () => {
  let done = false;
  return screen(
    {},
    ['[data-test=asking-read]', '[data-test=asking-approve-send]'],
    {
      answers: {
        asking: () => ({
          ...ASKING,
          people: done ? [PARTY_PERSON] : WAITS_FOR_YES.people,
        }),
        approvePerson: () => {
          done = true;
          return { id: ENTERED.entered.id };
        },
      },
    }
  )();
};
const WAITS_FOR_YES = { people: [{ ...PARTY_PERSON, state: 'entered' }] } as {
  people: AskingView['people'];
};

export default defineEntry({
  id: 'ask-people',
  title: 'Asking people: the whole page',
  group: 'Setup',
  source: 'AskPeople.vue',
  about:
    'Whom the agent may ask about a transaction, how much and when (issue 310): never used, approving somebody, questions off and on, and why nobody is asked.',
  states: [
    {
      id: 'first',
      kind: 'default',
      label: 'Never used',
      render: screen({}),
    },
    {
      id: 'form',
      kind: 'other',
      label: 'Typing somebody in',
      render: screen({}, ['[data-test=asking-add]']),
    },
    {
      id: 'approve',
      kind: 'other',
      label: 'What is approved, before it is',
      render: screen(WAITS_FOR_YES, ['[data-test=asking-read]']),
    },
    {
      id: 'approved',
      kind: 'other',
      label: 'The first one just approved: questions are still off',
      render: approving,
    },
    {
      id: 'off',
      kind: 'other',
      label: 'Two people, questions off',
      render: screen({ people: PEOPLE }),
    },
    {
      id: 'on',
      kind: 'other',
      label: 'Questions on',
      render: screen({ people: PEOPLE, stopped: null }),
    },
    {
      id: 'unconfirmed',
      kind: 'other',
      label: 'A message of which nobody knows whether it was sent',
      render: screen({ people: PEOPLE, stopped: null, messages: MESSAGES }),
    },
    {
      id: 'unconfirmed-vi',
      kind: 'long',
      label: 'The same, in Vietnamese, with questions stopped',
      render: screen({ people: PEOPLE, messages: MESSAGES }, [], {
        lang: 'vi',
      }),
    },
    {
      id: 'restored',
      kind: 'other',
      label: 'After an older company file: look through it first',
      render: screen({ people: PEOPLE, stopped: 'restored' }),
    },
    {
      id: 'not-asked',
      kind: 'other',
      label: 'People who can’t be asked any more',
      render: screen({
        people: [
          { ...PARTY_PERSON, state: 'earlierKey' },
          { ...COMPANY_PERSON, state: 'accountChanged' },
          { ...PARTY_PERSON, id: 'ASK-00000003', state: 'standsForMany' },
        ],
        stopped: 'earlierKey',
      }),
    },
    {
      id: 'copy',
      kind: 'other',
      label: 'In a copy of the books',
      render: screen({ people: PEOPLE, stopped: 'copy' }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'It is being read',
      render: screen({}, [], { answers: { asking: WAITING } }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'It couldn’t be read',
      render: screen({}, [], {
        answers: { asking: refused(0, 'NETWORK', 'offline') },
      }),
    },
    {
      id: 'vi',
      kind: 'long',
      label: 'Approving, in Vietnamese',
      render: screen(WAITS_FOR_YES, ['[data-test=asking-read]'], {
        lang: 'vi',
      }),
    },
    {
      id: 'pl',
      kind: 'long',
      label: 'Questions on, in Polish',
      render: screen({ people: PEOPLE, stopped: null }, [], { lang: 'pl' }),
    },
  ],
  notApplicable: {
    focus: 'Its fields and buttons are the base components, shown there.',
    disabled: 'While one act runs its button says so: see the components.',
  },
});
