import { h } from 'vue';
import CompanyGroup from '../../src/components/CompanyGroup.vue';
import type { CompanyProfile } from '../../src/lib/companyProfile';
import type { SgIdentifiers } from '../../src/lib/sgIdentifiers';
import { as, SIGNED_IN, steps } from '../as';
import type { SampleSession } from '../as';
import { LONG_WORD } from '../demo';
import { COMPANY } from '../sample/company';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

/**
 * Task set1 (issue 129): Settings' Company group. It took over the
 * Singapore identifiers card (issue 120 SG5; its gallery states, task g3 S10e,
 * are the SG states here).
 */

const address = (lines: string[]) => ({
  name: 'Sample',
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
/** Two approved invoices wait to post; e-invoicing on (sample). */
const VN_WAITING: CompanyProfile = {
  ...VN,
  lapses: { address: 2, taxCode: 2, email: 2, name: 2 },
};
const US: CompanyProfile = {
  ...VN,
  name: 'Maple Sample Inc.',
  country: 'United States',
  countryCode: 'us',
  currency: 'USD',
  chart: 'Standard Chart of Accounts',
  taxCode: { label: 'EIN', value: '12-3456789' },
  contact: { email: null, phone: null, address: null },
};
const SG: CompanyProfile = {
  ...VN,
  name: 'Kallang Lane Trading Pte. Ltd. (sample)',
  country: 'Singapore',
  countryCode: 'sg',
  currency: 'SGD',
  chart: null,
  taxCode: {
    label: 'UEN',
    value: '201888888A',
    gstRegistrationNumber: 'M21234567K',
  },
  contact: { email: null, phone: null, address: null },
};
const SG_SET: SgIdentifiers = {
  uen: '201888888A',
  gstRegistrationNumber: 'M21234567K',
  warnings: [],
};
/** A UEN stored as typed, which the core warns about (never refuses). */
const SG_ODD: SgIdentifiers = {
  uen: '1234',
  gstRegistrationNumber: 'M21234567K',
  warnings: [
    {
      field: 'uen',
      code: 'SG_UEN_SHAPE',
      text: 'A UEN has 9 or 10 characters.',
    },
  ],
};

const VN_OWNER: SampleSession = { ...SIGNED_IN.owner };
const SG_OWNER: SampleSession = {
  ...SIGNED_IN.owner,
  companyId: 'sample-sg',
  companyView: {
    ...COMPANY,
    companyName: SG.name ?? '',
    country: 'Singapore',
    currency: 'SGD',
    timeZone: 'Asia/Singapore',
  },
};

/** What the settings route answers to a save (sample). */
const SAVED = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0130',
  companyTaxCodeRequest: {
    changed: true,
    actionId: 'APA-0129',
    lapsed: 0,
    words: 'The tax code is recorded.',
  },
  companyContactRequest: {
    changed: true,
    actionId: 'APA-0130',
    lapsed: 2,
    words: 'The address is recorded.',
    changedFields: ['address'],
  },
  sgIdentifiersRequest: {
    ...SG_SET,
    changed: true,
    actionId: 'APA-0120',
    words: 'The UEN and GST registration number are recorded.',
  },
};

const REASON = (row: string): [string, string] => [
  `#${row}-reason`,
  'From the company’s registration (sample)',
];
const SAVE = (row: string) => `[data-row=${row}] [data-test=setting-save]`;

const group =
  (
    company: CompanyProfile,
    o: {
      a?: Answers;
      who?: SampleSession;
      owner?: boolean;
      sgIds?: SgIdentifiers | null;
      act?: (string | [string, string])[];
      lang?: 'vi' | 'pl';
    } = {}
  ) =>
  () =>
    as({ ...(o.who ?? VN_OWNER), lang: o.lang }, () =>
      answered(o.a ?? { setApprovalSettings: SAVED }, () =>
        steps(o.act ?? [], () =>
          h(CompanyGroup, {
            company,
            sgIds: o.sgIds ?? null,
            owner: o.owner ?? true,
            companyId: 'sample',
            reload: () => Promise.resolve(true),
          })
        )
      )
    );

export default defineEntry({
  id: 'company-group',
  title: 'Settings: Company',
  group: 'Setup',
  source: 'CompanyGroup.vue',
  about:
    'The Company group at the top of Settings (issue 129): name, tax code (named by the country: MST, EIN, UEN and GST registration number, GSTIN, NIP), address, email and phone change with a reason; country, currency, fiscal year and chart are fixed. Before Save a row says how many approved invoices its change will lapse, and after it who acts on them, with a link. A wrong tax code format is said at its field before anything is sent. Singapore’s UEN and GST number are warned about, never refused: the warning shows once. The page adds its time zone and type rows inside it. Here the saves are answered from sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Vietnam, the owner',
      render: group(VN),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Change on the name, focused',
      render: group(VN),
      focus: '#company-name-change',
    },
    {
      id: 'lapse-before',
      kind: 'other',
      label: 'Address open, two approvals waiting: said before Save',
      render: group(VN_WAITING, { act: ['#company-address-change'] }),
    },
    {
      id: 'lapse-after',
      kind: 'other',
      label:
        'Address saved: who acts on the two lapsed approvals, and where they are',
      render: group(VN_WAITING, {
        act: [
          '#company-address-change',
          ['#company-address-addressLine1', '2 Phố Mẫu'],
          REASON('company-address'),
          SAVE('company-address'),
        ],
      }),
    },
    {
      id: 'tax-refused',
      kind: 'other',
      label: 'A wrong MST: said at its field, nothing sent',
      render: group(VN, {
        act: [
          '#company-tax-change',
          ['#company-tax-value', '01099'],
          REASON('company-tax'),
          SAVE('company-tax'),
        ],
      }),
    },
    {
      id: 'reason',
      kind: 'other',
      label: 'Save with no reason: the reason is asked for',
      render: group(VN, {
        act: ['#company-phone-change', SAVE('company-phone')],
      }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving',
      render: group(VN, {
        a: { setApprovalSettings: WAITING },
        act: [
          '#company-phone-change',
          ['#company-phone-new', '024 1111 1111'],
          REASON('company-phone'),
          SAVE('company-phone'),
        ],
      }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: group(VN, {
        a: { setApprovalSettings: refused(0, 'NETWORK', 'offline') },
        act: [
          '#company-phone-change',
          ['#company-phone-new', '024 1111 1111'],
          REASON('company-phone'),
          SAVE('company-phone'),
        ],
      }),
    },
    {
      id: 'us-empty',
      kind: 'other',
      label: 'United States, no address, email or phone yet',
      render: group(US),
    },
    {
      id: 'sg',
      kind: 'other',
      label: 'Singapore: the UEN and GST registration number in one row',
      render: group(SG, { who: SG_OWNER, sgIds: SG_SET }),
    },
    {
      id: 'sg-warning',
      kind: 'other',
      label: 'Singapore, a stored UEN that doesn’t look right: warned once',
      render: group(SG, { who: SG_OWNER, sgIds: SG_ODD }),
    },
    {
      id: 'sg-saved',
      kind: 'other',
      label: 'Singapore: saved, with its record',
      render: group(SG, {
        who: SG_OWNER,
        sgIds: SG_SET,
        act: [
          '#company-tax-change',
          REASON('company-tax'),
          SAVE('company-tax'),
        ],
      }),
    },
    {
      id: 'viewer',
      kind: 'other',
      label: 'Not the owner: read only',
      render: group(VN, { owner: false }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Polish, a long name and address',
      alone: true,
      render: group(
        {
          ...VN,
          name: `${LONG_WORD} ${LONG_WORD}`,
          contact: {
            ...VN.contact,
            address: address([LONG_WORD, LONG_WORD, 'Vietnam']),
          },
        },
        { lang: 'pl' }
      ),
    },
  ],
  notApplicable: {
    disabled:
      'Only the owner gets Change; anyone else reads the rows (the viewer state). Nothing in it is turned off.',
  },
});
