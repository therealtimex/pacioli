import { h } from 'vue';
import type { VNodeChild } from 'vue';
import VndStatementRates from '../../src/components/VndStatementRates.vue';
import type { StatementRatesView } from '../../src/lib/vndStatements';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

const NEEDS: StatementRatesView['needs'] = [
  { input: 'closingRate', words: '', forms: ['VN-B01-DN'] },
  {
    input: 'averageRate',
    words: '',
    forms: ['VN-B01-DN', 'VN-B02-DN', 'VN-B03-DN'],
  },
  { input: 'openingRate', words: '', forms: ['VN-B03-DN'] },
  { input: 'comparativeAverageRate', words: '', forms: ['VN-B01-DN'] },
  {
    input: 'spotRates',
    words: '',
    date: '2026-01-05',
    usd: '10000.00',
    forms: ['VN-B01-DN'],
  },
  {
    input: 'spotRates',
    words: '',
    date: '2026-08-10',
    usd: '2500.00',
    forms: ['VN-B01-DN'],
  },
  {
    input: 'equityAtStart',
    words: '',
    account: '41111',
    usd: '120000.00',
    forms: ['VN-B01-DN'],
  },
  {
    input: 'equityAtStart',
    words: '',
    account: '4212',
    usd: '18450.75',
    forms: ['VN-B01-DN'],
  },
];
const NOTHING_SAVED: StatementRatesView = {
  fiscalYear: { fromDate: '2026-01-01', toDate: '2026-12-31' },
  ended: true,
  years: [{ fromDate: '2026-01-01', toDate: '2026-12-31' }],
  firstEnds: null,
  booksCurrency: 'USD',
  needs: NEEDS,
  missing: NEEDS,
  complete: false,
  forms: [],
  saved: { used: [], savedOn: null, replacedOn: null, earlier: [] },
};
/** The largest figures the books can bring. */
const LARGE: StatementRatesView = {
  ...NOTHING_SAVED,
  needs: NEEDS.map((n) => (n.usd ? { ...n, usd: '987654321098.76' } : n)),
  missing: NEEDS.map((n) => (n.usd ? { ...n, usd: '987654321098.76' } : n)),
};
/** Part saved, the opening and comparative rates the year before's. */
const PART_SAVED: StatementRatesView = {
  ...NOTHING_SAVED,
  missing: NEEDS.filter(
    (n) => n.input === 'equityAtStart' || n.date === '2026-08-10'
  ),
  saved: {
    used: [
      { input: 'closingRate', key: '', value: '26200', savedOn: '2027-01-12' },
      {
        input: 'averageRate',
        key: '',
        value: '25810.5',
        savedOn: '2027-01-12',
      },
      {
        input: 'openingRate',
        key: '',
        value: '25450',
        savedOn: '2026-01-20',
        fromYearBefore: true,
      },
      {
        input: 'comparativeAverageRate',
        key: '',
        value: '24900',
        savedOn: '2026-01-20',
        fromYearBefore: true,
      },
      {
        input: 'spotRates',
        key: '2026-01-05',
        value: '25080',
        savedOn: '2027-01-12',
      },
    ],
    savedOn: '2027-01-12',
    replacedOn: null,
    earlier: [],
  },
};
const COMPLETE: StatementRatesView = {
  ...PART_SAVED,
  missing: [],
  complete: true,
  saved: {
    ...PART_SAVED.saved,
    used: [
      ...PART_SAVED.saved.used,
      {
        input: 'spotRates',
        key: '2026-08-10',
        value: '25990',
        savedOn: '2027-01-14',
      },
      {
        input: 'equityAtStart',
        key: '41111',
        value: '3054000000',
        savedOn: '2027-01-14',
      },
      {
        input: 'equityAtStart',
        key: '4212',
        value: '469575000',
        savedOn: '2027-01-14',
      },
    ],
    savedOn: '2027-01-14',
    replacedOn: '2027-01-12',
    earlier: [
      { input: 'closingRate', key: '', value: '2620', savedOn: '2027-01-10' },
    ],
  },
};

/** Issue 111 C3: equity at the start from last year's statement. */
const Y25 = { fromDate: '2025-01-01', toDate: '2025-12-31' };
const EQUITY = NEEDS.filter((n) => n.input === 'equityAtStart');
const WORKED_OUT: StatementRatesView = {
  ...PART_SAVED,
  missing: PART_SAVED.missing.filter((n) => n.input !== 'equityAtStart'),
  saved: {
    ...PART_SAVED.saved,
    used: [
      ...PART_SAVED.saved.used.filter((u) => u.input !== 'equityAtStart'),
      ...EQUITY.map((n, i) => ({
        input: 'equityAtStart' as const,
        key: n.account!,
        value: ['3054000000', '462480000'][i] ?? '0',
        savedOn: null,
        fromStatement: Y25,
      })),
    ],
  },
};
const DIFFERS: StatementRatesView = {
  ...PART_SAVED,
  missing: PART_SAVED.missing.filter((n) => n.input !== 'equityAtStart'),
  saved: {
    ...PART_SAVED.saved,
    used: [
      ...PART_SAVED.saved.used.filter((u) => u.input !== 'equityAtStart'),
      {
        input: 'equityAtStart',
        key: EQUITY[0].account!,
        value: '3000000000',
        savedOn: '2026-12-10',
        workedOut: '3054000000',
      },
      {
        input: 'equityAtStart',
        key: EQUITY[1].account!,
        value: '462480000',
        savedOn: '2026-12-10',
      },
    ],
  },
};
const CHAIN_STOPS: StatementRatesView = {
  ...NOTHING_SAVED,
  missing: NOTHING_SAVED.missing.map((n) =>
    n.input === 'equityAtStart'
      ? { ...n, chainStops: { fromDate: '2025-01-01', toDate: '2025-12-31' } }
      : n
  ),
  chainStops: { fromDate: '2025-01-01', toDate: '2025-12-31' },
  // Sweep 12-19 item 30: the page offers 2025, so the line opens it.
  years: [
    ...NOTHING_SAVED.years,
    { fromDate: '2025-01-01', toDate: '2025-12-31' },
  ],
};

