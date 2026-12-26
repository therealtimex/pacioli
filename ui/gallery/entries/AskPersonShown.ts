import { h } from 'vue';
import AskPersonShown from '../../src/components/AskPersonShown.vue';
import { as, SIGNED_IN } from '../as';
import { ENTERED, ENTERED_COMPANY } from '../sample/asking';
import { defineEntry } from '../types';

export default defineEntry({
  id: 'ask-person-shown',
  title: 'Asking people: whom the owner is about to approve',
  group: 'Settings',
  source: 'AskPersonShown.vue',
  about:
    'The exact address, what the agent may ask this person about, and an example with everything a message can name: before the owner approves, and on their own device beside what their passkey signs.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Somebody at one customer or supplier',
      render: () =>
        as(SIGNED_IN.owner, () => h(AskPersonShown, { person: ENTERED })),
    },
    {
      id: 'company',
      kind: 'other',
      label: 'Somebody at this company, for two bank accounts',
      render: () =>
        as(SIGNED_IN.owner, () =>
          h(AskPersonShown, { person: ENTERED_COMPANY })
        ),
    },
    {
      id: 'vi',
      kind: 'long',
      label: 'In Vietnamese',
      alone: true,
      render: () =>
        as({ ...SIGNED_IN.owner, lang: 'vi' }, () =>
          h(AskPersonShown, { person: ENTERED })
        ),
    },
  ],
  notApplicable: {
    focus: 'nothing in it takes focus',
    disabled: 'nothing in it can be used',
    loading: 'drawn at once, from what its page has read',
    error: 'its page says what went wrong',
  },
});
