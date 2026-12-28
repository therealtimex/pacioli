/**
 * #24 India GST (core-dev, master 34f48ce7), read-only for the pages. No
 * Vue, no DOM (tested in ui/tests/testApprovalUi.spec.ts).
 *
 * - `GET /api/view/gst-register?kind=sales|purchase&from&to&format`: the
 *   register, one row per posted invoice and GST category, its tax heads
 *   from the ledger, `afterTaxAdjustment`, HSN parts, `issues`.
 * - `GET /api/view/gstr-1?from&to&format&table`: GSTR-1's tables from the
 *   register, `totals`, `notFilled`, `issues`; csv per table.
 * - GSTR-3B is the statutory form `IN-GSTR-3B`; its `warnings` carry
 *   `GST_JOURNAL_ENTRIES` (journal entries on the GST accounts, not in the
 *   return) and the register's issues.
 * India companies only: the pages and the nav link are hidden elsewhere.
 */

export type GstKind = 'sales' | 'purchase';
export type GstSupply = 'taxable' | 'nil' | 'exempt' | 'nonGst';
export const GST_HEADS = ['igst', 'cgst', 'sgst', 'cess'] as const;

/** The register's issue codes (reports/in/gstRegister.ts GstIssue). */
export const GST_ISSUE_CODES = [
  'PLACE_OF_SUPPLY_UNKNOWN',
  'IGST_ON_INTRA_STATE_SUPPLY',
  'CGST_ON_INTER_STATE_SUPPLY',
  'MIXED_TAX_HEADS',
  'COMPANY_STATE_UNKNOWN',
  'AFTER_TAX_REDUCTION',
  'HSN_MISSING',
  // #52: an export of goods with no shipping bill recorded (table 6A).
  'SHIPPING_BILL_MISSING',
  // Issue 133: its taxable value was shown lower before.
  'TAXABLE_AMOUNT_READ',
  // The same, and Frappe Books posted no tax on it.
  'TAXABLE_AMOUNT_NO_TAX',
] as const;

export interface GstIssue {
  invoice: string;
  code: string;
  message: string;
  bill?: boolean;
  wasLower?: boolean;
}

export interface GstHsnPart {
  hsnCode: string | null;
  unit: string | null;
  quantity: number;
  taxableValue: string;
}

export interface GstRegisterRow {
  invoice: string;
  date: string;
  party: string;
  gstin: string | null;
  gstType: string | null;
  registered: boolean;
  partyState: string | null;
  placeOfSupply: string | null;
  interState: boolean | null;
  isReturn: boolean;
  returnAgainst: string | null;
  invoiceValue: string;
  supply: GstSupply;
  rate: number;
  taxableValue: string;
  igst: string;
  cgst: string;
  sgst: string;
  cess: string;
  otherTax: string;
  afterTaxAdjustment: string;
  hsn: GstHsnPart[];
}

export interface GstAmounts {
  taxableValue: string;
  igst: string;
  cgst: string;
  sgst: string;
  cess: string;
  otherTax: string;
  afterTaxAdjustment: string;
}

export interface GstRegister {
  kind: GstKind;
  fromDate: string;
  toDate: string;
  currency: string;
  companyGstin: string | null;
  companyState: string | null;
  rows: GstRegisterRow[];
  issues: GstIssue[];
  total: GstAmounts & { invoices: number };
  csv?: string;
}

interface Tax {
  taxableValue: string;
  igst: string;
  cgst: string;
  sgst: string;
  cess: string;
}
export interface Gstr1Invoice extends Tax {
  gstin: string | null;
  party: string;
  invoice: string;
  date: string;
  invoiceValue: string;
  placeOfSupply: string | null;
  rate: number;
  noteType?: 'C';
  against?: string | null;
  /** cdnur only (#52): the unregistered type of the invoice it is against. */
  urType?: 'B2CL' | 'EXPWP' | 'EXPWOP';
}
export interface Gstr1B2cs extends Tax {
  placeOfSupply: string | null;
  interState: boolean | null;
  rate: number;
}
/** #52: GSTR-1 table 6A, an export invoice at one rate (reports/in/gstReturns.ts). */
export interface Gstr1Export extends Tax {
  exportType: 'WPAY' | 'WOPAY';
  invoice: string;
  date: string;
  invoiceValue: string;
  /** Always 96-Other Countries. */
  placeOfSupply: string | null;
  portCode: string | null;
  shippingBillNo: string | null;
  shippingBillDate: string | null;
  rate: number;
}
export interface Gstr1Nil {
  interState: boolean;
  registered: boolean;
  description: string;
  nil: string;
  exempt: string;
  nonGst: string;
}
export interface Gstr1Hsn extends Tax {
  hsnCode: string | null;
  unit: string | null;
  quantity: number;
  rate: number;
  totalValue: string;
}
export const GSTR1_TABLES = [
  'b2b',
  'b2cl',
  'b2cs',
  // #52: 6A, exports.
  'exp',
  'cdnr',
  'cdnur',
  'nil',
  'hsn',
] as const;
export type Gstr1Table = typeof GSTR1_TABLES[number];
export interface Gstr1 {
  fromDate: string;
  toDate: string;
  currency: string;
  companyGstin: string | null;
  companyState: string | null;
  b2b: Gstr1Invoice[];
  b2cl: Gstr1Invoice[];
  b2cs: Gstr1B2cs[];
  /** #52: 6A, exports (one row per invoice and rate). */
  exp: Gstr1Export[];
  cdnr: Gstr1Invoice[];
  cdnur: Gstr1Invoice[];
  nil: Gstr1Nil[];
  hsn: Gstr1Hsn[];
  totals: Record<Exclude<Gstr1Table, 'nil'>, Tax & { rows: number }> & {
    nil: { nil: string; exempt: string; nonGst: string };
  };
  total: Tax & { otherTax: string };
  notFilled: { table: string; reason: string }[];
  issues: GstIssue[];
  csv?: string;
}

