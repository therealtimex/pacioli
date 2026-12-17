import { h } from 'vue';
import HouseholdVatCutForm from '../../src/components/HouseholdVatCutForm.vue';
import type { VatCutEntry } from '../../src/lib/householdTax';
import { defineEntry } from '../types';
import {
  VAT_CUT_ENTRY,
  VAT_CUT_ENTRY_LATE,
  VAT_CUT_ENTRY_MONTHS,
  VAT_CUT_ENTRY_SAVED,
  VAT_CUT_ENTRY_YEAR,
} from '../sample/householdTax';

const form = (entry: VatCutEntry) => h(HouseholdVatCutForm, { entry });

const LONG: VatCutEntry = {
  ...VAT_CUT_ENTRY_SAVED,
  periods: VAT_CUT_ENTRY_SAVED.periods.map((p) => ({
    ...p,
    groups: p.groups.map((g) => ({
      ...g,
      revenue: '987654321098.00',
      entered: '987654321098.00',
    })),
  })),
};

export default defineEntry({
  id: 'household-vat-cut-form',
  title: 'Household VAT cut form',
  group: 'Setup',
  source: 'HouseholdVatCutForm.vue',
  about:
    'The owner enters, for one return period, the revenue of each sector group whose invoices show the temporary VAT cut (issue 188, Decree 174/2025): the revenue in the books and both rates beside each amount, the cut worked out live, a late period said. It never says a sale can have the cut. Opened from the household tax card.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A quarter with nothing entered yet',
      render: () => form(VAT_CUT_ENTRY),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'On opening, focus on the first amount',
      render: () => form(VAT_CUT_ENTRY),
      focus: '#household-vat-cut-0',
    },
    {
      id: 'saved',
      kind: 'other',
      label: 'Amounts entered before, with who entered them',
      render: () => form(VAT_CUT_ENTRY_SAVED),
    },
    {
      id: 'late',
      kind: 'other',
      label: 'The return’s due date has passed: for an adjusted return',
      render: () => form(VAT_CUT_ENTRY_LATE),
    },
    {
      id: 'year',
      kind: 'other',
      label:
        'Opened from the quarter the year passed 1 billion: the earlier ones too, from before the household was subject to VAT',
      render: () => form(VAT_CUT_ENTRY_YEAR),
    },
    {
      id: 'months',
      kind: 'other',
      label: 'A household that files by month: one month at a time',
      render: () => form(VAT_CUT_ENTRY_MONTHS),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Large amounts beside the longest group names',
      render: () => form(LONG),
    },
  ],
  notApplicable: {
    disabled: 'Nothing is disabled: the form is shown to the owner only.',
    loading:
      'Save shows the button’s own loading; the card stays while the view is read again.',
    error:
      'Not an amount is said under the amounts after Save (testHouseholdVatCut188Page); a server refusal is the Alert under the reason.',
  },
});
