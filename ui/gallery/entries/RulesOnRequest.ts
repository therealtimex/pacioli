import { h } from 'vue';
import type { RulesView } from '../../../agent-tools/viewTypes';
import RulesOnRequest from '../../src/components/RulesOnRequest.vue';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { MAI, ON_REQUEST } from '../sample/rules';
import { defineEntry } from '../types';

/** Issue 359: the rules on a request. */
const shown =
  (view: RulesView, decided = false, lang?: 'vi' | 'pl') =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang }, () =>
      h(RulesOnRequest, { view, decided })
    );

export default defineEntry({
  id: 'rules-on-request',
  title: 'Approvals: the approval rules on a request',
  group: 'Document',
  source: 'RulesOnRequest.vue',
  about:
    'The owner’s approval rules on a document’s or a batch’s request (issue 359), above the decision: which rules apply, what amount is counted, which other documents were added up with it, and who can approve. Approved before the rules asked for somebody else: that it needs a new approval. When the rules can’t be trusted: that nothing can be approved or posted. Nothing shows when no rule applies.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A payment that another one is added to',
      render: shown(ON_REQUEST),
    },
    {
      id: 'nobody',
      kind: 'other',
      label: 'Nobody can approve it: a sign-in was changed',
      render: shown({
        ...ON_REQUEST,
        whoCanApprove: [],
        signInsChanged: [MAI],
      }),
    },
    {
      id: 'not-met',
      kind: 'other',
      label: 'Approved, but the rules ask for somebody else now',
      render: shown(
        { ...ON_REQUEST, rulesNotMet: 'The server’s words, in English.' },
        true
      ),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The rules can’t be trusted',
      render: shown({ rulesUnverified: 'The server’s words, in English.' }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A name with one unbroken word',
      render: shown({
        ...ON_REQUEST,
        whoCanApprove: [{ id: MAI.id, name: LONG_WORD }],
      }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      render: shown(ON_REQUEST, false, 'vi'),
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'In Polish',
      render: shown(ON_REQUEST, false, 'pl'),
    },
    // Issue 385: a journal entry held by a rule on payments, by what it
    // takes from or brings into the bank and cash accounts.
    ...(['moneyOut', 'moneyIn'] as const).flatMap((what) =>
      ([undefined, 'vi'] as const).map((lang) => ({
        id: `${what === 'moneyOut' ? 'money-out' : 'money-in'}${
          lang ? `-${lang}` : ''
        }`,
        kind: 'other' as const,
        label: `An entry counted by the money it ${
          what === 'moneyOut' ? 'takes out' : 'brings in'
        }${lang ? ', in Vietnamese' : ''}`,
        render: shown(
          {
            ...ON_REQUEST,
            rulesApply: [{ ...ON_REQUEST.rulesApply![0], together: undefined }],
            counted: { what, amount: '55000000' },
          },
          false,
          lang
        ),
      }))
    ),
  ],
  notApplicable: {
    focus: 'It is text with ordinary links to the documents added up.',
    disabled: 'It is text: nothing can be turned off.',
    loading: 'It comes with the request; the page shows its own loading.',
  },
});
