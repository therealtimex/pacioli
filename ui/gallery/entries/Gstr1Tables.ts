import { h } from 'vue';
import Gstr1Tables from '../../src/components/Gstr1Tables.vue';
import type { Gstr1, Gstr1Invoice } from '../../src/lib/gst';
import { as, SIGNED_IN } from '../as';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

const tax = (
  taxableValue: string,
  igst: string,
  cgst: string,
  sgst: string
) => ({
  taxableValue,
  igst,
  cgst,
  sgst,
  cess: '0.00',
});
const invoice = (o: Partial<Gstr1Invoice>): Gstr1Invoice => ({
  gstin: '27AACCS1234F1Z5',
  party: 'Kesar Foods Pvt Ltd (sample)',
  invoice: 'SINV-2041',
  date: '2026-11-04',
  invoiceValue: '118000.00',
  placeOfSupply: '27-Maharashtra',
  rate: 18,
  ...tax('100000.00', '0.00', '9000.00', '9000.00'),
  ...o,
});
const B2B = [
  invoice({}),
  invoice({
    gstin: '29AAGCM5678K1Z2',
    party: 'Malabar Spice Traders LLP (sample)',
    invoice: 'SINV-2047',
    date: '2026-11-18',
    invoiceValue: '59000.00',
    placeOfSupply: '29-Karnataka',
    ...tax('50000.00', '9000.00', '0.00', '0.00'),
  }),
];
const none = { ...tax('0.00', '0.00', '0.00', '0.00'), rows: 0 };
const GSTR1: Gstr1 = {
  fromDate: '2026-11-01',
  toDate: '2026-11-30',
  currency: 'INR',
  companyGstin: '27AAFCS9876Q1Z8',
  companyState: '27-Maharashtra',
  b2b: B2B,
  b2cl: [],
  b2cs: [
    {
      placeOfSupply: '27-Maharashtra',
      interState: false,
      rate: 5,
      ...tax('42000.00', '0.00', '1050.00', '1050.00'),
    },
  ],
  exp: [],
  cdnr: [
    invoice({
      invoice: 'CN-0112',
      date: '2026-11-21',
      invoiceValue: '11800.00',
      noteType: 'C',
      against: 'SINV-2041',
      ...tax('10000.00', '0.00', '900.00', '900.00'),
    }),
  ],
  cdnur: [],
  nil: [
    {
      interState: false,
      registered: true,
      description: 'Intra-state supplies to registered persons',
      nil: '0.00',
      exempt: '8500.00',
      nonGst: '0.00',
    },
  ],
  hsn: [
    {
      hsnCode: '0910',
      unit: 'KGS',
      quantity: 640,
      rate: 18,
      totalValue: '177000.00',
      ...tax('150000.00', '9000.00', '9000.00', '9000.00'),
    },
    {
      hsnCode: '1006',
      unit: 'KGS',
      quantity: 1200,
      rate: 5,
      totalValue: '44100.00',
      ...tax('42000.00', '0.00', '1050.00', '1050.00'),
    },
  ],
  totals: {
    b2b: { ...tax('150000.00', '9000.00', '9000.00', '9000.00'), rows: 2 },
    b2cl: none,
    b2cs: { ...tax('42000.00', '0.00', '1050.00', '1050.00'), rows: 1 },
    exp: none,
    cdnr: { ...tax('10000.00', '0.00', '900.00', '900.00'), rows: 1 },
    cdnur: none,
    hsn: { ...tax('192000.00', '9000.00', '10050.00', '10050.00'), rows: 2 },
    nil: { nil: '0.00', exempt: '8500.00', nonGst: '0.00' },
  },
  total: {
    ...tax('182000.00', '9000.00', '9150.00', '9150.00'),
    otherTax: '0.00',
  },
  notFilled: [
    { table: '6B/6C', reason: 'not recorded' },
    { table: '11', reason: 'not recorded' },
  ],
  issues: [],
};
const EMPTY: Gstr1 = {
  ...GSTR1,
  b2b: [],
  b2cs: [],
  cdnr: [],
  nil: [],
  hsn: [],
  totals: {
    b2b: none,
    b2cl: none,
    b2cs: none,
    exp: none,
    cdnr: none,
    cdnur: none,
    hsn: none,
    nil: { nil: '0.00', exempt: '0.00', nonGst: '0.00' },
  },
  total: { ...tax('0.00', '0.00', '0.00', '0.00'), otherTax: '0.00' },
};
const tables = (a: Answers, lang?: 'vi') => () =>
  as({ ...SIGNED_IN.owner, lang }, () =>
    answered(a, () => h(Gstr1Tables, { from: '2026-11-01', to: '2026-11-30' }))
  );
const view = (g: Gstr1): Answers => ({
  view: (
    _token: string,
    _route: string,
    params?: Record<string, string | null | undefined>
  ) =>
    params?.format === 'csv'
      ? { gstr1: { ...g, csv: 'GSTIN/UIN of Recipient,Invoice Number\r\n' } }
      : { gstr1: g },
});

export default defineEntry({
  id: 'gstr1-tables',
  title: 'GSTR-1 (India)',
  group: 'Statements',
  source: 'Gstr1Tables.vue',
  about:
    'GSTR-1 for a period, on the forms page when an India company picks it: the tables as the GST portal takes them (B2B, B2CL, B2CS, exports, credit notes, nil and exempt, HSN), each with its total and a CSV in the portal’s column order; the tables Pacioli doesn’t fill, and the register’s issues, in words. Here the view is answered from sample data for an invented company in Maharashtra (INR).',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'November: B2B, B2CS, a credit note, exempt supplies, HSN',
      render: tables(view(GSTR1)),
    },
    {
      id: 'issues',
      kind: 'other',
      label: 'With issues: a place of supply unknown, an HSN code missing',
      render: tables(
        view({
          ...GSTR1,
          issues: [
            {
              invoice: 'SINV-2047',
              code: 'PLACE_OF_SUPPLY_UNKNOWN',
              message: 'no place of supply',
            },
            {
              invoice: 'SINV-2041',
              code: 'HSN_MISSING',
              message: 'an item has no HSN code',
            },
          ],
        })
      ),
    },
    {
      id: 'empty',
      kind: 'other',
      label: 'Nothing in the period',
      render: tables(view(EMPTY)),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on a table’s CSV',
      focus: '[data-test=gstr1-table] button',
      render: tables(view(GSTR1)),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Loading',
      render: tables({ view: WAITING }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: tables({ view: refused(0, 'NETWORK', 'offline') }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long party name, in Vietnamese',
      alone: true,
      render: tables(
        view({
          ...GSTR1,
          b2b: [
            invoice({
              party:
                'Sahyadri Agro Processing and Cold Chain Logistics Private Limited (sample)',
            }),
          ],
        }),
        'vi'
      ),
    },
  ],
  notApplicable: {
    disabled: 'Read-only: nothing here is turned off.',
  },
});
