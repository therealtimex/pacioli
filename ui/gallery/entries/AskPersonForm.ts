import { h } from 'vue';
import type { AskPerson } from '../../../agent-tools/asking/viewTypes';
import AskPersonForm from '../../src/components/AskPersonForm.vue';
import { as, SIGNED_IN, steps } from '../as';
import type { SampleSession } from '../as';
import { ASKING, COMPANY_PERSON, PARTY_PERSON } from '../sample/asking';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

const SEND = '[data-test=ask-continue]';
const at =
  (
    person: AskPerson | null,
    presses: string[] = [],
    answers: Answers = {},
    who: SampleSession = SIGNED_IN.owner
  ) =>
  () =>
    as(who, () =>
      answered(answers, () =>
        steps(presses, () =>
          h(AskPersonForm, { person, bankAccounts: ASKING.bankAccounts })
        )
      )
    );

export default defineEntry({
  id: 'ask-person-form',
  title: 'Asking people: a person the agent may ask',
  group: 'Setup',
  source: 'AskPersonForm.vue',
  about:
    'The owner types in one person with their exact address. Continue only shows what would be approved.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Somebody new',
      render: at(null),
    },
    {
      id: 'company',
      kind: 'other',
      label: 'Somebody at this company: the bank accounts',
      render: at(COMPANY_PERSON),
    },
    {
      id: 'missing',
      kind: 'error',
      label: 'Continue with nothing typed',
      render: at(null, [SEND]),
    },
    {
      id: 'refused',
      kind: 'error',
      label: 'A till’s customer stands for many people',
      render: at(PARTY_PERSON, [SEND], {
        enterPerson: refused(409, 'STANDS_FOR_MANY', 'many', {
          field: 'party',
        }),
      }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'It is being kept',
      render: at(PARTY_PERSON, [SEND], { enterPerson: WAITING }),
    },
    {
      id: 'vi',
      kind: 'long',
      label: 'In Vietnamese',
      alone: true,
      render: at(COMPANY_PERSON, [], {}, { ...SIGNED_IN.owner, lang: 'vi' }),
    },
  ],
  notApplicable: {
    focus: 'Its fields are Input, Select and Button, shown there.',
    disabled: 'While it is sent, Cancel is off: see Loading.',
  },
});
