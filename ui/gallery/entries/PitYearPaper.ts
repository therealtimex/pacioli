import { h } from 'vue';
import PitYearPaper from '../../src/components/PitYearPaper.vue';
import { as, SIGNED_IN } from '../as';
import { LONG_SENTENCE } from '../demo';
import {
  MONTHS_2026,
  MONTHS_NO_AUGUST,
  PIT_YEAR_MANY,
  PIT_YEAR_MISSING,
} from '../sample/pitYear';
import { defineEntry } from '../types';

/** The page hides `.pit-year-paper` on screen; here it is shown as printed. */
const paper =
  (o: {
    ret?: typeof PIT_YEAR_MISSING;
    used?: string[];
    missing?: string[];
    company?: string;
    lang?: 'vi';
  }) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang: o.lang }, () =>
      h(
        'div',
        {
          class: 'overflow-x-auto bg-surface p-4',
          role: 'region',
          tabindex: 0,
          'aria-label': 'The printed year (sample)',
        },
        [
          h(PitYearPaper, {
            ret: o.ret ?? PIT_YEAR_MISSING,
            used: o.used ?? MONTHS_NO_AUGUST,
            missing: o.missing ?? ['2026-08'],
            filed: { '2026-Q3': '11000000' },
            companyName: o.company ?? 'Sample Co (sample)',
          }),
        ]
      )
    );

export default defineEntry({
  id: 'pit-year-paper',
  title: 'PIT returns: the year as printed',
  group: 'Statements',
  source: 'PitYearPaper.vue',
  about:
    'What Print gives for 05/QTT-TNCN (issue 109): the form on a portrait page, then annex 05-1 with every employee on landscape pages, with the preview sentence. Hidden on screen; shown here as printed.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'August not pasted',
      render: paper({}),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      render: paper({ lang: 'vi' }),
    },
    {
      id: 'many',
      kind: 'other',
      label: '63 people: every one printed',
      render: paper({ ret: PIT_YEAR_MANY, used: MONTHS_2026, missing: [] }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long company name',
      render: paper({ company: LONG_SENTENCE }),
    },
  ],
  notApplicable: {
    focus: 'Paper: nothing takes focus.',
    disabled: 'Paper.',
    loading: 'Printed from a return that is shown.',
    error: 'Printed from a return that is shown.',
  },
});
