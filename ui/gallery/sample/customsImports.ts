/**
 * Issue 403: synthetic customs declarations, as the customs view gives them
 * (agent-tools/tools/customs.ts, list_customs_declarations).
 */
import type { ImportRow } from '../../src/lib/customsImports';

const slip = (no: string, date: string, vat: string) => ({
  name: `slip-${no}`,
  slipNo: no,
  date,
  vat,
  duty: null,
  otherTaxes: null,
  paidBy: 'JV-1015',
  status: 'approved' as const,
});
/** Paid in full, and on August's return. */
export const IMPORT_DONE: ImportRow = {
  name: '1',
  declarationNo: '107000000001',
  date: '2026-08-03',
  party: 'Shenzhen Synthetic Machines Co.',
  status: 'approved',
  goods: [
    {
      goods: 'Packing machine',
      customsValue: '170000000',
      duty: null,
      otherTaxes: null,
      vat: '17000000',
      bill: 'PINV-1001',
      billShare: '6800.0000',
    },
  ],
  booking: { name: '1', entry: 'JV-1014', status: 'approved' },
  slips: [slip('VND0001234', '2026-08-05', '17000000')],
  openApprovals: [],
  returns: [
    {
      slipNo: 'VND0001234',
      period: '2026-08',
      vat: '17000000',
      rest: '0',
      state: 'on',
      onReturn: '2026-08',
    },
  ],
  missing: [],
};
/** A request that a person has still to decide. */
export const IMPORT_REVIEW: ImportRow = {
  ...IMPORT_DONE,
  name: '2',
  declarationNo: '107000000002',
  date: '2026-09-14',
  status: 'draft',
  booking: { name: '2', entry: 'JV-1020', status: 'draft' },
  slips: [{ ...slip('VND0001301', '2026-09-15', '17000000'), status: 'draft' }],
  openApprovals: [
    {
      id: 'APR-0012',
      schemaName: 'CustomsDeclaration',
      name: '2',
      action: 'confirm',
    },
  ],
  returns: [],
};
/** Two slips, of which one is paid. */
export const IMPORT_PART: ImportRow = {
  ...IMPORT_DONE,
  name: '3',
  declarationNo: '107000000003',
  goods: [
    ...IMPORT_DONE.goods,
    {
      goods: 'Spare parts',
      customsValue: '330000000',
      duty: '0',
      otherTaxes: null,
      vat: '33000000',
      bill: null,
      billShare: null,
    },
  ],
  missing: ['IMPORT_WAITS_FOR_SLIP'],
};
/** The filed [24a] doesn't tell. */
export const IMPORT_ASKS: ImportRow = {
  ...IMPORT_DONE,
  name: '4',
  declarationNo: '107000000004',
  returns: [
    {
      ...IMPORT_DONE.returns[0],
      rest: '17000000',
      state: 'asks',
      onReturn: '2026-08',
    },
  ],
  missing: ['IMPORT_VAT_WHICH_RETURN'],
};
/** Its return was filed without it, and its entry was cancelled. */
export const IMPORT_LEFT: ImportRow = {
  ...IMPORT_DONE,
  name: '5',
  declarationNo: '107000000005',
  booking: null,
  returns: [{ ...IMPORT_DONE.returns[0], rest: '17000000', state: 'left' }],
  missing: ['IMPORT_VAT_LEFT_OUT', 'IMPORT_WAITS_FOR_ENTRY'],
};
export const IMPORT_CANCELLED: ImportRow = {
  ...IMPORT_DONE,
  name: '6',
  declarationNo: '107000000006',
  status: 'cancelled',
  returns: [],
};
export const IMPORTS = [
  IMPORT_DONE,
  IMPORT_REVIEW,
  IMPORT_PART,
  IMPORT_ASKS,
  IMPORT_LEFT,
];
