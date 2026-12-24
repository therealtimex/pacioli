/**
 * Task set3 (issue 142): GET /api/view/settings as a company answers it
 * (sample data), for Settings' read-only rows in the gallery.
 */
import type { SettingsView } from '../../../agent-tools/viewTypes';
import type { Credential } from '../../src/lib/credentials';

export const SETTINGS_VIEW: SettingsView = {
  selling: {
    partialPayments: true,
    paymentTerms: { salesDays: 30, purchaseDays: 45 },
    pricing: {
      pricingRules: true,
      coupons: false,
      discounting: true,
      discountAccount: 'Discounts Allowed',
    },
    numbering: [
      { schemaName: 'SalesInvoice', prefix: 'SINV-', nextName: 'SINV-1043' },
      { schemaName: 'PurchaseInvoice', prefix: 'PINV-', nextName: 'PINV-0218' },
      { schemaName: 'JournalEntry', prefix: 'JV-', nextName: 'JV-0077' },
    ],
    tills: 1,
  },
  stock: {
    valuationMethod: 'FIFO',
    fixed: true,
    defaultLocation: 'Main Store',
    stockInHand: 'Stock In Hand',
    stockReceivedButNotBilled: 'Stock Received But Not Billed',
    costOfGoodsSold: 'Cost of Goods Sold',
  },
  accounts: {
    exchangeGain: 'Exchange Gain',
    exchangeLoss: 'Exchange Loss',
    exchangeRevaluation: 'Unrealized Exchange Gain/Loss',
    writeOff: 'Write Off',
    roundOff: 'Rounded Off',
    discount: 'Discounts Allowed',
  },
  payroll: { mappings: ['Monthly salaries'] },
  approvals: {
    ownerApproverName: 'Lan Nguyen (sample)',
    namedApprovers: 2,
    lockDate: '2026-10-31',
  },
  agentKey: {
    agentKeyRequired: true,
    because: ['agent_key_always'],
    keptOn: false,
    stored: 'on',
  },
};

/** A new company: nothing set by the agent yet. */
export const SETTINGS_VIEW_NEW: SettingsView = {
  selling: {
    partialPayments: false,
    paymentTerms: { salesDays: null, purchaseDays: null },
    pricing: {
      pricingRules: false,
      coupons: false,
      discounting: false,
      discountAccount: null,
    },
    numbering: [
      { schemaName: 'SalesInvoice', prefix: 'SINV-', nextName: 'SINV-1001' },
    ],
    tills: 0,
  },
  stock: null,
  accounts: {
    exchangeGain: null,
    exchangeLoss: null,
    exchangeRevaluation: null,
    writeOff: null,
    roundOff: null,
    discount: null,
  },
  payroll: { mappings: [] },
  approvals: { ownerApproverName: null, namedApprovers: 0, lockDate: null },
  agentKey: {
    agentKeyRequired: true,
    because: ['agent_key_always'],
    keptOn: false,
    stored: 'on',
  },
};

/** Two named approvers and a viewer (synthetic). */
export const SETTINGS_CREDENTIALS: Credential[] = [
  {
    id: 'APC-0002',
    kind: 'approver',
    fullName: 'Minh Tran (sample)',
    madeAt: '2026-03-02T09:00:00Z',
    madeBy: 'owner',
    revokedAt: null,
    revokedBy: null,
    revokeReason: null,
  },
  {
    id: 'APC-0003',
    kind: 'approver',
    fullName: 'Hoa Le (sample)',
    madeAt: '2026-05-11T09:00:00Z',
    madeBy: 'owner',
    revokedAt: null,
    revokedBy: null,
    revokeReason: null,
  },
  {
    id: 'VWC-0001',
    kind: 'viewer',
    fullName: 'Auditor (sample)',
    madeAt: '2026-06-01T09:00:00Z',
    madeBy: 'owner',
    revokedAt: null,
    revokedBy: null,
    revokeReason: null,
  },
];
