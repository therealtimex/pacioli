import { h } from 'vue';
import TillPricesNotice from '../../src/components/TillPricesNotice.vue';
import type { ChangedWhileOpen, PricePaid } from '../../src/lib/tillPrices';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

const off = (value: string) => ({ kind: 'percentage' as const, value });
const rule = (o: Partial<PricePaid> = {}): PricePaid => ({
  kind: 'rule',
  name: 'PRLE-1001',
  title: 'Summer',
  item: 'Coffee',
  atSale: off('10'),
  now: { state: 'changed', discount: off('5') },
  changedAt: '2026-12-24T07:05:00.000Z',
  changedBy: 'shop-agent',
  sales: ['SINV-1001', 'SINV-1002', 'SINV-1004'],
  total: '270000.00',
  ...o,
});
const coupon = rule({
  kind: 'coupon',
  name: 'WELCOME',
  title: 'WELCOME',
  item: null,
  atSale: null,
  now: { state: 'off', discount: null },
  sales: ['SINV-1003'],
  total: '90000.00',
});
const program = rule({
  kind: 'loyaltyProgram',
  name: 'Club',
  title: 'Club',
  item: null,
  atSale: null,
  now: { state: 'off', discount: null },
  changedAt: null,
  changedBy: null,
  sales: ['SINV-1005'],
  total: '45000.00',
});
const open = (o: Partial<ChangedWhileOpen> = {}): ChangedWhileOpen => ({
  name: 'PRLE-1001',
  title: 'Summer',
  item: 'Coffee',
  changedAt: '2026-12-24T07:05:00.000Z',
  changedBy: 'shop-agent',
  before: off('10'),
  isNew: false,
  atSale: off('90'),
  sales: ['SINV-1006'],
  firstSaleAt: '2026-12-24T07:11:00.000Z',
  lessPaid: '80000.00',
  lessThanWithoutRule: '90000.00',
  ...o,
});

export default defineEntry({
  id: 'till-prices-notice',
  title: 'Prices that changed around a till’s sales',
  group: 'Document',
  source: 'TillPricesNotice.vue',
  about:
    'On a till session’s batch (issue 325): a price rule, coupon or loyalty program that changed after its sales, which post at the price paid; and the price rules somebody changed while the till was open. Display only: the person can approve.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A rule changed after three sales',
      render: () => h(TillPricesNotice, { paid: [rule()] }),
    },
    {
      id: 'kinds',
      kind: 'other',
      label: 'Switched off, no longer covering, a coupon and a program',
      render: () =>
        h(TillPricesNotice, {
          paid: [
            rule({ now: { state: 'off', discount: off('10') } }),
            rule({ now: { state: 'notApplicable', discount: off('10') } }),
            rule({
              atSale: { kind: 'rate', value: '80000.00' },
              now: {
                state: 'changed',
                discount: { kind: 'amount', value: '5000.00' },
              },
            }),
            coupon,
            program,
          ],
        }),
    },
    {
      id: 'many',
      kind: 'other',
      label: 'Twelve sales: five, then all',
      render: () =>
        h(TillPricesNotice, {
          paid: [
            rule({
              sales: Array.from({ length: 12 }, (_, i) => `SINV-${1001 + i}`),
              total: '1080000.00',
            }),
          ],
        }),
    },
    {
      id: 'open',
      kind: 'other',
      label: 'A rule changed while the till was open',
      render: () => h(TillPricesNotice, { open: [open()] }),
    },
    {
      id: 'open-new',
      kind: 'other',
      label: 'One made then, and one that nobody’s call explains',
      render: () =>
        h(TillPricesNotice, {
          open: [
            open({ isNew: true, before: null, lessPaid: null }),
            open({ before: null, changedBy: null, lessPaid: null }),
          ],
        }),
    },
    {
      id: 'decided',
      kind: 'other',
      label: 'Approved, not posted yet',
      render: () => h(TillPricesNotice, { paid: [rule()], decided: true }),
    },
    {
      id: 'posted',
      kind: 'other',
      label: 'The session has posted',
      render: () =>
        h(TillPricesNotice, { paid: [rule()], decided: true, posted: true }),
    },
    {
      id: 'rows',
      kind: 'other',
      label: 'Seven changes: three, then all',
      render: () =>
        h(TillPricesNotice, {
          paid: Array.from({ length: 7 }, (_, i) =>
            rule({ item: `Coffee ${i + 1}`, sales: [`SINV-${1001 + i}`] })
          ),
        }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on a sale',
      render: () => h(TillPricesNotice, { paid: [rule()] }),
      focus: 'a',
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long name (wraps at 390)',
      render: () =>
        h(TillPricesNotice, {
          paid: [rule({ title: LONG_WORD, item: LONG_WORD })],
        }),
    },
  ],
  notApplicable: {
    disabled: 'The links always work.',
    loading: 'Shown with the page’s data, never on its own.',
    error: 'The page shows its own errors.',
  },
});
