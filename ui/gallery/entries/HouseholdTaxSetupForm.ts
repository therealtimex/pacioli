import { h } from 'vue';
import HouseholdTaxSetupForm from '../../src/components/HouseholdTaxSetupForm.vue';
import type { HouseholdTaxStatusValue } from '../../src/lib/household';
import type { TaxSetupView } from '../../src/lib/householdTax';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';
import {
  TAX_CARD_AGENTS,
  TAX_CARD_CROSSING,
  TAX_CARD_INCOME,
  TAX_CARD_OWN,
} from '../sample/householdTax';

const form = (setup: TaxSetupView, status: HouseholdTaxStatusValue) =>
  h(HouseholdTaxSetupForm, { setup, status });

const LONG: TaxSetupView = {
  ...TAX_CARD_CROSSING.setup!,
  lines: [
    ...TAX_CARD_CROSSING.setup!.lines.slice(0, 2),
    {
      businessLine: `Sửa chữa xe máy, xe đạp điện và bán phụ tùng ${LONG_WORD}`,
      revenueYearToDate: '987654321098.00',
      sectorGroup: null,
    },
  ],
};

export default defineEntry({
  id: 'household-tax-setup-form',
  title: 'Household sector groups form',
  group: 'Setup',
  source: 'HouseholdTaxSetupForm.vue',
  about:
    'The owner gives each business line its sector group for the year and chooses how the 1 billion allowance is spread (issue 134, Decree 68/2026 Art. 4(3)): short options with the full name and rates under each select, what each group covers, revenue with no business line read-only, and the allowance only with two or more PIT rates. Opened from the household tax card.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label:
        'Two groups and a line with no group; the allowance: lowest tax (never saved)',
      render: () => form(TAX_CARD_CROSSING.setup!, 'revenuePercent'),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'On opening, focus on the first line with no group',
      render: () => form(TAX_CARD_CROSSING.setup!, 'revenuePercent'),
      focus: '#household-tax-group-2',
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long business line name with an unbroken word, a large amount',
      render: () => form(LONG, 'revenuePercent'),
    },
    {
      id: 'own',
      kind: 'other',
      label:
        'My own amounts saved (1 billion on goods); revenue with no business line',
      render: () => form(TAX_CARD_OWN.setup!, 'revenuePercent'),
    },
    {
      id: 'last-year',
      kind: 'other',
      label:
        'January: no groups saved for this year, so last year’s are filled in and said as last year’s',
      render: () =>
        form(
          {
            ...TAX_CARD_CROSSING.setup!,
            year: 2027,
            lastYear: 2026,
            allowanceMode: null,
            allowances: [],
            lines: TAX_CARD_CROSSING.setup!.lines.map((l) => ({
              ...l,
              sectorGroup: null,
              lastYearGroup: l.sectorGroup,
            })),
          },
          'revenuePercent'
        ),
    },
    {
      id: 'one-rate',
      kind: 'other',
      label: 'One PIT rate: nothing to choose, one line',
      render: () => form(TAX_CARD_AGENTS.setup!, 'revenuePercent'),
    },
    {
      id: 'income',
      kind: 'other',
      label: 'PIT on taxable income: groups only, VAT rates',
      render: () => form(TAX_CARD_INCOME.setup!, 'taxableIncome'),
    },
    {
      id: 'no-lines',
      kind: 'other',
      label: 'No business line on any item yet',
      render: () =>
        form(
          { ...TAX_CARD_CROSSING.setup!, lines: [], lowestTaxSplit: [] },
          'revenuePercent'
        ),
    },
  ],
  notApplicable: {
    disabled: 'Nothing is disabled: the form is shown to the owner only.',
    loading:
      'Save shows the button’s own loading; the card stays while the view is read again.',
    error:
      'An amount over 1 billion, or not an amount, is said at the line after Save (testHouseholdTax134Page); a server refusal is the Alert under the reason.',
  },
});
