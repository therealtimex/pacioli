import { h } from 'vue';
import YearEndRates from '../../src/components/YearEndRates.vue';
import { RATES_WITH_OLD_PAYMENTS } from '../sample/foreignPaidBefore';
import { LEFT_OUT_AT_ONE } from '../sample/ratesOfOne';
import type { PeriodCloseCheck } from '../../src/lib/periodClose';
import { defineEntry } from '../types';

// Made-up accounts, parties and figures.
const account = (
  name: string,
  foreignBalance: string,
  bookBalance: string,
  changedSince: string | null = null
) => ({
  account: name,
  currency: 'USD',
  foreignBalance,
  bookBalance,
  changedSince,
});
const ACCOUNTS = [
  account('1112-01 - Tiền mặt (USD)', '100.00', '2500000'),
  account('3411-01 - Vay ngân hàng (USD)', '-500.00', '-12500000', 'JE-1042'),
];
type Invoices = NonNullable<
  NonNullable<PeriodCloseCheck['yearEnd']>['foreignInvoicesNotRevalued']
>;
const INVOICES: Invoices = [
  {
    schemaName: 'SalesInvoice',
    name: 'SINV-1051',
    party: 'Sample Imports LLC',
    currency: 'USD',
    owed: '600.00',
  },
];
const render = (accounts = ACCOUNTS, invoices = INVOICES) =>
  h(YearEndRates, {
    yearEnd: {
      fiscalYearEnd: '2026-12-31',
      closingEntries: [],
      closingDrafts: [],
      foreignAccountsNotRevalued: accounts,
      foreignInvoicesNotRevalued: invoices,
    },
    currency: 'VND',
    lockedTo: null,
  });

export default defineEntry({
  id: 'year-end-rates',
  title: 'YearEndRates',
  group: 'Statements',
  source: 'YearEndRates.vue',
  about:
    'Month end at a fiscal year end: balances in another currency that no revaluation that day covers, or that changed after it. A reminder; it stops nothing.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Two accounts and an invoice',
      render: () => render(),
    },
    {
      id: 'left-out',
      kind: 'long',
      label:
        'Invoices with payments from Frappe Books: for the first time, or left out',
      render: () =>
        render(
          [],
          [
            ...INVOICES,
            ...RATES_WITH_OLD_PAYMENTS.leftOut.map((one) => ({
              ...one,
              leftOut: one,
            })),
            ...RATES_WITH_OLD_PAYMENTS.first!.map((one) => ({
              ...one,
              // Month end knows no rate, so no gain at one.
              first: { ...one, gain: undefined, right: undefined },
            })),
          ]
        ),
    },
    {
      id: 'at-one',
      kind: 'long',
      label: 'Invoices that rates leave out, posted at a rate of 1',
      render: () =>
        render(
          [],
          [
            ...INVOICES,
            ...LEFT_OUT_AT_ONE.leftOut.map((one) => ({ ...one, leftOut: one })),
          ]
        ),
    },
    {
      id: 'changed',
      kind: 'long',
      label: 'Invoices whose payment was cancelled after the rates',
      render: () =>
        render(
          [],
          [
            ...INVOICES,
            {
              ...INVOICES[0],
              name: 'SINV-1052',
              changed: {
                since: 'JV-1042',
                rate: '25400',
                gain: '400000',
                later: [],
              },
            },
            {
              ...INVOICES[0],
              schemaName: 'PurchaseInvoice',
              name: 'PINV-1031',
              changed: {
                since: 'JV-1042',
                rate: '25400',
                gain: '-400000',
                later: ['JV-1057'],
              },
            },
            {
              ...INVOICES[0],
              name: 'SINV-1053',
              owed: '0.00',
              stillInBooks: '-400000',
            },
          ]
        ),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus',
      focus: 'summary',
      render: () => render(),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Twelve accounts, long names',
      render: () =>
        render(
          Array.from({ length: 12 }, (_, i) =>
            account(
              `1122-${String(i + 1).padStart(
                2,
                '0'
              )} - Tiền gửi không kỳ hạn bằng đô la Mỹ tại Ngân hàng Mẫu, chi nhánh Thành phố Mẫu`,
              '1234567.89',
              '32098765140'
            )
          ),
          []
        ),
    },
  ],
  notApplicable: {
    disabled: 'Read-only figures.',
    loading: 'The page loads the check.',
    error: 'The page handles a failed check before showing this.',
  },
});