/** The id the forms page gives GSTR-1 (a view of its own, not a form). */
export const GSTR1_ID = 'IN-GSTR-1';

/** India only: by the company view's country. */
export const isIndia = (country: string | null | undefined) =>
  country === 'India';

/** A GST form shows only for an India company (others: hidden). */
export const isGstForm = (id: string) => /^IN-GSTR-/.test(id);

/** A register row's category in words: "18%", or nil / exempt / non-GST. */
export function supplyWords(
  row: { supply: GstSupply; rate: number },
  t: (k: string, p?: Record<string, string | number>) => string
): string {
  return row.supply === 'taxable'
    ? t('gst.rate', { rate: row.rate })
    : t(`gst.supply.${row.supply}`);
}

/** Inter- or intra-state in words; unknown when the register can't say. */
export const stateKey = (interState: boolean | null) =>
  interState === null
    ? 'gst.state.unknown'
    : interState
    ? 'gst.state.inter'
    : 'gst.state.intra';

/** A row's HSN codes (with their unit), once each, in order. */
export function hsnText(row: { hsn: GstHsnPart[] }, none: string): string {
  const codes = [
    ...new Set(row.hsn.map((h) => h.hsnCode ?? none).filter(Boolean)),
  ];
  return codes.join(', ');
}

/** An issue or warning code in words, or null for one not listed. */
export function gstIssueKey(code: string): string | null {
  return (GST_ISSUE_CODES as readonly string[]).includes(code) ||
    code === 'GST_JOURNAL_ENTRIES'
    ? `gst.issue.${code}`
    : null;
}

/**
 * An issue's or a warning's sentences, as keys; none for a code not listed.
 * Issue 133: without tax, a supplier's bill asks something else, and one whose
 * taxable amount was shown lower before says so.
 */
export function gstIssueKeys(i: {
  code: string;
  bill?: boolean;
  wasLower?: boolean;
}): string[] {
  const key = gstIssueKey(i.code);
  if (i.code !== 'TAXABLE_AMOUNT_NO_TAX') return key ? [key] : [];
  return [
    i.bill ? 'gst.issue.noTaxOnBill' : key!,
    ...(i.wasLower ? ['gst.issue.noTaxWasLower'] : []),
  ];
}

/**
 * The GSTR-1 tables Pacioli does not fill (reports/in/gstReturns.ts
 * NOT_FILLED), in words; another table keeps the server's reason.
 */
export const GSTR1_NOT_FILLED = ['6B/6C', '11', '9A/9C/10', '13', '14/15'];
export const notFilledKey = (table: string) =>
  GSTR1_NOT_FILLED.includes(table)
    ? `gstr1.notFilled.${table.replace(/\//g, '_')}`
    : null;

/** GSTR-1's table names: "4A B2B" and so on. */
export const gstr1TableKey = (table: Gstr1Table) => `gstr1.table.${table}`;

/** #52: an export's type (gstExport) in words; another value as given. */
export const GST_EXPORT_TYPES = ['WPAY', 'WOPAY'] as const;
export const gstExportKey = (v: unknown) =>
  (GST_EXPORT_TYPES as readonly unknown[]).includes(v)
    ? `gst.export.${String(v)}`
    : null;
/** #52: cdnur's UR type (B2CL, EXPWP, EXPWOP) in words; another as given. */
export const UR_TYPES = ['B2CL', 'EXPWP', 'EXPWOP'] as const;
export const urTypeKey = (v: unknown) =>
  (UR_TYPES as readonly unknown[]).includes(v)
    ? `gstr1.urType.${String(v)}`
    : null;

/** The document page of an invoice or note (credit notes are invoices). */
export function gstDocTo(
  kind: GstKind,
  name: string
): { name: string; params: { schemaName: string; name: string } } {
  return {
    name: 'document',
    params: {
      schemaName: kind === 'sales' ? 'SalesInvoice' : 'PurchaseInvoice',
      name,
    },
  };
}

/**
 * #24's refusals, in words, from an agent call's error: a change of a
 * party's place of supply under invoices posted before #50
 * (`details.coreCode` PLACE_OF_SUPPLY_LOCKED), and set_party_gst's change
 * of GSTIN under posted invoices or notes (BUSINESS_RULE_VIOLATION on
 * `gstin`). Null for anything else (the server's words stay).
 */
export function gstRefusalKey(
  tool: string,
  error: { code?: string; details?: Record<string, unknown> } | null
): string | null {
  if (!error) return null;
  if (error.details?.coreCode === 'PLACE_OF_SUPPLY_LOCKED')
    return 'gst.refusal.PLACE_OF_SUPPLY_LOCKED';
  if (
    tool === 'set_party_gst' &&
    error.code === 'BUSINESS_RULE_VIOLATION' &&
    error.details?.field === 'gstin'
  )
    return 'gst.refusal.GSTIN_LOCKED';
  return null;
}
