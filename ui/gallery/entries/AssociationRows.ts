import { h } from 'vue';
import AssociationRows from '../../src/components/AssociationRows.vue';
import type { AssociationSettings } from '../../src/lib/api';
import SettingsGroup from '../../src/components/ui/SettingsGroup.vue';
import { as, SIGNED_IN, steps } from '../as';
import { LONG_WORD } from '../demo';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

/**
 * Task set3 P3 (issue 142; Product/UX S2-1): an association's kind and its
 * late-fee rule, two change rows of Settings' Owners and members group
 * (they were AssociationCard and LateFeeRule, each with its own Save).
 */
const RULE = {
  graceDays: 15,
  amount: '25.00',
  percent: '10',
  minimumOverdue: null,
  item: 'Late fee',
  words: 'Late fee: 25.00 or 10% of the amount overdue, after 15 days.',
};
const SET: AssociationSettings = {
  associationKind: 'condominium',
  associationKindLabel: 'Condominium association',
  lateFeeRule: RULE,
  lateFeeItems: ['Late fee', 'Late charge'],
};
const SAVED = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0044',
};
const KIND: (string | [string, string])[] = [
  '#association-change',
  '[data-test=association-kind-choice][value=residential]',
  ['#association-reason', 'The board’s vote of 2026-11-30 (sample)'],
  '[data-row=association] [data-test=setting-save]',
];
const FEE_OPEN = ['#late-fee-change'];
const FEE_NONE: (string | [string, string])[] = [
  '#late-fee-change',
  '[data-test=late-fee-none]',
  ['#late-fee-reason', 'No late fees this year (sample)'],
  '[data-row=late-fee] [data-test=setting-save]',
];
const FEE_BAD: (string | [string, string])[] = [
  '#late-fee-change',
  ['#late-fee-amount', ''],
  ['#late-fee-percent', ''],
  ['#late-fee-reason', 'The board’s vote (sample)'],
  '[data-row=late-fee] [data-test=setting-save]',
];

const rows =
  (
    o: {
      now?: AssociationSettings;
      a?: Answers;
      act?: (string | [string, string])[];
      owner?: boolean;
      lang?: 'vi' | 'pl';
    } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.owner, lang: o.lang }, () =>
      answered(o.a ?? { setApprovalSettings: SAVED }, () =>
        steps(o.act ?? [], () =>
          h(
            SettingsGroup,
            { idBase: 'gallery-owners', title: 'Owners and members' },
            () =>
              h(AssociationRows, {
                association: o.now ?? SET,
                owner: o.owner ?? true,
                reload: () => Promise.resolve(true),
              })
          )
        )
      )
    );

export default defineEntry({
  id: 'association-rows',
  title: 'Settings: an association’s kind and late fees',
  group: 'Setup',
  source: 'AssociationRows.vue',
  about:
    'Two change rows in Settings’ Owners and members group, for an association. The kind (a condominium or a residential association) sets how the 1120-H preview measures the homes test; changing a kind set before says what each unit’s tick will then mean. The late-fee rule: no late fee, or a fee with its five fields, each error at its field; the governing-documents note first. With no item posting to 4200 there is nothing to set (no Change) unless a rule exists, which can then only be cleared. Saved with the row’s reason; here the saves are answered from sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A condominium with a late-fee rule',
      render: rows(),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Change on the kind, focused',
      focus: '#association-change',
      render: rows(),
    },
    {
      id: 'kind-change',
      kind: 'other',
      label: 'The other kind chosen: what the tick will mean',
      render: rows({
        act: [
          '#association-change',
          '[data-test=association-kind-choice][value=residential]',
        ],
      }),
    },
    {
      id: 'kind-saved',
      kind: 'other',
      label: 'The kind saved',
      render: rows({ act: KIND }),
    },
    {
      id: 'refused-not-association',
      kind: 'other',
      label: 'Refused: this company isn’t an association (in words)',
      render: rows({
        a: {
          setApprovalSettings: refused(
            422,
            'BUSINESS_RULE_VIOLATION',
            "The kind of association is for a homeowners' or condo association's books; this company isn't one (Settings, Type of organization).",
            { reason: 'NOT_AN_ASSOCIATION', field: 'associationKind' }
          ),
        },
        act: KIND,
      }),
    },
    {
      id: 'fee-open',
      kind: 'other',
      label: 'Late fees open: the note, no fee or a fee, the fields',
      render: rows({ act: FEE_OPEN }),
    },
    {
      id: 'fee-open-no-rule',
      kind: 'other',
      // task set3 P3b (Product/UX P3a S3-1): the choice in force.
      label:
        'No rule yet: Change opens on “no late fee”; the fields once a fee is picked',
      render: rows({ now: { ...SET, lateFeeRule: null }, act: FEE_OPEN }),
    },
    {
      id: 'fee-first-rule',
      kind: 'other',
      label: 'No rule yet, “charge a late fee” picked: the fields',
      render: rows({
        now: { ...SET, lateFeeRule: null },
        act: [...FEE_OPEN, '[data-test=late-fee-charge]'],
      }),
    },
    {
      id: 'fee-field-error',
      kind: 'other',
      label: 'No flat fee and no percent: said at the field, the row open',
      render: rows({ act: FEE_BAD }),
    },
    {
      id: 'fee-cleared',
      kind: 'other',
      label: 'No late fee chosen and saved: the rule cleared',
      render: rows({ act: FEE_NONE }),
    },
    {
      id: 'no-item',
      kind: 'other',
      label: 'No item posts to 4200 and no rule: no Change, how to get one',
      render: rows({ now: { ...SET, lateFeeRule: null, lateFeeItems: [] } }),
    },
    {
      id: 'no-item-rule',
      kind: 'other',
      label: 'No item, but a rule: Change opens with only “no late fee”',
      render: rows({ now: { ...SET, lateFeeItems: [] }, act: FEE_OPEN }),
    },
    {
      id: 'reader',
      kind: 'other',
      label: 'Not the owner: read only',
      render: rows({ owner: false }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving the kind',
      render: rows({ a: { setApprovalSettings: WAITING }, act: KIND }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: rows({
        a: { setApprovalSettings: refused(0, 'NETWORK', 'offline') },
        act: KIND,
      }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Polish, the fee fields open, a long item name',
      alone: true,
      render: rows({
        lang: 'pl',
        now: {
          ...SET,
          lateFeeItems: [`${LONG_WORD} ${LONG_WORD}`, 'Late fee'],
        },
        act: FEE_OPEN,
      }),
    },
  ],
  notApplicable: {
    disabled:
      'Only the owner gets Change; anyone else reads the rows (the reader state). Nothing in them is turned off.',
  },
});
