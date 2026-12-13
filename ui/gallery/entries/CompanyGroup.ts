import { h } from 'vue';
import CompanyGroup from '../../src/components/CompanyGroup.vue';
import type { CompanyProfile } from '../../src/lib/companyProfile';
import type { SgIdentifiers } from '../../src/lib/sgIdentifiers';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

const address = (lines: string[]) => ({
  name: 'Synthetic',
  addressLine1: lines[0] ?? null,
  addressLine2: null,
  city: lines[1] ?? null,
  state: null,
  postalCode: null,
  country: lines[2] ?? null,
  lines,
  formatted: lines.join(', '),
});

const VN: CompanyProfile = {
  name: 'Sông Hồng (sample)',
  country: 'Vietnam',
  countryCode: 'vn',
  currency: 'VND',
  fiscalYear: { start: '2026-01-01', end: '2026-12-31' },
  chart: 'TT133',
  taxCode: { label: 'MST', value: '0101234567', household: false },
  contact: {
    email: 'ketoan@example.com',
    phone: '024 0000 0000',
    address: address(['1 Phố Mẫu', 'Hà Nội', 'Vietnam']),
  },
  lapses: { address: 0, taxCode: 0, email: 0, name: 0 },
};
const US: CompanyProfile = {
  ...VN,
  name: 'Maple Synthetic Inc.',
  country: 'United States',
  countryCode: 'us',
  currency: 'USD',
  chart: 'Standard Chart of Accounts',
  taxCode: { label: 'EIN', value: '12-3456789' },
  contact: { email: null, phone: null, address: null },
};
const SG: CompanyProfile = {
  ...VN,
  name: 'Lion Synthetic Pte. Ltd.',
  country: 'Singapore',
  countryCode: 'sg',
  currency: 'SGD',
  chart: null,
  taxCode: {
    label: 'UEN',
    value: '201912345K',
    gstRegistrationNumber: 'M90012345A',
  },
};
const SG_IDS: SgIdentifiers = {
  uen: '201912345K',
  gstRegistrationNumber: 'M90012345A',
  warnings: [],
};

const group = (
  company: CompanyProfile | null,
  owner = true,
  sgIds: SgIdentifiers | null = null
) =>
  h(CompanyGroup, {
    company,
    sgIds,
    owner,
    companyId: 'synthetic',
    reload: () => Promise.resolve(true),
  });

export default defineEntry({
  id: 'company-group',
  title: 'Settings: Company',
  group: 'Setup',
  source: 'CompanyGroup.vue',
  about:
    'The Company group at the top of Settings (issue 129): name, tax code (labelled by country: MST, EIN, UEN and GST no., GSTIN, NIP), address, email and phone change; country, currency, fiscal year and chart are fixed. A Vietnamese company with e-invoicing on is told how many waiting approvals a change lapses. The page adds its time zone and type rows inside it.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Vietnam, the owner',
      render: () => group(VN),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Change on the name, focused',
      render: () => group(VN),
      focus: '#company-name-change',
    },
    {
      id: 'lapses',
      kind: 'other',
      label: 'Vietnam with approvals waiting: the lapse counts',
      render: () =>
        group({ ...VN, lapses: { address: 3, taxCode: 2, email: 2, name: 1 } }),
    },
    {
      id: 'us-empty',
      kind: 'other',
      label: 'United States, no address, email or phone yet',
      render: () => group(US),
    },
    {
      id: 'sg',
      kind: 'other',
      label: 'Singapore: UEN and GST no.',
      render: () => group(SG, true, SG_IDS),
    },
    {
      id: 'viewer',
      kind: 'other',
      label: 'Not the owner: read only',
      render: () => group(VN, false),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long name and address',
      render: () =>
        group({
          ...VN,
          name: `${LONG_WORD} ${LONG_WORD}`,
          contact: {
            ...VN.contact,
            address: address([LONG_WORD, LONG_WORD, 'Vietnam']),
          },
        }),
    },
  ],
});
