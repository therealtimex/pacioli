import { h } from 'vue';
import FoundationFiguresCard from '../../src/components/FoundationFiguresCard.vue';
import type { DistributionView } from '../../src/lib/foundation';
import { as, SIGNED_IN, steps } from '../as';
import { LONG_WORD } from '../demo';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { PARTIES } from '../sample/company';
import {
  FOUNDATION_CANT_YET,
  FOUNDATION_DISTRIBUTION,
  FOUNDATION_LATER,
} from '../sample/foundation';
import { defineEntry } from '../types';

/** Long account names in the hint, and a long source. */
const LONG: DistributionView = {
  ...FOUNDATION_CANT_YET,
  otherAssetAccounts: [
    `1500 - ${LONG_WORD} (sample)`,
    '1510 - Program-related loans to community land trusts (sample)',
  ],
};

const SAVED = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0152',
};
const OTHER = 'otherAssets';
/** Other assets: an amount and its source, then Record. */
const SAVE_OTHER: (string | [string, string])[] = [
  [`#foundation-figure-${OTHER}-amount`, '12,500.00'],
  [
    `#foundation-figure-${OTHER}-source`,
    'Preparer’s worksheet, 2026 return (sample)',
  ],
  `[data-test=foundation-figure-save-${OTHER}]`,
];

const card =
  (
    a: Answers,
    o: {
      d?: DistributionView;
      owner?: boolean;
      act?: (string | [string, string])[];
      lang?: 'vi';
    } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.owner, lang: o.lang }, () =>
      answered(a, () =>
        steps(o.act ?? [], () =>
          h(FoundationFiguresCard, {
            distribution: o.d ?? FOUNDATION_DISTRIBUTION,
            owner: o.owner ?? true,
            me: PARTIES.owner,
          })
        )
      )
    );

export default defineEntry({
  id: 'foundation-figures-card',
  title: 'Foundation: Form 990-PF figures from your preparer',
  group: 'Setup',
  source: 'FoundationFiguresCard.vue',
  about:
    'Under a US private foundation’s minimum distribution: the Form 990-PF figures the books don’t hold for the year, each shown only when the year needs it or has it: last year’s carry-in (a foundation’s first year in Pacioli only, with the extra distributions of the five years before), other assets (line 1c) and debt for investments (line 2). A recorded figure shows its line and “Change this figure”; one not yet recorded keeps its form open. The owner records each on the approver surface, one action each; anyone else reads. Here the saves are answered from sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'The carry-in recorded; other assets still to record',
      render: card({ setApprovalSettings: SAVED }),
    },
    {
      id: 'first-year',
      kind: 'other',
      label:
        'A first year in Pacioli: the carry-in with its five years, and other assets, both open',
      render: card({ setApprovalSettings: SAVED }, { d: FOUNDATION_CANT_YET }),
    },
    {
      id: 'later',
      kind: 'other',
      label:
        'A later year: the carry-in from the books, other assets recorded, debt to state',
      render: card({ setApprovalSettings: SAVED }, { d: FOUNDATION_LATER }),
    },
    {
      id: 'read',
      kind: 'other',
      label: 'Anyone but the owner: the figures, no fields',
      render: card({ setApprovalSettings: SAVED }, { owner: false }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on “Change this figure”',
      focus: '[data-test=foundation-figure-change-opening]',
      render: card({ setApprovalSettings: SAVED }),
    },
    {
      id: 'change',
      kind: 'other',
      label: 'Change the carry-in: its form, prefilled',
      render: card(
        { setApprovalSettings: SAVED },
        { act: ['[data-test=foundation-figure-change-opening]'] }
      ),
    },
    {
      id: 'need-amount',
      kind: 'other',
      label: 'Record with no amount: said at the amount, which takes focus',
      render: card(
        { setApprovalSettings: SAVED },
        { act: [`[data-test=foundation-figure-save-${OTHER}]`] }
      ),
    },
    {
      id: 'saved',
      kind: 'other',
      label: 'Other assets recorded: the line says so and takes focus',
      render: card({ setApprovalSettings: SAVED }, { act: SAVE_OTHER }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving other assets',
      render: card({ setApprovalSettings: WAITING }, { act: SAVE_OTHER }),
    },
    {
      id: 'refused',
      kind: 'other',
      label: 'Refused by the server: the year isn’t a foundation’s',
      render: card(
        {
          setApprovalSettings: refused(
            422,
            'BUSINESS_RULE_VIOLATION',
            'The company is not a private foundation in 2026, so no Form 990-PF figure is recorded for it.',
            { reason: 'FORM_990PF_NOT_A_FOUNDATION_YEAR' }
          ),
        },
        { act: SAVE_OTHER }
      ),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: card(
        { setApprovalSettings: refused(0, 'NETWORK', 'offline') },
        { act: SAVE_OTHER }
      ),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Long account names in the hint',
      render: card({ setApprovalSettings: SAVED }, { d: LONG }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      alone: true,
      render: card(
        { setApprovalSettings: SAVED },
        { d: FOUNDATION_CANT_YET, lang: 'vi' }
      ),
    },
  ],
  notApplicable: {
    disabled:
      'Nothing is turned off: anyone but the owner gets no fields (the read state).',
  },
});
