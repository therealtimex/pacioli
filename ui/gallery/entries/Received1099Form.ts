import { h, ref } from 'vue';
import Received1099Form from '../../src/components/Received1099Form.vue';
import { receivedDraft } from '../../src/lib/scheduleC';
import type { ReceivedDraft } from '../../src/lib/scheduleC';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { SCHEDULE_C_SHOP } from '../sample/scheduleC';
import { defineEntry } from '../types';

const form =
  (
    o: {
      draft?: ReceivedDraft;
      title?: string;
      issues?: { payer?: string; amount?: string; note?: string };
      sending?: boolean;
      lang?: 'vi' | 'pl';
    } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.owner, lang: o.lang }, () => {
      const draft = ref(o.draft ?? receivedDraft());
      return h(Received1099Form, {
        modelValue: draft.value,
        'onUpdate:modelValue': (v: ReceivedDraft) => (draft.value = v),
        title: o.title ?? 'Add a form',
        issues: o.issues ?? {},
        sending: o.sending ?? false,
      });
    });

const SAVED = receivedDraft(SCHEDULE_C_SHOP.received1099.forms[1]);

export default defineEntry({
  id: 'received-1099-form',
  title: 'Schedule C: one 1099 form received, the owner’s form',
  group: 'Setup',
  source: 'Received1099Form.vue',
  about:
    'The owner’s form for one 1099 form received (issue 174), inside the 1099 section of the Schedule C page: the form (1099-NEC or 1099-K), the payer and the amount as on the form, and an optional note; Save and Cancel. The section owns the checks and the save.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Adding: empty, 1099-NEC chosen',
      render: form(),
    },
    {
      id: 'filled',
      kind: 'other',
      label: 'Changing: a saved 1099-K, its stored amount filled',
      render: form({ draft: SAVED, title: 'Change 1099-K' }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the payer',
      focus: '[data-test=sc-rcv-payer]',
      render: form({ draft: SAVED }),
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'Saving: Cancel waits',
      render: form({ draft: SAVED, sending: true }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving: Save shows it is working',
      render: form({ draft: SAVED, sending: true }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'No payer and no amount: said at the fields',
      render: form({
        issues: {
          payer: 'Type who sent the form.',
          amount: 'Type the amount as on the form, above 0, e.g. 5000.00.',
        },
      }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long payer and note',
      render: form({
        draft: {
          ...SAVED,
          payer: `Payments ${LONG_WORD} (sample)`,
          note: `${LONG_WORD} refunds (sample)`,
        },
      }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      alone: true,
      render: form({ draft: SAVED, lang: 'vi' }),
    },
  ],
});
