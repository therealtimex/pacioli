import { h } from 'vue';
import PitYearSheet from '../../src/components/PitYearSheet.vue';
import type { PitYear } from '../../src/lib/pitYear';
import { PAGE_WIDTHS } from '../../src/lib/nav';
import { as, SIGNED_IN } from '../as';
import { inShell } from '../screenShell';
import { defineEntry } from '../types';
import {
  MONTHS_2026,
  MONTHS_NO_AUGUST,
  PIT_YEAR_MANY,
  PIT_YEAR_MISSING,
  PIT_YEAR_USD,
  PIT_YEAR_WHOLE,
} from '../sample/pitYear';

const sheet = (
  ret: PitYear,
  o: {
    used?: string[];
    missing?: string[];
    filed?: Record<string, string>;
    lang?: 'vi';
  } = {}
) =>
  as({ ...SIGNED_IN.vnOwner, lang: o.lang }, () =>
    h(PitYearSheet, {
      ret,
      used: o.used ?? MONTHS_2026,
      missing: o.missing ?? [],
      filed: o.filed ?? {},
    })
  );
/** August not pasted; Q3 filed 1m short, Q2 typed wrong. */
const missing = (ret: PitYear, lang?: 'vi') =>
  sheet(ret, {
    lang,
    used: MONTHS_NO_AUGUST,
    missing: ['2026-08'],
    filed: {
      '2026-Q1': '18000000',
      '2026-Q2': '18tr',
      '2026-Q3': '11000000',
    },
  });
/** A long, unbroken code (it wraps). */
const LONG: PitYear = {
  ...PIT_YEAR_WHOLE,
  annex: {
    ...PIT_YEAR_WHOLE.annex,
    rows: [
      {
        ...PIT_YEAR_WHOLE.annex.rows[0],
        code: 'NV-0001-PHONG-KE-TOAN-TONG-HOP',
      },
      ...PIT_YEAR_WHOLE.annex.rows.slice(1),
    ],
  },
};

export default defineEntry({
  id: 'pit-year-sheet',
  title: 'PIT return for the year 05/QTT-TNCN',
  group: 'Statements',
  source: 'PitYearSheet.vue',
  about:
    'Vietnam’s yearly return of personal income tax withheld from wages, 05/QTT-TNCN with annex 05-1, a preview (issue 109, task vn11): what to look at, the form, the four quarters against what was filed (typed on the page, never sent), the tie to 3335, and the residents by anonymous code, ten first.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A whole year that ties: nothing to look at',
      render: () => sheet(PIT_YEAR_WHOLE),
    },
    {
      id: 'default-vi',
      kind: 'other',
      label: 'A whole year, in Vietnamese',
      render: () => sheet(PIT_YEAR_WHOLE, { lang: 'vi' }),
    },
    {
      id: 'missing',
      kind: 'other',
      label:
        'August not pasted, Q3 filed 1m short, Q2 not an amount (18tr), one non-resident',
      render: () => missing(PIT_YEAR_MISSING),
    },
    {
      id: 'many',
      kind: 'other',
      label: '62 residents: the first ten, totals for all',
      render: () => sheet(PIT_YEAR_MANY),
    },
    {
      id: 'many-vi',
      kind: 'other',
      label: '62 residents, in Vietnamese',
      render: () => sheet(PIT_YEAR_MANY, { lang: 'vi' }),
    },
    {
      id: 'on-page',
      kind: 'other',
      label:
        'On the page, in the app: 72 rem with the menu (the annex’s eight columns fit at 1280)',
      render: () =>
        inShell(
          {
            who: SIGNED_IN.vnOwner,
            route: '/pit-return?period=2026&region=I',
            pageWidth: PAGE_WIDTHS['pit-return'],
          },
          () =>
            h(PitYearSheet, {
              ret: PIT_YEAR_MANY,
              used: MONTHS_2026,
              missing: [],
              filed: {},
            })
        ),
    },
    {
      id: 'missing-vi',
      kind: 'other',
      label: 'The same, in Vietnamese',
      render: () => missing(PIT_YEAR_MISSING, 'vi'),
    },
    {
      id: 'usd-books',
      kind: 'other',
      label: 'Books in dollars: the form in VND, the ledger tie in USD',
      render: () => missing(PIT_YEAR_USD),
    },
    {
      id: 'usd-books-vi',
      kind: 'other',
      label: 'Books in dollars, in Vietnamese',
      render: () => missing(PIT_YEAR_USD, 'vi'),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'A filed amount, focused',
      render: () => missing(PIT_YEAR_MISSING),
      focus: '[data-test="pit-filed-2026-Q3"]',
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long, unbroken code (it wraps)',
      render: () => sheet(LONG),
    },
  ],
  notApplicable: {
    disabled: 'Nothing to act on but links, the filed amounts and “Show all”.',
    loading: 'Shown once the page has read the return, never on its own.',
    error:
      'The page says what is wrong with the pasted runs, line by line, and the view’s refusals above the sheet.',
  },
});
