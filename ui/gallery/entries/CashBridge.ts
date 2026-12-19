import { h } from 'vue';
import CashBridge from '../../src/components/CashBridge.vue';
import type { Bridge, BridgeStep } from '../../src/lib/why';
import { as, SIGNED_IN } from '../as';
import { answered, refused, views, WAITING } from '../sampleApi';
import { defineEntry } from '../types';

/** One step, its accounts the step's own amount. */
const step = (
  line: string,
  label: string,
  amount: string,
  section = 'workingCapital'
): BridgeStep => ({
  kind: 'step',
  section,
  line,
  label,
  amount,
  accounts: [{ account: label, label: `${label} (sample)`, amount }],
});
const operating = (amount: string): BridgeStep => ({
  kind: 'subtotal',
  section: 'operating',
  line: 'operating',
  label: 'Net cash from operating activities',
  amount,
  accounts: [],
});
/**
 * get_cash_bridge's answer (view `cash-bridge`) for a wholesaler's month:
 * profit 6,650, customers owe 35,500 more, stock down 20,400, suppliers
 * waiting 8,450 more, so cash did not change (the figures of the issue 239
 * UI spec's fixture).
 */
const MONTH: Bridge = {
  fromDate: '2026-11-01',
  toDate: '2026-11-30',
  currency: 'USD',
  start: { line: 'netProfit', label: 'Net profit', amount: '6650.00' },
  steps: [
    step('receivables', 'Debtors', '-35500.00'),
    step('inventories', 'Stock In Hand', '20400.00'),
    step('payables', 'Creditors', '8450.00'),
    operating('0.00'),
  ],
  end: { line: 'netChange', label: 'Net change in cash', amount: '0.00' },
  cash: { opening: '0.00', openingBalances: null, closing: '0.00' },
  ties: { steps: true, cash: true, difference: '0.00' },
  reconciles: true,
  startDiffers: null,
  sentence: {
    parts: [
      { kind: 'start', amount: '6650.00' },
      { kind: 'end', amount: '0.00' },
      {
        kind: 'step',
        line: 'receivables',
        amount: '-35500.00',
        wordKey: 'receivables:-',
      },
      {
        kind: 'step',
        line: 'inventories',
        amount: '20400.00',
        wordKey: 'inventories:+',
      },
      {
        kind: 'step',
        line: 'payables',
        amount: '8450.00',
        wordKey: 'payables:+',
      },
    ],
  },
};
/** A Vietnamese company's year: many steps, and its B03 form named. */
const YEAR_VN: Bridge = {
  ...MONTH,
  fromDate: '2026-01-01',
  toDate: '2026-12-31',
  currency: 'VND',
  start: { ...MONTH.start, amount: '420000000' },
  steps: [
    step('depreciation', '214 Hao mòn TSCĐ', '96000000', 'adjustments'),
    step('receivables', '131 Phải thu khách hàng', '-310000000'),
    step('inventories', '156 Hàng hóa', '-85000000'),
    step('prepaid', '242 Chi phí trả trước', '12000000'),
    step('payables', '331 Phải trả người bán', '140000000'),
    step('taxes', '333 Thuế', '-18000000'),
    step('employees', '334 Phải trả người lao động', '9000000'),
    operating('264000000'),
    step('fixedAssets', '211 TSCĐ hữu hình', '-180000000', 'investing'),
    step('borrowings', '341 Vay', '-60000000', 'financing'),
  ],
  end: { ...MONTH.end, amount: '24000000' },
  sentence: {
    parts: [
      { kind: 'start', amount: '420000000' },
      { kind: 'end', amount: '24000000' },
      {
        kind: 'step',
        line: 'receivables',
        amount: '-310000000',
        wordKey: 'receivables:-',
      },
      {
        kind: 'step',
        line: 'fixedAssets',
        amount: '-180000000',
        wordKey: 'fixedAssets:-',
      },
      {
        kind: 'step',
        line: 'payables',
        amount: '140000000',
        wordKey: 'payables:+',
      },
      { kind: 'rest', amount: '-46000000', count: 6 },
    ],
  },
};
const BROKEN: Bridge = {
  ...MONTH,
  ties: { steps: false, cash: true, difference: '-120.00' },
  sentence: {
    parts: [{ kind: 'notTied', amount: '-120.00' }, ...MONTH.sentence.parts],
  },
};
const bridge = (
  answer: unknown,
  o: { who?: typeof SIGNED_IN.owner; lang?: 'vi' } = {}
) =>
  as({ ...(o.who ?? SIGNED_IN.owner), lang: o.lang }, () =>
    answered({ view: views({ 'cash-bridge': answer }) }, () =>
      h(CashBridge, { from: '', to: '' })
    )
  );

export default defineEntry({
  id: 'cash-bridge',
  title: 'Cash flow: from profit to cash',
  group: 'Statements',
  source: 'CashBridge.vue',
  about:
    'The cash flow page’s second tab (issue 239 round 4, view cash-bridge): one sentence in the page’s language, then the profit, each step that moved it to the change in cash (its accounts fold open), the operating subtotal and the change in cash. A bar on each step only, decoration, its width a share of the largest step; each step has “why?” (the drivers page, against the previous period). A tie that fails is the stop. In Vietnam, a line on how B03 differs and a link to the forms page’s B03.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A month: profit 6,650, cash unchanged, three steps',
      render: () => bridge({ cashBridge: MONTH, b03Form: null }),
    },
    {
      id: 'vn-year',
      kind: 'long',
      label:
        'A Vietnamese year in Vietnamese: ten steps, the B03 line and link',
      render: () =>
        bridge(
          { cashBridge: YEAR_VN, b03Form: 'VN-B03-DNN' },
          { who: SIGNED_IN.vnOwner, lang: 'vi' }
        ),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the first step’s why?',
      focus: '[data-test=bridge-why]',
      render: () => bridge({ cashBridge: MONTH, b03Form: null }),
    },
    {
      id: 'broken',
      kind: 'other',
      label: 'The steps don’t tie to the change in cash: the stop',
      render: () => bridge({ cashBridge: BROKEN, b03Form: null }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Reading the bridge',
      render: () => bridge(WAITING),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The read failed: Try again',
      render: () =>
        bridge(refused(503, 'UNAVAILABLE', 'The server is busy (sample).')),
    },
  ],
  notApplicable: {
    disabled: 'A read-only statement: nothing in it is ever disabled.',
  },
});
