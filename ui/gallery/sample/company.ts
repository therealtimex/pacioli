/**
 * The gallery's sample company (#77): synthetic only (shared rule 9).
 * Pure data: only `import type`, so a test can load it without the UI.
 * Typed with the UI's view type; ui/tests/testApprovalUi.spec.ts compares
 * its keys with the server's answer to GET /api/view/company.
 */
import type { CompanyView } from '../../src/lib/views';

export const COMPANY: CompanyView = {
  companyName: 'Larkspur Coffee Roasters (sample)',
  country: 'United States',
  currency: 'USD',
  currencyDecimals: 2,
  currencyFractionUnits: 100,
  fiscalYearStart: '2026-01-01',
  fiscalYearEnd: '2026-12-31',
  lockDate: null,
  reportingPack: null,
  // Issues 107 and 98 (core r95): a US company on the Standard chart.
  organizationType: 'c-corp',
  settings: {
    enablePartialPayment: true,
    enableInventory: true,
    enableDiscounting: false,
    enablePriceList: false,
    enablePricingRule: false,
    writeOffAccount: 'Write Off',
  },
  accounts: [
    {
      name: 'Cash',
      rootType: 'Asset',
      accountType: 'Cash',
      parentAccount: 'Current Assets',
    },
    {
      name: 'Debtors',
      rootType: 'Asset',
      accountType: 'Receivable',
      parentAccount: 'Accounts Receivable',
    },
    {
      name: 'Sales',
      rootType: 'Income',
      accountType: 'Income Account',
      parentAccount: 'Direct Income',
    },
  ],
  taxTemplates: [
    {
      name: 'Sales tax 8% (sample)',
      details: [{ account: 'Sales Tax Payable', rate: 8 }],
    },
  ],
  paymentMethods: [
    { name: 'Cash', type: 'Cash', account: 'Cash' },
    { name: 'Bank', type: 'Bank', account: 'Checking (sample)' },
  ],
  timeZone: 'America/Chicago',
  timeZoneSource: 'set',
  // #84 (core2 r105): the country's own zones (the server sends the US's 29;
  // a few here).
  countryTimeZones: [
    'America/Chicago',
    'America/Denver',
    'America/Los_Angeles',
    'America/New_York',
  ],
};

/** Made-up parties of the sample company. */
export const PARTIES = {
  customer: 'Bramble & Finch Café (sample)',
  supplier: 'Highland Green Beans Co. (sample)',
  owner: 'Sam Rivera (sample owner)',
  agent: 'books-agent',
} as const;
