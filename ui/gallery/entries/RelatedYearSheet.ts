import { h } from 'vue';
import RelatedYearSheet from '../../src/components/RelatedYearSheet.vue';
import type { RelatedYear } from '../../src/lib/relatedYear';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import {
  PARENT,
  RELATED_2026,
  RELATED_CHECK,
  RELATED_NONE,
  RELATED_PLACED,
  RELATED_QUIET,
} from '../sample/relatedYear';
import { defineEntry } from '../types';

/** The day is fixed: "so far" changes once the year is over. */
const sheet =
  (
    r: RelatedYear,
    o: { asOf?: string; lang?: 'vi' | 'pl'; printing?: boolean } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang: o.lang }, () =>
      h(RelatedYearSheet, {
        r,
        asOf: o.asOf ?? '2027-02-10',
        printing: o.printing,
      })
    );
const LONG_NAME = `Holding ${LONG_WORD} (sample)`;
const LONG = JSON.parse(
  JSON.stringify(RELATED_2026).split(PARENT).join(LONG_NAME)
) as RelatedYear;

export default defineEntry({
  id: 'related-year-sheet',
  title: 'Transactions with related parties in a year',
  group: 'Statements',
  source: 'RelatedYearSheet.vue',
  about:
    'Vietnam’s related-party transactions of a year, for Appendix I of Decree 255/2026 (issue 111), a preview: what is left to place by hand at the top and in section 3 with its documents, the parties, what was sold and bought on the form’s own rows, the two sums of section II with their limits, and what isn’t counted. It never says the company is excused.',
  notApplicable: {
    disabled: 'A sheet to read: nothing in it can be off.',
    loading: 'The page shows the skeleton; the sheet has its data.',
    error: 'The page’s StateBlock shows it; the sheet has its data.',
  },
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'The year is over: services to split, and two with no row',
      render: sheet(RELATED_2026),
    },
    {
      id: 'so-far',
      kind: 'other',
      label: 'This year, so far',
      render: sheet(RELATED_2026, { asOf: '2026-12-17' }),
    },
    {
      id: 'placed',
      kind: 'other',
      label: 'Everything has its row',
      render: sheet(RELATED_PLACED),
    },
    {
      id: 'check',
      kind: 'other',
      label: 'Only a product that may be a service is left to check',
      render: sheet(RELATED_CHECK),
    },
    {
      id: 'quiet',
      kind: 'other',
      label: 'A related party with no transactions',
      render: sheet(RELATED_QUIET),
    },
    {
      id: 'empty',
      kind: 'other',
      label: 'No related party in the year',
      render: sheet(RELATED_NONE),
    },
    {
      id: 'printing',
      kind: 'other',
      label: 'As printed: every document listed',
      render: sheet(RELATED_2026, { printing: true }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on “See which documents”',
      focus: '[data-test=rel-year-left-link]',
      render: sheet(RELATED_2026),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long party name',
      render: sheet(LONG),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      render: sheet(RELATED_2026, { lang: 'vi' }),
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'In Polish',
      render: sheet(RELATED_2026, { lang: 'pl' }),
    },
  ],
});
