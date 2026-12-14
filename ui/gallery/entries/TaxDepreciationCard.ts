import { h } from 'vue';
import TaxDepreciationCard from '../../src/components/TaxDepreciationCard.vue';
import type { TaxDepreciationFrom } from '../../src/lib/form1120';
import { as, SIGNED_IN, steps } from '../as';
import { LONG_WORD } from '../demo';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

const SAVED_FIGURE = {
  amount: '7000.00',
  // A template literal: testDesign takes the entry's first quoted source as its component.
  source: `Form 4562, 2025, from our preparer (sample)`,
  savedOn: '2026-02-10',
  actionId: 'APA-0201',
};
const NONE: TaxDepreciationFrom = { from: 'none', saved: null, note: '' };
const SAVED: TaxDepreciationFrom = {
  from: 'saved',
  saved: SAVED_FIGURE,
  note: '',
};
const LINK_OVER_SAVED: TaxDepreciationFrom = {
  from: 'argument',
  saved: SAVED_FIGURE,
  note: '',
};
const LINK_ONLY: TaxDepreciationFrom = {
  from: 'argument',
  saved: null,
  note: '',
};
const LONG: TaxDepreciationFrom = {
  from: 'saved',
  saved: {
    ...SAVED_FIGURE,
    source: `Form 4562, 2025, ${LONG_WORD}, as amended by our preparer after the cost segregation study (sample)`,
  },
  note: '',
};

const ANSWER = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0202',
  taxDepreciationRequest: {
    taxYear: '2025',
    changed: true,
    actionId: 'APA-0202',
    saved: { amount: '6500.00', source: `Form 4562 (amended, sample)` },
    words: 'Saved.',
  },
};
/** Set: an amount and where it comes from, then Save. */
const SET: (string | [string, string])[] = [
  '[data-test=tax-dep-open]',
  ['#tax-dep-amount', '6,500.00'],
  ['#tax-dep-source', 'Form 4562 (amended, sample)'],
  '[data-test=tax-dep-save]',
];

const card =
  (
    a: Answers,
    o: {
      from?: TaxDepreciationFrom;
      figure?: string | null;
      owner?: boolean;
      sCorp?: boolean;
      act?: (string | [string, string])[];
      lang?: 'vi' | 'pl';
    } = {}
  ) =>
  () => {
    const from = o.from ?? NONE;
    const figure =
      o.figure !== undefined
        ? o.figure
        : from.from === 'saved'
        ? from.saved?.amount ?? null
        : null;
    return as(
      {
        ...(o.owner === false ? SIGNED_IN.viewer : SIGNED_IN.owner),
        lang: o.lang,
      },
      () =>
        answered(a, () =>
          steps(o.act ?? [], () =>
            h(TaxDepreciationCard, {
              year: '2025',
              line: o.sCorp ? '14' : '20',
              figure,
              from,
              currency: 'USD',
              owner: o.owner ?? true,
              sCorp: o.sCorp ?? false,
            })
          )
        )
    );
  };

export default defineEntry({
  id: 'tax-depreciation-card',
  title: 'Forms 1120 and 1120-S: tax depreciation for the year',
  group: 'Setup',
  source: 'TaxDepreciationCard.vue',
  about:
    'Above the Form 1120 (line 20) and Form 1120-S (line 14) sheet: which tax depreciation the year uses: the owner’s saved figure, one from the link for this view only, or none (the books’ depreciation). The owner sets or changes it in the card; with a figure saved, Change offers the books’ depreciation as the other choice, saved by the same Save. A named approver or viewer gets a one-off figure for this view instead. Here the saves are answered from sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Nothing saved: the books’ depreciation, and Set',
      render: card({ setApprovalSettings: ANSWER }),
    },
    {
      id: 'saved',
      kind: 'other',
      label: 'A figure saved: the figure first, where it comes from under it',
      render: card({ setApprovalSettings: ANSWER }, { from: SAVED }),
    },
    {
      id: 'link-over-saved',
      kind: 'other',
      label: 'A figure from the link over the saved one',
      render: card(
        { setApprovalSettings: ANSWER },
        { from: LINK_OVER_SAVED, figure: '7500.00' }
      ),
    },
    {
      id: 'link-only',
      kind: 'other',
      label: 'A figure from the link, nothing saved',
      render: card(
        { setApprovalSettings: ANSWER },
        { from: LINK_ONLY, figure: '7500.00' }
      ),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on Set',
      focus: '[data-test=tax-dep-open]',
      render: card({ setApprovalSettings: ANSWER }),
    },
    {
      id: 'set-open',
      kind: 'other',
      label: 'Set: the two fields, the amount takes focus',
      render: card(
        { setApprovalSettings: ANSWER },
        { act: ['[data-test=tax-dep-open]'] }
      ),
    },
    {
      id: 'change-s-corp',
      kind: 'other',
      label:
        'Form 1120-S, Change: a figure or the books’ depreciation, and the AAA line',
      render: card(
        { setApprovalSettings: ANSWER },
        { from: SAVED, sCorp: true, act: ['[data-test=tax-dep-open]'] }
      ),
    },
    {
      id: 'need-source',
      kind: 'other',
      label: 'Save without where it comes from: said at the field',
      render: card(
        { setApprovalSettings: ANSWER },
        {
          act: [
            '[data-test=tax-dep-open]',
            ['#tax-dep-amount', '6500'],
            '[data-test=tax-dep-save]',
          ],
        }
      ),
    },
    {
      id: 'saved-notice',
      kind: 'other',
      label: 'Saved: the notice takes focus',
      render: card({ setApprovalSettings: ANSWER }, { act: SET }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving',
      render: card({ setApprovalSettings: WAITING }, { act: SET }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: card(
        { setApprovalSettings: refused(0, 'NETWORK', 'offline') },
        { act: SET }
      ),
    },
    {
      id: 'viewer',
      kind: 'other',
      label: 'A named approver or viewer: a figure for this view, and Show',
      render: card({ setApprovalSettings: ANSWER }, { owner: false }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long source',
      render: card({ setApprovalSettings: ANSWER }, { from: LONG }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese, from the link over the saved figure',
      alone: true,
      render: card(
        { setApprovalSettings: ANSWER },
        { from: LINK_OVER_SAVED, figure: '7500.00', lang: 'vi' }
      ),
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'In Polish, Form 1120-S saved',
      alone: true,
      render: card(
        { setApprovalSettings: ANSWER },
        { from: SAVED, sCorp: true, lang: 'pl' }
      ),
    },
  ],
  notApplicable: {
    disabled:
      'Nothing is turned off: a named approver or viewer gets the one-off figure instead of Set (the viewer state).',
  },
});
