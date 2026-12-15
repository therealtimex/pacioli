import { h } from 'vue';
import CitQuartersSheet from '../../src/components/CitQuartersSheet.vue';
import FctPaymentsSection from '../../src/components/FctPaymentsSection.vue';
import type { CitQuarters } from '../../src/lib/citQuarters';
import type { FctChoiceSource } from '../../src/lib/fctChoices';
import { as, SIGNED_IN, steps } from '../as';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { fctPayments } from '../sample/fctChoices';
import { CIT_USD_QUARTERS } from '../sample/citVnd';
import { defineEntry } from '../types';

const SAVED = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0010',
  fctChoicesRequest: {
    year: '2026',
    changed: true,
    actionId: 'APA-0010',
    words: 'Saved.',
  },
};
const SAVE = [
  '[data-test=fct-payments-row] input',
  '[data-test=fct-payments-save]',
];
const NONE: FctChoiceSource = { value: null, from: 'none' };
const section =
  (
    a: Answers,
    o: {
      count?: number;
      named?: string[];
      who?: keyof typeof SIGNED_IN;
      act?: string[];
      lang?: 'vi';
      lateLast?: boolean;
    } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN[o.who ?? 'vnOwner'], lang: o.lang }, () =>
      answered(a, () =>
        steps(o.act ?? [], () =>
          h(FctPaymentsSection, {
            candidates: fctPayments(o.count ?? 3, o.named ?? [], {
              lateLast: o.lateLast,
            }),
            source: o.named
              ? {
                  value: o.named,
                  from: 'saved',
                  savedOn: '2026-12-15',
                  actionId: 'APA-0009',
                }
              : NONE,
            year: '2026',
            account: '3334',
            currency: 'VND',
            owner: (o.who ?? 'vnOwner') === 'vnOwner',
            reload: () => Promise.resolve(),
          })
        )
      )
    );

/** On the page: after the ledger check, with the unstated issue. */
const IN_SHEET: CitQuarters = {
  ...CIT_USD_QUARTERS,
  issues: [
    ...CIT_USD_QUARTERS.issues,
    { code: 'CIT_FCT_PAYMENTS_UNSTATED', message: 'synthetic' },
  ],
};
const inSheet = () =>
  as(SIGNED_IN.vnOwner, () =>
    answered({ setApprovalSettings: SAVED }, () =>
      h(
        CitQuartersSheet,
        { cit: IN_SHEET, fctSection: true },
        {
          'after-ledger': () =>
            h(FctPaymentsSection, {
              // Task w1215b (fc1 FU 5): USD-sized, as the USD sheet's.
              candidates: fctPayments(3, [], { usd: true }),
              source: NONE,
              year: '2026',
              account: '3334',
              currency: 'USD',
              owner: true,
              reload: () => Promise.resolve(),
            }),
        }
      )
    )
  );

export default defineEntry({
  id: 'fct-payments-section',
  title: 'CIT by quarter: payments of foreign contractors’ CIT',
  group: 'Statements',
  source: 'FctPaymentsSection.vue',
  about:
    'Vietnam (issue 128): the owner ticks the payments from 3334 that pay CIT withheld for a foreign contractor; they are left out of the company’s own quarters, the 80% and G2. The full list in date order, saved for the year. Here the save is answered from sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Nothing saved yet',
      render: section({ setApprovalSettings: SAVED }),
    },
    {
      id: 'saved-list',
      kind: 'other',
      label: 'A list saved',
      render: section(
        { setApprovalSettings: SAVED },
        { named: ['JV-SAMPLE-2002'] }
      ),
    },
    {
      id: 'none',
      kind: 'other',
      label: 'No payment could be one',
      render: section({ setApprovalSettings: SAVED }, { count: 0, named: [] }),
    },
    {
      id: 'after-year-end',
      kind: 'other',
      label: 'A payment after the year end, said on its row',
      render: section({ setApprovalSettings: SAVED }, { lateLast: true }),
    },
    {
      id: 'in-sheet',
      kind: 'other',
      label: 'After the ledger check, the issue linking here',
      alone: true,
      render: inSheet,
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the first payment',
      focus: '[data-test=fct-payments-row] input',
      render: section({ setApprovalSettings: SAVED }),
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'A viewer: read only',
      render: section(
        { setApprovalSettings: SAVED },
        { who: 'viewer', named: ['JV-SAMPLE-2001'] }
      ),
    },
    {
      id: 'saved',
      kind: 'other',
      label: 'Saved: the status',
      render: section({ setApprovalSettings: SAVED }, { act: SAVE }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving',
      render: section({ setApprovalSettings: WAITING }, { act: SAVE }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: section(
        { setApprovalSettings: refused(0, 'NETWORK', 'offline') },
        { act: SAVE }
      ),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Thirty payments, in Vietnamese',
      alone: true,
      render: section(
        { setApprovalSettings: SAVED },
        { count: 30, lang: 'vi' }
      ),
    },
  ],
});
