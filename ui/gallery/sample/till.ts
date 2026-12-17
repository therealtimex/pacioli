/**
 * #77 G2: the sample company's till (synthetic only, shared rule 9). Pure
 * data: only `import type`, typed with the UI's till types, so the build
 * fails when they change shape.
 */
import type {
  CartLine,
  Receipt,
  TillItem,
  TillMethod,
  TillSale,
  TillSection,
} from '../../src/lib/till';
import { COMPANY, PARTIES } from './company';

export const METHODS: TillMethod[] = [
  { name: 'Cash', type: 'Cash', account: 'Cash' },
  { name: 'Card', type: 'Bank', account: 'Card clearing (sample)' },
  { name: 'Transfer', type: 'Bank', account: 'Checking (sample)' },
];

/** US notes and coins the sample till counts. */
export const USD_NOTES = [
  '100',
  '50',
  '20',
  '10',
  '5',
  '1',
  '0.25',
  '0.1',
  '0.05',
];
/** Vietnam's notes (0 decimals, large numbers). */
export const VND_NOTES = [
  '500000',
  '200000',
  '100000',
  '50000',
  '20000',
  '10000',
  '5000',
  '2000',
  '1000',
];

const item = (
  code: string,
  itemName: string,
  rate: string,
  available: number | null,
  unit = 'Unit'
): TillItem => ({
  item: code,
  itemName,
  barcode: null,
  unit,
  rate,
  tax: null,
  stocked: available !== null,
  available,
  trackedBy: null,
});
/** Issue 77: what the till sells (USD); "latte" finds two. */
export const ITEMS: TillItem[] = [
  item('BEANS-250', 'House blend beans 250 g (sample)', '12.50', 18),
  item('LATTE-OAT', 'Oat milk latte (sample)', '2.00', null),
  item('LATTE-ICED', 'Iced latte (sample)', '3.25', null),
  item('FILTERS', 'Paper filters, box of 100 (sample)', '4.80', 6),
];
/** The same in VND, one with a name as long as real ones get. */
export const VN_ITEMS: TillItem[] = [
  item(
    'CF-BIG',
    'Cà phê rang xay nguyên chất Buôn Ma Thuột, gói quà tặng hai hộp 500 g (sample)',
    '1150000',
    4
  ),
  item('TRA-DAO', 'Trà đào cam sả (sample)', '45000', null),
];
export const line = (
  of: TillItem,
  quantity = '1',
  discountPercent = '0'
): CartLine => ({ item: of, quantity, rate: of.rate, discountPercent });

/** The cart's total, as the server prices it (USD). */
export const GRAND_TOTAL = '15.66';
/** A VND sale's total. */
export const VND_TOTAL = '1285000';

export const CASHIER = 'Jo Park (sample cashier)';

/**
 * A closed session, as the batch's summary sends it: 200.00 opened, cash
 * 54.30 taken, 254.25 counted: 0.05 short, booked to Cash over/short.
 */
export const SECTION: TillSection = {
  session: 'TILL-SES-0007',
  till: 'Front counter (sample)',
  cashier: CASHIER,
  openedAt: '2026-11-30T15:00:00Z',
  closedAt: '2026-12-01T01:10:00Z',
  currency: 'USD',
  sales: { count: 5, total: '85.50' },
  returns: { count: 0, total: '0.00' },
  discounts: '0.00',
  taxes: '6.33',
  loyaltyRedeemed: { points: 0, amount: '0.00' },
  byMethod: [
    {
      method: 'Cash',
      type: 'Cash',
      account: 'Cash',
      taken: '54.30',
      refunded: '0.00',
    },
    {
      method: 'Card',
      type: 'Bank',
      account: 'Card clearing (sample)',
      taken: '31.20',
      refunded: '0.00',
    },
  ],
  openingCount: [{ denomination: '100', count: 2 }],
  openingTotal: '200.00',
  expectedCash: '254.30',
  closingCount: [
    { denomination: '100', count: 2 },
    { denomination: '20', count: 2 },
    { denomination: '10', count: 1 },
    { denomination: '1', count: 4 },
    { denomination: '0.25', count: 1 },
  ],
  closingTotal: '254.25',
  difference: '-0.05',
  overShort: { account: 'Cash over/short (sample)', amount: '-0.05' },
  cashOut: null,
  expectedFrom: 'TILL-SES-0006',
  expectedAtOpen: '200.00',
  openingDifference: '0.00',
};

export const SALES: TillSale[] = [
  {
    invoice: 'SINV-0101',
    at: '2026-11-30T16:05:00Z',
    customer: 'Walk-in (sample)',
    grandTotal: '15.66',
    isReturn: false,
    returnAgainst: null,
    payments: [{ method: 'Cash', amount: '15.66' }],
    shipment: null,
    discarded: null,
    paperReceipt: null,
  },
  {
    invoice: 'SINV-0102',
    at: '2026-11-30T16:40:00Z',
    customer: PARTIES.customer,
    grandTotal: '31.20',
    isReturn: false,
    returnAgainst: null,
    payments: [{ method: 'Card', amount: '31.20' }],
    shipment: null,
    discarded: null,
    paperReceipt: null,
  },
  {
    invoice: 'SINV-0103',
    at: '2026-11-30T17:15:00Z',
    customer: 'Walk-in (sample)',
    grandTotal: '-4.35',
    isReturn: true,
    returnAgainst: 'SINV-0099',
    payments: [{ method: 'Cash', amount: '-4.35' }],
    shipment: null,
    discarded: null,
    paperReceipt: null,
  },
  {
    invoice: 'SINV-0104',
    at: '2026-11-30T18:02:00Z',
    customer: 'Walk-in (sample)',
    grandTotal: '9.80',
    isReturn: false,
    returnAgainst: null,
    payments: [{ method: 'Cash', amount: '9.80' }],
    shipment: null,
    discarded: {
      at: '2026-11-30T18:04:00Z',
      by: CASHIER,
      reason: 'Rang up twice',
    },
    paperReceipt: null,
  },
  {
    invoice: 'SINV-0105',
    at: '2026-11-30T19:30:00Z',
    customer: 'Walk-in (sample)',
    grandTotal: '22.44',
    isReturn: false,
    returnAgainst: null,
    payments: [
      { method: 'Card', amount: '10.00' },
      { method: 'Cash', amount: '12.44' },
    ],
    shipment: null,
    discarded: null,
    paperReceipt: 'P-0031',
  },
];

export const RECEIPT: Receipt = {
  pdf: '',
  company: {
    name: COMPANY.companyName,
    address: ['100 Sample Street', 'Springfield, IL 62701'],
    taxId: null,
  },
  number: 'SINV-0101',
  session: 'TILL-SES-0007',
  till: 'Front counter (sample)',
  at: '2026-11-30T16:05:00Z',
  customer: 'Walk-in (sample)',
  currency: 'USD',
  lines: [
    {
      itemName: 'House blend beans 250 g (sample)',
      quantity: '1',
      unit: 'Unit',
      rate: '12.50',
      discount: '0.00',
      amount: '12.50',
    },
    {
      itemName: 'Oat milk latte (sample)',
      quantity: '1',
      unit: 'Unit',
      rate: '2.00',
      discount: '0.00',
      amount: '2.00',
    },
  ],
  netTotal: '14.50',
  discountTotal: '0.00',
  taxTotal: '1.16',
  grandTotal: '15.66',
  payments: [{ method: 'Cash', amount: '20.00' }],
  change: '4.34',
  coupon: null,
  loyaltyRedeemed: null,
  isReturn: false,
  vatInvoiceFollows: false,
  status: 'draft',
};
