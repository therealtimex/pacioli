import { h } from 'vue';
import type {
  StockOffRow,
  StockOffRows,
  StockOffValue,
} from '../../../agent-tools/viewTypes';
import { STOCK_OFF_WORDS as W } from '../../../agent-tools/stockOffValueWords';
import StockOffValueNotice from '../../src/components/StockOffValueNotice.vue';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

/** Issues 208, 404: agent-tools/stockOffValue.ts. Made-up goods. */
type Words = StockOffRows['words'];
const fill = (w: Words, vars: Record<string, string>): Words => {
  const of = (s: string) =>
    s.replace(/\{(\w+)\}/g, (all, k: string) => vars[k] ?? all);
  return { en: of(w.en), vi: of(w.vi), pl: of(w.pl) };
};
const join = (...all: Words[]): Words => ({
  en: all.map((w) => w.en).join(' '),
  vi: all.map((w) => w.vi).join(' '),
  pl: all.map((w) => w.pl).join(' '),
});
const rows = (
  kind: 'noGoods' | 'belowNothing',
  count: number,
  row: Partial<StockOffRow> = {}
): StockOffRows => ({
  count,
  amount: `${count * 100000}.00`,
  words: fill(W[kind], {
    count: String(count),
    amount: `${count * 100}.000 đồng`,
    date: '31/12/2026',
  }),
  rows: Array.from({ length: count }, (_, i) => ({
    item: `Ghế gỗ mẫu ${i + 1}`,
    location: 'Kho Hà Nội',
    quantity: 0,
    value: '100000.00',
    elsewhere: ['Kho Đà Nẵng'],
    ...row,
  })),
});
const below = rows('belowNothing', 1, {
  item: 'Bàn mẫu',
  quantity: 1,
  value: '-50000.00',
  elsewhere: undefined,
});
const movements: StockOffValue['notInAccounts'] = {
  difference: '300000.00',
  explained: '300000.00',
  count: 1,
  oneWayMovements: [
    {
      name: 'SMOV-1007',
      date: '2026-11-05',
      movementType: 'MaterialIssue',
      line: 1,
      item: 'Ghế gỗ mẫu 1',
      quantity: 3,
      fromLocation: 'Kho Hà Nội',
      toLocation: 'Kho Đà Nẵng',
    },
  ],
  words: join(
    fill(W.differ, { date: '31/12/2026', difference: '300.000 đồng' }),
    fill(W.issues, { names: 'SMOV-1007' })
  ),
  steps: join(W.issuesSteps, W.closedFirst),
};
const show = (stock: Omit<StockOffValue, 'date' | 'currency' | 'ask'>) =>
  h(StockOffValueNotice, {
    stock: {
      date: '2026-12-31',
      currency: 'VND',
      ask: stock.wayOut ? join(W.ask, W.notEntryAlone) : W.askMonth,
      ...stock,
    },
  });
const ALL = {
  noGoods: rows('noGoods', 2),
  belowNothing: below,
  wayOut: W.wayOut,
  notInAccounts: movements,
};
const LEFT = {
  noGoods: { ...rows('noGoods', 1), leftSince: undefined },
  belowNothing: {
    ...below,
    leftSince: 1,
    rows: below.rows.map((r) => ({
      ...r,
      leftSince: { units: 11, asOf: '2027-01-20', quantity: 0, value: '0.00' },
    })),
  },
  leftSince: fill(W.leftSince, { date: '31/12/2026' }),
  wayOut: join(W.otherLines, W.wayOut),
};

export default defineEntry({
  id: 'stock-off-value',
  title: 'Stock that doesn’t fit its value',
  group: 'Document',
  source: 'StockOffValueNotice.vue',
  about:
    'Month end (issues 208 and 404). On the year’s last day: goods with no units left but a value, goods worth less than nothing, and a stock account that differs from the stock. At every month’s end only the last, and only when an old movement explains it. It stops nothing. The words come from the server; more than three rows of a kind are folded.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Three kinds at a year’s end',
      render: () => show(ALL),
    },
    {
      id: 'default-vi',
      kind: 'other',
      label: 'The same, in Vietnamese',
      render: () => as({ ...SIGNED_IN.vnOwner, lang: 'vi' }, () => show(ALL)),
    },
    {
      id: 'month',
      kind: 'other',
      label: 'At a month’s end: an old movement',
      render: () => show({ notInAccounts: movements }),
    },
    {
      id: 'left-since',
      kind: 'other',
      label: 'Some goods left since: nothing is entered for them',
      render: () => show(LEFT),
    },
    {
      id: 'left-since-vi',
      kind: 'other',
      label: 'The same, in Vietnamese',
      render: () => as({ ...SIGNED_IN.vnOwner, lang: 'vi' }, () => show(LEFT)),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Many: folded, Show goods has the focus',
      render: () => show({ noGoods: rows('noGoods', 24), wayOut: W.wayOut }),
      focus: '[data-test="stock-noGoods-toggle"]',
    },
    {
      id: 'long',
      kind: 'long',
      label: 'An item with a long, unbroken name',
      render: () => show({ noGoods: rows('noGoods', 1, { item: LONG_WORD }) }),
    },
  ],
  notApplicable: {
    disabled: 'Nothing here is disabled.',
    loading: 'Shown once the check has read the books.',
    error: 'The page says its own errors.',
  },
});
