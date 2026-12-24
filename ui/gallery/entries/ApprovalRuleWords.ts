import { h } from 'vue';
import ApprovalRuleWords from '../../src/components/ApprovalRuleWords.vue';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { CANCELS, MAI, PAYMENTS } from '../sample/rules';
import { defineEntry } from '../types';

/** Issue 359: a rule, read. */
const rule =
  (r: typeof PAYMENTS, lang?: 'vi' | 'pl', mai = MAI.name) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang }, () =>
      h(ApprovalRuleWords, {
        rule: r,
        number: 1,
        nameOf: (id: string) => (id === 'owner' ? 'You (the owner)' : mai),
        currency: 'VND',
      })
    );

export default defineEntry({
  id: 'approval-rule-words',
  title: 'Approval rules: a rule in words',
  group: 'Setup',
  source: 'ApprovalRuleWords.vue',
  about:
    'One approval rule (issue 359), read: its number, which documents, above what amount, who approves, and what is added up. The same words in the list, in the history and beside the versions the owner chooses from.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Payments out above an amount, added up',
      render: rule(PAYMENTS),
    },
    {
      id: 'any',
      kind: 'other',
      label: 'Every cancel, any amount',
      render: rule(CANCELS),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A name with one unbroken word',
      render: rule(PAYMENTS, undefined, LONG_WORD),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      render: rule(PAYMENTS, 'vi'),
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'In Polish',
      render: rule(PAYMENTS, 'pl'),
    },
  ],
  notApplicable: {
    focus: 'It is text: nothing takes focus.',
    disabled: 'It is text: nothing can be turned off.',
    loading: 'The page has the rule before it shows it.',
    error: 'It shows what the page gives it; the page says a failed read.',
  },
});
