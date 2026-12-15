import { h } from 'vue';
import LandlordYearForm from '../../src/components/LandlordYearForm.vue';
import { defineEntry } from '../types';
import { LANDLORD_CHOSEN, LANDLORD_DEFAULT } from '../sample/landlord';

export default defineEntry({
  id: 'landlord-year-form',
  title: 'Landlord year form',
  group: 'Statements',
  source: 'LandlordYearForm.vue',
  about:
    'The owner chooses, for the year, whether to file once or twice and which leases take the 1 billion allowance (issue 139): the tenants’ contract amounts read-only, one input per own lease, the total against 1 billion as they type, Pacioli’s suggestion, a required reason.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Nothing chosen yet: focus on the filing choice',
      render: () =>
        h(LandlordYearForm, { view: LANDLORD_DEFAULT, focusFirst: 'filing' }),
      focus: '#landlord-filing-twice',
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Chosen before: focus on the first allowance amount',
      render: () =>
        h(LandlordYearForm, { view: LANDLORD_CHOSEN, focusFirst: 'allowance' }),
      focus: '#landlord-allowance-0',
    },
  ],
  notApplicable: {
    disabled: 'Only the owner sees the form; nothing in it is disabled.',
    loading:
      'Save shows its own busy button (Button’s loading state); the form has no loading of its own.',
    error:
      'Over 1 billion, a bad amount or no reason are said at their field on Save (FieldError); a refusal from the server shows in an Alert under the reason.',
    long: 'The lease lines are an address and a tenant, shown in full and wrapping (the long state of the return card).',
  },
});
