import { h } from 'vue';
import Received1099Section from '../../src/components/Received1099Section.vue';
import type { Received1099 } from '../../src/lib/scheduleC';
import { as, SIGNED_IN, steps } from '../as';
import { LONG_WORD } from '../demo';
import {
  SCHEDULE_C_CONSULTANT,
  SCHEDULE_C_SHOP,
  SCHEDULE_C_SHOP_OVER,
} from '../sample/scheduleC';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

const NONE: Received1099 = SCHEDULE_C_CONSULTANT.received1099;
const SAVED: Received1099 = SCHEDULE_C_SHOP.received1099;
const OVER: Received1099 = SCHEDULE_C_SHOP_OVER.received1099;
const LONG: Received1099 = {
  ...SAVED,
  forms: [
    {
      ...SAVED.forms[1],
      payer: `Payments ${LONG_WORD} Holdings (sample)`,
      note: `${LONG_WORD} refunds in March and April, and the card fees (sample)`,
    },
    SAVED.forms[0],
  ],
};

const ANSWER = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0311',
  received1099Request: {
    taxYear: '2026',
    changed: true,
    entries: ['R1099-0003'],
    actionId: 'APA-0311',
    words: 'Saved.',
  },
};
/** Add a 1099-K: the form, payer and amount, then Save. */
const ADD: (string | [string, string])[] = [
  '[data-test=sc-rcv-add]',
  '[data-test=sc-rcv-form-1099-K]',
  ['[data-test=sc-rcv-payer]', 'App Market (sample)'],
  ['[data-test=sc-rcv-amount]', '2400.50'],
  '[data-test=sc-rcv-save]',
];

const section =
  (
    a: Answers,
    o: {
      received?: Received1099;
      owner?: boolean;
      act?: (string | [string, string])[];
      lang?: 'vi' | 'pl';
    } = {}
  ) =>
  () =>
    as(
      {
        ...(o.owner === false ? SIGNED_IN.viewer : SIGNED_IN.owner),
        lang: o.lang,
      },
      () =>
        answered(a, () =>
          steps(o.act ?? [], () =>
            h(Received1099Section, {
              year: '2026',
              received: o.received ?? SAVED,
              currency: 'USD',
              owner: o.owner ?? true,
            })
          )
        )
    );

export default defineEntry({
  id: 'received-1099-section',
  title: 'Schedule C: the 1099 forms received',
  group: 'Setup',
  source: 'Received1099Section.vue',
  about:
    'On the Schedule C page, under the header answers (issue 174): the year’s 1099-NEC and 1099-K forms as saved, one row each, with the agent’s marked. The owner adds a form after the list, changes one in its row’s place and removes one after a short question; a named approver or viewer reads them. When the forms are above line 1 the section says so and links to the statement on the sheet. Here the saves are answered from sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Two forms saved, one by the agent; Change, Remove and Add',
      render: section({ setApprovalSettings: ANSWER }),
    },
    {
      id: 'empty',
      kind: 'other',
      label: 'Nothing saved for the year, and Add a form',
      render: section({ setApprovalSettings: ANSWER }, { received: NONE }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on Add a form',
      focus: '[data-test=sc-rcv-add]',
      render: section({ setApprovalSettings: ANSWER }),
    },
    {
      id: 'add-open',
      kind: 'other',
      label: 'Add: the form opens where the button was; 1099-NEC takes focus',
      render: section(
        { setApprovalSettings: ANSWER },
        { act: ['[data-test=sc-rcv-add]'] }
      ),
    },
    {
      id: 'change-open',
      kind: 'other',
      label: 'Change: the form in the row’s place, the stored amount filled',
      render: section(
        { setApprovalSettings: ANSWER },
        { act: ['[data-test=sc-rcv-change]'] }
      ),
    },
    {
      id: 'needs-payer',
      kind: 'other',
      label: 'Save with no payer and no amount: said at the fields',
      render: section(
        { setApprovalSettings: ANSWER },
        { act: ['[data-test=sc-rcv-add]', '[data-test=sc-rcv-save]'] }
      ),
    },
    {
      id: 'remove-ask',
      kind: 'other',
      label: 'Remove: the short question, Cancel and Remove',
      alone: true,
      render: section(
        { setApprovalSettings: ANSWER },
        { act: ['[data-test=sc-rcv-remove]'] }
      ),
    },
    {
      id: 'saved-notice',
      kind: 'other',
      label: 'Saved: the notice takes focus',
      render: section({ setApprovalSettings: ANSWER }, { act: ADD }),
    },
    {
      id: 'over',
      kind: 'other',
      label: 'Above line 1, with a 1099-NEC above it: the line and the link',
      render: section({ setApprovalSettings: ANSWER }, { received: OVER }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving',
      render: section({ setApprovalSettings: WAITING }, { act: ADD }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: section(
        { setApprovalSettings: refused(0, 'NETWORK', 'offline') },
        { act: ADD }
      ),
    },
    {
      id: 'viewer',
      kind: 'other',
      label: 'A named approver or viewer: the list, and the owner line',
      render: section({ setApprovalSettings: ANSWER }, { owner: false }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long payer and a long note (they wrap)',
      render: section({ setApprovalSettings: ANSWER }, { received: LONG }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      alone: true,
      render: section({ setApprovalSettings: ANSWER }, { lang: 'vi' }),
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'In Polish, above line 1',
      alone: true,
      render: section(
        { setApprovalSettings: ANSWER },
        { received: OVER, lang: 'pl' }
      ),
    },
  ],
  notApplicable: {
    disabled:
      'Nothing is turned off: a named approver or viewer reads the list, with “Only the owner changes these.” in place of the buttons (the viewer state).',
  },
});
