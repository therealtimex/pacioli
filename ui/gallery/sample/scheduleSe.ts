/**
 * issue 177 (task us3): synthetic Schedule SE previews for the gallery and
 * the page spec (shared rule 9: no real company), as
 * get_schedule_se_preview returns them (made with the tool itself on
 * synthetic books), without the parts the page doesn't show.
 */
import type { ScheduleSe } from '../../src/lib/scheduleSe';

const RATES: ScheduleSe['rates'] = {
  netEarnings: '92.35%',
  socialSecurity: '12.4%',
  medicare: '2.9%',
  floor: '400.00',
  wageBase: '184500.00',
};
const LEAVES_OUT: ScheduleSe['leavesOut'] = [
  {
    item: 'wages',
    note: 'Wages from a job: they use up part of the year’s social security maximum first (lines 8a to 9), so the social security part can be lower.',
  },
  {
    item: 'other-businesses',
    note: 'Other businesses, farms and partnerships of the same person: one Schedule SE combines them, so a loss in one reduces the others, and the $400 test is on the total.',
  },
  {
    item: 'spouse',
    note: 'A spouse’s business: each spouse has their own Schedule SE, and a business the two run together may be split between them.',
  },
  {
    item: 'additional-medicare',
    note: 'The 0.9% Additional Medicare Tax (Form 8959): it can apply when wages and self-employment earnings together are over $250,000 (married filing jointly), $125,000 (married filing separately) or $200,000 (others).',
  },
  {
    item: 'church',
    note: 'Church employee income, and the rules for ministers and members of religious orders.',
  },
  {
    item: 'optional-methods',
    note: 'The farm and nonfarm optional methods (Part II).',
  },
  {
    item: 'line-31',
    note: 'What the preparer still changes on line 31: the business use of the home (line 30) isn’t taken off, and depreciation is the books’ figure, not the tax figure.',
  },
  {
    item: 'not-subject',
    note: 'Income on Schedule C that self-employment tax doesn’t apply to: a statutory employee’s, and a notary public’s fees.',
  },
];
const SOURCE: ScheduleSe['source'] = { checkedOn: '2026-12-15' };

/** 91,000.00 of profit to July 20: the third payment is next. */
export const SCHEDULE_SE_TAX: ScheduleSe = {
  status: 'preview',
  complete: true,
  year: '2026',
  fromDate: '2026-01-01',
  asOf: '2026-07-20',
  currency: 'USD',
  outcome: 'tax',
  line31: '91000.00',
  netEarnings: '84038.50',
  socialSecurity: '10420.77',
  medicare: '2437.12',
  selfEmploymentTax: '12857.89',
  deductibleHalf: '6428.95',
  unplaced: null,
  rates: RATES,
  leavesOut: LEAVES_OUT,
  estimatedTax: {
    today: '2026-07-20',
    dates: [
      { payment: 1, due: '2026-04-15', state: 'passed' },
      { payment: 2, due: '2026-06-15', state: 'passed' },
      { payment: 3, due: '2026-09-15', state: 'next' },
      { payment: 4, due: '2027-01-15', state: 'later' },
    ],
  },
  source: SOURCE,
};

/** The same books read in January 2027: the year has ended. */
export const SCHEDULE_SE_PAST: ScheduleSe = {
  status: 'preview',
  complete: true,
  year: '2026',
  fromDate: '2026-01-01',
  asOf: '2026-12-31',
  currency: 'USD',
  outcome: 'tax',
  line31: '91000.00',
  netEarnings: '84038.50',
  socialSecurity: '10420.77',
  medicare: '2437.12',
  selfEmploymentTax: '12857.89',
  deductibleHalf: '6428.95',
  unplaced: null,
  rates: RATES,
  leavesOut: LEAVES_OUT,
  estimatedTax: {
    today: '2027-01-10',
    dates: [
      { payment: 1, due: '2026-04-15', state: 'passed' },
      { payment: 2, due: '2026-06-15', state: 'passed' },
      { payment: 3, due: '2026-09-15', state: 'passed' },
      { payment: 4, due: '2027-01-15', state: 'next' },
    ],
  },
  source: SOURCE,
};

