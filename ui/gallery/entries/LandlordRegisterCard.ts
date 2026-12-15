import { h } from 'vue';
import LandlordRegisterCard from '../../src/components/LandlordRegisterCard.vue';
import { defineEntry } from '../types';
import { LANDLORD_DEFAULT } from '../sample/landlord';

export default defineEntry({
  id: 'landlord-register-card',
  title: 'Landlord leases and properties',
  group: 'Statements',
  source: 'LandlordRegisterCard.vue',
  about:
    'The landlord’s register, last on the page (issue 139): each lease (property, tenant, term, rent, who files, the deposit in full), then each property; added and changed through the agent.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Three leases (one paid two years ahead) and three properties',
      render: () =>
        h(LandlordRegisterCard, {
          leases: LANDLORD_DEFAULT.leases,
          properties: LANDLORD_DEFAULT.properties,
        }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long property name with an unbroken word',
      render: () =>
        h(LandlordRegisterCard, {
          leases: LANDLORD_DEFAULT.leases,
          properties: LANDLORD_DEFAULT.properties.map((p, i) =>
            i ? p : { ...p, name: `${p.name} ${'Khôngngắtdòng'.repeat(4)}` }
          ),
        }),
    },
  ],
  notApplicable: {
    focus: 'Read-only: nothing in it takes focus.',
    disabled: 'Read-only: nothing to disable.',
    loading: 'Read with the page (the page’s skeleton).',
    error: 'Read with the page: its errors are the page’s.',
  },
});
