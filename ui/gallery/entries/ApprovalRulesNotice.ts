import { h } from 'vue';
import type { RulesPageView } from '../../../agent-tools/ruleViewTypes';
import ApprovalRulesNotice from '../../src/components/ApprovalRulesNotice.vue';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { ALL_WAITING, IN_FORCE, named, UNVERIFIED } from '../sample/rules';
import { answered } from '../sampleApi';
import { defineEntry } from '../types';

/** Issue 359: what about the rules waits for the owner, on Home. */
const home = (rules: RulesPageView, lang?: 'vi' | 'pl') => () =>
  as({ ...SIGNED_IN.vnOwner, lang }, () =>
    answered({ approvalRules: { rules } }, () => h(ApprovalRulesNotice))
  );

export default defineEntry({
  id: 'approval-rules-notice',
  title: 'Home: the approval rules wait for the owner',
  group: 'Setup',
  source: 'ApprovalRulesNotice.vue',
  about:
    'On the owner’s Home only (issue 359), said by Pacioli itself, whatever the agent says: the rules can’t be trusted, or haven’t been confirmed on this computer; somebody they name can’t approve; an older Pacioli approved something without them. One notice with a line for each and one way in. Nothing shows when nothing waits, in a company without rules, or when the read fails (the rules’ page says that).',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'The rules can’t be trusted',
      render: home(UNVERIFIED),
    },
    {
      id: 'all',
      kind: 'other',
      label: 'Everything else that can wait, together',
      render: home(ALL_WAITING),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A name with one unbroken word',
      render: home({
        ...ALL_WAITING,
        inForce: {
          ...IN_FORCE,
          people: [named({ id: 'APC-0001', name: LONG_WORD }, 'revoked')],
        },
      }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      render: home(ALL_WAITING, 'vi'),
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'In Polish',
      render: home(ALL_WAITING, 'pl'),
    },
  ],
  notApplicable: {
    focus: 'Its one control is a Button, shown there.',
    disabled: 'Its one control always opens the rules’ page.',
    loading: 'It shows nothing until there is something to say.',
    error: 'A read that fails says nothing here; the rules’ page says it.',
  },
});
