import { h } from 'vue';
import LandlordTenantCard from '../../src/components/LandlordTenantCard.vue';
import { defineEntry } from '../types';
import { LANDLORD_DEFAULT } from '../sample/landlord';

export default defineEntry({
  id: 'landlord-tenant-card',
  title: 'Leases your tenant files for',
  group: 'Statements',
  source: 'LandlordTenantCard.vue',
  about:
    'The leases whose organization tenant files the tax for the landlord (issue 139), apart from the return: rent in the period, the contract’s deduction, the tenant’s VAT and PIT for the year, with the note on why.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'The second half: one tenant-filed lease',
      render: () =>
        h(LandlordTenantCard, {
          tax: LANDLORD_DEFAULT.figures!.H2,
          periodName: 'Second half of 2026',
        }),
    },
    {
      id: 'withheld',
      kind: 'other',
      label:
        'Saved, but the figures couldn’t be read again: the heading stays, the figures held back (task ga9)',
      render: () =>
        h(LandlordTenantCard, {
          tax: LANDLORD_DEFAULT.figures!.H2,
          periodName: 'Second half of 2026',
          withheld: true,
        }),
    },
  ],
  notApplicable: {
    focus: 'Read-only: nothing in it takes focus.',
    disabled: 'Read-only: nothing to disable.',
    loading: 'Read with the page (the page’s skeleton).',
    error: 'Read with the page: its errors are the page’s.',
    long: 'An address and a tenant wrap in the lead cell, as the appendix’s long state shows.',
  },
});
