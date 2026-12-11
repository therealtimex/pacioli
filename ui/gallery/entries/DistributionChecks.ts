import { h } from 'vue';
import DistributionChecks from '../../src/components/DistributionChecks.vue';
import type { DistributionCheck } from '../../src/lib/distributionChecks';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

/** The tool's sources (named here, so the entry's own `source` is the first). */
const SRC = {
  proportion: 'IRC §1361(b)(1)(D)',
  wages: 'Form 1120-S instructions, line 7',
  aaa: 'Form 1120-S, Schedule M-2, column (a)',
  other: 'The tool’s source.',
};
const row = (o: Record<string, unknown> = {}) => ({
  party: 'Avery Sample',
  distributions: '6000.00',
  distributionPercent: '85.7143',
  sharePercent: '60.0000',
  difference: '25.7143',
  ...o,
});
const proportion = (
  status: string,
  rows: Record<string, unknown>[]
): DistributionCheck => ({
  check: 'proportion',
  status,
  words: 'The tool’s words.',
  source: SRC.proportion,
  details: {
    year: '2026-01-01',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    shareholders: rows,
  },
});
const LISTED: DistributionCheck[] = [
  proportion('listed', [
    row(),
    row({
      party: 'Blake Sample',
      distributions: '1000.00',
      distributionPercent: '14.2857',
      sharePercent: '40.0000',
      difference: '-25.7143',
    }),
  ]),
  {
    check: 'wages',
    status: 'listed',
    words: 'The tool’s words.',
    source: SRC.wages,
    details: {
      year: 2026,
      noPayroll: true,
      shareholders: [{ party: 'Blake Sample', payrollCode: null, wages: null }],
    },
  },
  {
    check: 'aaa',
    status: 'unknown',
    words: 'The tool’s words.',
    source: SRC.aaa,
    details: {
      year: '2026-01-01',
      aaa: null,
      after: null,
      why: 'The opening AAA isn’t stated.',
      toState: { setting: 'sCorpOpeningAAA' },
    },
  },
];
const CLEAR: DistributionCheck[] = [
  proportion('clear', [
    row({ distributionPercent: '60.0000', difference: '0.0000' }),
    row({
      party: 'Blake Sample',
      distributions: '4000.00',
      distributionPercent: '40.0000',
      sharePercent: '40.0000',
      difference: '0.0000',
    }),
  ]),
  {
    check: 'wages',
    status: 'clear',
    words: 'The tool’s words.',
    source: SRC.wages,
    details: {
      year: 2026,
      noPayroll: false,
      shareholders: [
        { party: 'Blake Sample', payrollCode: 'E002', wages: '52000.00' },
      ],
    },
  },
  {
    check: 'aaa',
    status: 'clear',
    words: 'The tool’s words.',
    source: SRC.aaa,
    details: {
      year: '2026-01-01',
      aaa: '9000.00',
      after: '8000.00',
      beyond: '0.00',
      opening: { amount: '0.00', by: 'stated' },
    },
  },
];

export default defineEntry({
  id: 'distribution-checks',
  title: 'Distribution checks',
  group: 'Document',
  source: 'DistributionChecks.vue',
  about:
    'issue 101 part 3 (Product/UX r203b S3-2): on a shareholder distribution’s approval page, under the ledger rows, the checks made when it was asked for: proportion to shares, wages, the AAA. For the tax preparer; they stop nothing and are not signed.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Out of proportion, no payroll, the AAA not known',
      render: () => h(DistributionChecks, { checks: LISTED, currency: 'USD' }),
    },
    {
      id: 'clear',
      kind: 'other',
      label: 'All three clear',
      render: () => h(DistributionChecks, { checks: CLEAR, currency: 'USD' }),
    },
    {
      id: 'unknown-check',
      kind: 'other',
      label: 'A check this page doesn’t know: the tool’s own words',
      render: () =>
        h(DistributionChecks, {
          checks: [
            {
              check: 'basis',
              status: 'listed',
              words:
                'A check the page has no words for shows the tool’s words as they are.',
              source: SRC.other,
              details: {},
            },
          ],
          currency: 'USD',
        }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long shareholder name, large figures',
      render: () =>
        h(DistributionChecks, {
          checks: [
            proportion('listed', [
              row({ party: LONG_WORD, distributions: '123456789.00' }),
              row({
                party: 'Blake Sample',
                distributions: '20576131.50',
                distributionPercent: '14.2857',
                sharePercent: '40.0000',
                difference: '-25.7143',
              }),
            ]),
          ],
          currency: 'USD',
        }),
    },
  ],
  notApplicable: {
    focus: 'Words and a table: nothing to focus or act on.',
    disabled: 'Nothing to act on.',
    loading: 'Shown with the approval’s data, never on its own.',
    error: 'The page shows its own errors.',
  },
});
