import type { HouseholdMethods } from '../../src/lib/householdMethods';

/**
 * issue 112 (task vn12): a made-up household's income tax by each method, as
 * the server gives it. Figures worked out in
 * agent-tools/tests/testHouseholdMethods112.spec.ts.
 */
const GOODS = {
  en: 'Trade (goods)',
  vi: 'Phân phối, cung cấp hàng hóa',
  pl: 'Handel towarami',
};
const FOOD = {
  en: 'Production, transport, services with goods (food and drink)',
  vi: 'Sản xuất, vận tải, dịch vụ có gắn với hàng hóa (ăn uống)',
  pl: 'Produkcja, transport, usługi z towarami (gastronomia)',
};

/** 2026, whole: 2 billion of goods, 1.7 billion of costs. */
export const METHODS_2026: HouseholdMethods = {
  year: 2026,
  asOf: '2026-12-31',
  inProgress: false,
  status: 'revenuePercent',
  revenue: '2000000000.00',
  under: false,
  vat: '20000000.00',
  reductionPercent: '30',
  onRevenue: {
    missing: null,
    noGroup: [],
    noLine: null,
    figures: {
      takenOff: '1000000000.00',
      taxed: '1000000000.00',
      groups: [
        {
          group: 'goods',
          words: GOODS,
          percent: '0.5',
          revenue: '2000000000.00',
          takenOff: '1000000000.00',
          pit: '5000000.00',
        },
      ],
      pit: '5000000.00',
      reduction: '1500000.00',
      result: '3500000.00',
    },
  },
  onIncome: {
    missing: null,
    costs: '1700000000.00',
    outsideCosts: '0.00',
    monthsWithoutCosts: ['2026-02', '2026-03', '2026-07'],
    same: false,
    readings: [
      {
        id: 'noAllowance',
        takenOff: '0.00',
        income: '300000000.00',
        percent: '15',
        pit: '45000000.00',
        reduction: '13500000.00',
        result: '31500000.00',
      },
      {
        id: 'allowance',
        takenOff: '1000000000.00',
        income: '-700000000.00',
        percent: '15',
        pit: '0.00',
        reduction: '0.00',
        result: '0.00',
      },
    ],
  },
  choice: {
    year: 2027,
    madeThrough: 2026,
    holdsYears: 2,
    rule: 'choice',
    firstReturnDue: '2027-04-30',
    revenueBefore: '2000000000.00',
    revenueSoFar: false,
  },
};

/** 17 December 2026: the year before 2027 still runs, under 3 billion. */
export const METHODS_DECEMBER: HouseholdMethods = {
  ...METHODS_2026,
  asOf: '2026-12-17',
  inProgress: true,
  choice: { ...METHODS_2026.choice, revenueSoFar: true },
};

/** 12 billion: no reduction, and 2027 on income only. */
export const METHODS_OVER: HouseholdMethods = {
  ...METHODS_2026,
  revenue: '12000000000.00',
  vat: '165000000.00',
  reductionPercent: null,
  onRevenue: {
    missing: null,
    noGroup: [],
    noLine: null,
    // Food 3,000 (1.5 %) covers the 1 billion: 2,000 × 1.5 % = 30; goods
    // 9,000 × 0.5 % = 45.
    figures: {
      takenOff: '1000000000.00',
      taxed: '11000000000.00',
      groups: [
        {
          group: 'goods',
          words: GOODS,
          percent: '0.5',
          revenue: '9000000000.00',
          takenOff: '0.00',
          pit: '45000000.00',
        },
        {
          group: 'production',
          words: FOOD,
          percent: '1.5',
          revenue: '3000000000.00',
          takenOff: '1000000000.00',
          pit: '30000000.00',
        },
      ],
      pit: '75000000.00',
      reduction: '0.00',
      result: '75000000.00',
    },
  },
  onIncome: {
    missing: null,
    costs: '10000000000.00',
    outsideCosts: '45000000.00',
    monthsWithoutCosts: [],
    same: false,
    readings: [
      {
        id: 'noAllowance',
        takenOff: '0.00',
        income: '2000000000.00',
        percent: '17',
        pit: '340000000.00',
        reduction: '0.00',
        result: '340000000.00',
      },
      {
        id: 'allowance',
        takenOff: '1000000000.00',
        income: '1000000000.00',
        percent: '17',
        pit: '170000000.00',
        reduction: '0.00',
        result: '170000000.00',
      },
    ],
  },
  choice: {
    ...METHODS_2026.choice,
    rule: 'incomeOnly',
    revenueBefore: '12000000000.00',
    limit: '10000000000',
  },
};

/** No figure by either: a line with no sector group, and no costs. */
export const METHODS_MISSING: HouseholdMethods = {
  ...METHODS_2026,
  vat: null,
  onRevenue: {
    missing: 'noGroup',
    noGroup: ['Bán hàng'],
    noLine: null,
    figures: null,
  },
  onIncome: {
    missing: 'noCosts',
    costs: '0.00',
    outsideCosts: '0.00',
    monthsWithoutCosts: [],
    same: false,
    readings: null,
  },
};

/** A loss: no tax by both readings, so one figure and nothing unconfirmed. */
export const METHODS_LOSS: HouseholdMethods = {
  ...METHODS_2026,
  onIncome: {
    ...METHODS_2026.onIncome,
    costs: '2100000000.00',
    monthsWithoutCosts: [],
    same: true,
    readings: [
      {
        id: 'noAllowance',
        takenOff: '0.00',
        income: '-100000000.00',
        percent: '15',
        pit: '0.00',
        reduction: '0.00',
        result: '0.00',
      },
      {
        id: 'allowance',
        takenOff: '1000000000.00',
        income: '-1100000000.00',
        percent: '15',
        pit: '0.00',
        reduction: '0.00',
        result: '0.00',
      },
    ],
  },
  choice: {
    ...METHODS_2026.choice,
    rule: 'locked',
    freeFrom: '2028-01-01',
  },
};

/** January 2027: 400 million so far. */
export const METHODS_SO_FAR: HouseholdMethods = {
  ...METHODS_2026,
  year: 2027,
  asOf: '2027-01-15',
  inProgress: true,
  revenue: '400000000.00',
  under: true,
  vat: '0.00',
};