const section =
  (
    view: StatementRatesView,
    o: { typed?: Record<string, string>; changing?: boolean } = {},
    who = SIGNED_IN.vnOwner,
    lang?: 'en' | 'vi' | 'pl'
  ) =>
  (): VNodeChild =>
    as({ ...who, lang }, () =>
      h(VndStatementRates, {
        view,
        typed: o.typed ?? {},
        changing: !!o.changing,
      })
    );

export default defineEntry({
  id: 'vnd-statement-rates',
  title: 'Statements in VND: the year’s rates',
  group: 'Statements',
  source: 'VndStatementRates.vue',
  about:
    'Issue 111 C2: on the forms page in VND, a fiscal year’s rates asked once for B01-DN, B02-DN and B03-DN, in the form’s place. Fields only for what’s missing, what’s saved listed above them (the year before’s marked), the figure read back under each field, a doubt when a rate is far from the year’s others, and how many are still missing. Change opens them all, with the earlier rates and a note for statements already printed. Anyone but the owner sees what’s missing, by name.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Nothing saved yet (English)',
      render: section(NOTHING_SAVED, {}, SIGNED_IN.vnOwner, 'en'),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the first rate',
      focus: '[data-test="vnd-input-closingRate|"]',
      render: section(NOTHING_SAVED, {}, SIGNED_IN.vnOwner, 'en'),
    },
    {
      id: 'long',
      kind: 'long',
      label:
        'The largest figures: 15-digit đồng, books in the hundreds of millions (Vietnamese)',
      render: section(
        LARGE,
        {
          typed: {
            'equityAtStart|41111': '999.999.999.999.999',
            'equityAtStart|4212': '123.456.789.012.345',
            'spotRates|2026-08-10': '25.990',
          },
        },
        SIGNED_IN.vnOwner,
        'vi'
      ),
    },
    {
      id: 'part-vi',
      kind: 'other',
      label: 'Part saved, the rest typed and read back (Vietnamese)',
      render: section(
        PART_SAVED,
        {
          typed: {
            'spotRates|2026-08-10': '25.990',
            'equityAtStart|41111': '3.054.000.000',
            'equityAtStart|4212': '46.957.500',
          },
        },
        SIGNED_IN.vnOwner,
        'vi'
      ),
    },
    {
      id: 'typed-wrong-pl',
      kind: 'error',
      label: 'Typed two ways and not whole đồng (Polish)',
      render: section(
        PART_SAVED,
        {
          typed: {
            'spotRates|2026-08-10': '25,990',
            'equityAtStart|41111': '3 054 000 000,5',
          },
        },
        SIGNED_IN.vnOwner,
        'pl'
      ),
    },
    {
      id: 'change',
      kind: 'other',
      label: 'Change: every rate, the earlier ones, the note',
      render: section(COMPLETE, { changing: true }, SIGNED_IN.vnOwner, 'en'),
    },
    {
      id: 'worked-out',
      kind: 'other',
      label: 'Equity at the start worked out from last year’s statement',
      render: section(WORKED_OUT, {}, SIGNED_IN.vnOwner, 'en'),
    },
    {
      id: 'differs-vi',
      kind: 'other',
      label: 'A saved figure that differs from last year’s end (Vietnamese)',
      render: section(DIFFERS, {}, SIGNED_IN.vnOwner, 'vi'),
    },
    {
      id: 'chain-stops',
      kind: 'other',
      label:
        'Not worked out: last year’s rates aren’t complete, with a link that opens that year',
      render: section(CHAIN_STOPS, {}, SIGNED_IN.vnOwner, 'en'),
    },
    {
      id: 'chain-stops-vi',
      kind: 'other',
      label: 'Not worked out, with the link to that year (Vietnamese)',
      render: section(CHAIN_STOPS, {}, SIGNED_IN.vnOwner, 'vi'),
    },
    {
      id: 'viewer',
      kind: 'other',
      label: 'A viewer: what’s missing, by name',
      render: section(PART_SAVED, {}, SIGNED_IN.viewer, 'en'),
    },
  ],
  notApplicable: {
    disabled:
      'Nothing is disabled: Save reads what is typed and says, at the field, what stops it.',
    loading:
      'The page reads the year’s rates before it draws this; while saving, Save shows it is busy (Button loading, in Base components).',
  },
});