/** 250,000.00: social security stops at the wage base. */
export const SCHEDULE_SE_CAPPED: ScheduleSe = {
  status: 'preview',
  complete: true,
  year: '2026',
  fromDate: '2026-01-01',
  asOf: '2026-10-05',
  currency: 'USD',
  outcome: 'tax',
  line31: '250000.00',
  netEarnings: '230875.00',
  socialSecurity: '22878.00',
  medicare: '6695.38',
  selfEmploymentTax: '29573.38',
  deductibleHalf: '14786.69',
  unplaced: null,
  rates: RATES,
  leavesOut: LEAVES_OUT,
  estimatedTax: {
    today: '2026-10-05',
    dates: [
      { payment: 1, due: '2026-04-15', state: 'passed' },
      { payment: 2, due: '2026-06-15', state: 'passed' },
      { payment: 3, due: '2026-09-15', state: 'passed' },
      { payment: 4, due: '2027-01-15', state: 'next' },
    ],
  },
  source: SOURCE,
};

/** Nothing earned yet, in February. */
export const SCHEDULE_SE_NONE: ScheduleSe = {
  status: 'preview',
  complete: true,
  year: '2026',
  fromDate: '2026-01-01',
  asOf: '2026-02-10',
  currency: 'USD',
  outcome: 'no-profit',
  line31: '0.00',
  netEarnings: null,
  socialSecurity: null,
  medicare: null,
  selfEmploymentTax: null,
  deductibleHalf: null,
  unplaced: null,
  rates: RATES,
  leavesOut: LEAVES_OUT,
  estimatedTax: {
    today: '2026-02-10',
    dates: [
      { payment: 1, due: '2026-04-15', state: 'next' },
      { payment: 2, due: '2026-06-15', state: 'later' },
      { payment: 3, due: '2026-09-15', state: 'later' },
      { payment: 4, due: '2027-01-15', state: 'later' },
    ],
  },
  source: SOURCE,
};

/** 300.00: net earnings under $400. */
export const SCHEDULE_SE_UNDER: ScheduleSe = {
  status: 'preview',
  complete: true,
  year: '2026',
  fromDate: '2026-01-01',
  asOf: '2026-05-04',
  currency: 'USD',
  outcome: 'under-400',
  line31: '300.00',
  netEarnings: '277.05',
  socialSecurity: null,
  medicare: null,
  selfEmploymentTax: null,
  deductibleHalf: null,
  unplaced: null,
  rates: RATES,
  leavesOut: LEAVES_OUT,
  estimatedTax: {
    today: '2026-05-04',
    dates: [
      { payment: 1, due: '2026-04-15', state: 'passed' },
      { payment: 2, due: '2026-06-15', state: 'next' },
      { payment: 3, due: '2026-09-15', state: 'later' },
      { payment: 4, due: '2027-01-15', state: 'later' },
    ],
  },
  source: SOURCE,
};

/** 300.00, with 60,000.00 of income on no line. */
export const SCHEDULE_SE_UNDER_UNPLACED: ScheduleSe = {
  status: 'preview',
  complete: false,
  year: '2026',
  fromDate: '2026-01-01',
  asOf: '2026-05-05',
  currency: 'USD',
  outcome: 'under-400',
  line31: '300.00',
  netEarnings: '277.05',
  socialSecurity: null,
  medicare: null,
  selfEmploymentTax: null,
  deductibleHalf: null,
  unplaced: { accounts: 1, amount: '-60000.00' },
  rates: RATES,
  leavesOut: LEAVES_OUT,
  estimatedTax: {
    today: '2026-05-05',
    dates: [
      { payment: 1, due: '2026-04-15', state: 'passed' },
      { payment: 2, due: '2026-06-15', state: 'next' },
      { payment: 3, due: '2026-09-15', state: 'later' },
      { payment: 4, due: '2027-01-15', state: 'later' },
    ],
  },
  source: SOURCE,
};

/** A loss of 1,000.00, with the same income on no line. */
export const SCHEDULE_SE_LOSS_UNPLACED: ScheduleSe = {
  status: 'preview',
  complete: false,
  year: '2026',
  fromDate: '2026-01-01',
  asOf: '2026-05-06',
  currency: 'USD',
  outcome: 'no-profit',
  line31: '-1000.00',
  netEarnings: null,
  socialSecurity: null,
  medicare: null,
  selfEmploymentTax: null,
  deductibleHalf: null,
  unplaced: { accounts: 1, amount: '-60000.00' },
  rates: RATES,
  leavesOut: LEAVES_OUT,
  estimatedTax: {
    today: '2026-05-06',
    dates: [
      { payment: 1, due: '2026-04-15', state: 'passed' },
      { payment: 2, due: '2026-06-15', state: 'next' },
      { payment: 3, due: '2026-09-15', state: 'later' },
      { payment: 4, due: '2027-01-15', state: 'later' },
    ],
  },
  source: SOURCE,
};
