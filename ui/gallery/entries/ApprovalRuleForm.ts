import { h } from 'vue';
import type { MayBeNamed } from '../../../agent-tools/ruleViewTypes';
import ApprovalRuleForm from '../../src/components/ApprovalRuleForm.vue';
import { t } from '../../src/lib/session';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { MAI, NO_RULES, PAYMENTS } from '../sample/rules';
import { defineEntry } from '../types';

/** Issue 359: writing a rule, and changing one. */
const form =
  (
    rule: typeof PAYMENTS | null,
    lang?: 'vi' | 'pl',
    mayBeNamed: MayBeNamed[] = NO_RULES.mayBeNamed
  ) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang }, () =>
      h(ApprovalRuleForm, {
        rule,
        mayBeNamed,
        nameOf: (id: string) => (id === 'owner' ? t('rules.owner') : id),
        currency: 'VND',
        hasTill: true,
      })
    );

export default defineEntry({
  id: 'approval-rule-form',
  title: 'Approval rules: a rule’s form',
  group: 'Setup',
  source: 'ApprovalRuleForm.vue',
  about:
    'Writes or changes one approval rule (issue 359): which documents, above what amount (read back as it is typed, so a zero too many is seen), what is added up, and who approves. Somebody whose sign-in the rules couldn’t trust is shown and says why, but can’t be ticked. What the rule doesn’t cover, or counts twice, is said below. Nothing is saved here: the page checks and saves.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A new rule',
      render: form(null),
    },
    {
      id: 'change',
      kind: 'other',
      label: 'Changing one: payments, bills and sales, all added up',
      render: form({
        ...PAYMENTS,
        kinds: [
          { schemaName: 'Payment', action: 'submit' },
          { schemaName: 'PurchaseInvoice', action: 'submit' },
          { schemaName: 'SalesInvoice', action: 'submit' },
        ],
      }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'Somebody it names is gone',
      render: form({ ...PAYMENTS, approvers: ['APC-0009'] }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'The first choice, focused',
      focus: '#rule-kind-0',
      render: form(null),
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'Everything that posts: the single kinds can’t be ticked',
      render: form({
        ...PAYMENTS,
        kinds: [{ schemaName: 'any', action: 'submit' }],
      }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A name with one unbroken word',
      render: form(PAYMENTS, undefined, [
        { ...MAI, name: LONG_WORD, not: null },
      ]),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      render: form(PAYMENTS, 'vi'),
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'In Polish',
      render: form(PAYMENTS, 'pl'),
    },
  ],
  notApplicable: {
    loading: 'The page has everything before the form opens; it saves nothing.',
  },
});
