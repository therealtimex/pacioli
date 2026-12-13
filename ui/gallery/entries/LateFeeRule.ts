import { h } from 'vue';
import LateFeeRule from '../../src/components/LateFeeRule.vue';
import type { AssociationSettings } from '../../src/lib/api';
import { as, savedLine, SIGNED_IN, steps } from '../as';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

/** A condominium association (made up), as Settings gives its card. */
const BASE: AssociationSettings = {
  associationKind: 'condominium',
  associationKindLabel: 'Condominium management association',
  lateFeeNote:
    'This is your association’s own rule. Your governing documents and your state’s law may limit late fees.',
};
/** 25.00 or 10% of what's overdue, 15 days after the due date. */
const RULE = {
  graceDays: 15,
  amount: '25.00',
  percent: '10',
  minimumOverdue: null,
  item: 'Late fee',
  words: 'Late fee: 25.00 or 10% of the amount overdue, after 15 days.',
};
const SET: AssociationSettings = {
  ...BASE,
  lateFeeRule: RULE,
  lateFeeItems: ['Late fee'],
};
const UNSET: AssociationSettings = {
  ...BASE,
  lateFeeRule: null,
  lateFeeItems: ['Late charge', 'Late fee'],
};
const NO_ITEM: AssociationSettings = {
  ...BASE,
  lateFeeRule: null,
  lateFeeItems: [],
};
const SAVED = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0104',
  lateFeeRuleRequest: { changed: true, actionId: 'APA-0104' },
};
const REASON: [string, string] = [
  '[data-test=late-fee-reason]',
  'The board’s vote of 2026-11-30 (sample)',
];
/** A new amount, a reason, Save. */
const SAVE: (string | [string, string])[] = [
  ['[data-test=late-fee-amount]', '35.00'],
  REASON,
  '[data-test=late-fee-save]',
];

const card =
  (
    a: Answers,
    o: {
      now?: AssociationSettings;
      act?: (string | [string, string])[];
      lang?: 'vi';
    } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.owner, lang: o.lang }, () =>
      answered(a, () =>
        steps(o.act ?? [], () =>
          savedLine((onSaved) =>
            h(LateFeeRule, { association: o.now ?? SET, onSaved })
          )
        )
      )
    );

export default defineEntry({
  id: 'late-fee-rule',
  title: 'Association: the late-fee rule',
  group: 'Setup',
  source: 'LateFeeRule.vue',
  about:
    'A homeowners’ or condo association’s late-fee rule, in Settings: the days after the due date, a fixed amount and/or a percent of what’s overdue, an optional minimum, and the item the fee bills (it posts to 4200 Late fees and fines). The saved rule is said in words above the fields, with the association’s note. Each field’s error sits at the field; Save needs a reason and stays off until something differs. Without an item posting to 4200, it says how to get one. Here the save is answered from sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A rule in force',
      render: card({ setApprovalSettings: SAVED }),
    },
    {
      id: 'unset',
      kind: 'other',
      label: 'No rule yet, two items to bill',
      render: card({ setApprovalSettings: SAVED }, { now: UNSET }),
    },
    {
      id: 'no-item',
      kind: 'other',
      label: 'No item posts to 4200 yet: how to get one',
      render: card({ setApprovalSettings: SAVED }, { now: NO_ITEM }),
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'Nothing changed yet: Save is off',
      render: card({ setApprovalSettings: SAVED }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the days',
      focus: '[data-test=late-fee-grace]',
      render: card({ setApprovalSettings: SAVED }),
    },
    {
      id: 'fields',
      kind: 'other',
      label: 'Save with no fee and no item: each field says why',
      render: card(
        { setApprovalSettings: SAVED },
        { now: UNSET, act: ['[data-test=late-fee-save]'] }
      ),
    },
    {
      id: 'reason',
      kind: 'other',
      label: 'A new amount, saved with no reason: the reason is asked for',
      render: card(
        { setApprovalSettings: SAVED },
        {
          act: [
            ['[data-test=late-fee-amount]', '35.00'],
            '[data-test=late-fee-save]',
          ],
        }
      ),
    },
    {
      id: 'saved',
      kind: 'other',
      label: 'Saved: the new rule in words',
      render: card({ setApprovalSettings: SAVED }, { act: SAVE }),
    },
    {
      id: 'refused',
      kind: 'other',
      label: 'Refused: the server’s words',
      render: card(
        {
          setApprovalSettings: refused(
            403,
            'FORBIDDEN',
            'Only the owner can change the late-fee rule.'
          ),
        },
        { act: SAVE }
      ),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving',
      render: card({ setApprovalSettings: WAITING }, { act: SAVE }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: card(
        { setApprovalSettings: refused(0, 'NETWORK', 'offline') },
        { act: SAVE }
      ),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese, with a long item name',
      alone: true,
      render: card(
        { setApprovalSettings: SAVED },
        {
          now: {
            ...SET,
            lateFeeRule: {
              ...RULE,
              item: 'Late fee on the quarterly common charges (sample)',
            },
            lateFeeItems: ['Late fee on the quarterly common charges (sample)'],
          },
          lang: 'vi',
        }
      ),
    },
  ],
});
