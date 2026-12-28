/**
 * Pacioli (#24): India's GST reports as read tools (preview, needs local
 * review):
 *
 * - `get_gst_register` over the core's register (reports/in/gstRegister.ts):
 *   posted sales or purchase invoices per GST category, figures from the
 *   ledger;
 * - `get_gstr1` over reports/in/gstReturns.ts: GSTR-1's tables.
 *
 * GSTR-3B is a statutory form (`get_statutory_form` with form
 * "IN-GSTR-3B"). Read-only: nothing is written.
 */
import type { Fyo } from 'fyo';
import { ValidationError } from 'fyo/utils/errors';
import { getGstRegister, GstRegisterRow } from 'reports/in/gstRegister';
import { getGstr1, Gstr1Result } from 'reports/in/gstReturns';
import { fieldError } from '../errors';
import { InferShape, s } from '../spec';
import { ReadTool } from '../types';
import { csvLine } from './vnReports';

const format = s.optional(
  s.enum(
    ['json', 'csv'] as const,
    '"json" (default): rows as objects. "csv": the rows as CSV text in `csv` instead; the totals are given either way.'
  )
);

const registerInput = s.object({
  kind: s.enum(
    ['sales', 'purchase'] as const,
    '"sales": outward supplies (output tax). "purchase": inward supplies (input tax credit).'
  ),
  fromDate: s.date('First day of the period (inclusive), by posting date.'),
  toDate: s.date('Last day of the period (inclusive), by posting date.'),
  format,
});

const GSTR1_TABLES = [
  'b2b',
  'b2cl',
  'b2cs',
  'exp',
  'cdnr',
  'cdnur',
  'nil',
  'hsn',
] as const;

const gstr1Input = s.object({
  fromDate: s.date('First day of the tax period (inclusive), by posting date.'),
  toDate: s.date('Last day of the tax period (inclusive), by posting date.'),
  format,
  table: s.optional(
    s.enum(
      GSTR1_TABLES,
      'With format "csv": the table to give as CSV (required then).'
    )
  ),
});

async function requireIndia(fyo: Fyo) {
  const country = (await fyo.getValue('AccountingSettings', 'country')) as
    | string
    | undefined;
  if (country !== 'India') {
    throw fieldError(
      'region',
      `GST returns are India's; this company is in ${
        country ?? 'an unknown country'
      }`,
      'BUSINESS_RULE_VIOLATION'
    );
  }
}

function checkDates(from: string, to: string) {
  if (to < from) {
    throw fieldError('toDate', `must be on or after fromDate (${from})`);
  }
}

async function core<T>(f: () => Promise<T>): Promise<T> {
  try {
    return await f();
  } catch (e) {
    if (e instanceof ValidationError) throw fieldError('fromDate', e.message);
    throw e;
  }
}

const yn = (v: boolean | null) => (v === null ? '' : v ? 'Y' : 'N');

export const REGISTER_CSV_COLUMNS = [
  'Invoice',
  'Date',
  'Party',
  'GSTIN',
  'Party state',
  'Place of supply',
  'Inter-state',
  'Return',
  'Against',
  'Invoice value',
  'Supply',
  'Rate',
  'Taxable value',
  'Integrated tax',
  'Central tax',
  'State/UT tax',
  'Cess',
  'Other tax',
  'After-tax adjustment',
  // #52: an export's type and shipping bill (empty for any other row).
  'Export type',
  'Port code',
  'Shipping bill number',
  'Shipping bill date',
];

function registerCsv(rows: GstRegisterRow[]): string {
  const lines = [csvLine(REGISTER_CSV_COLUMNS)];
  for (const r of rows) {
    lines.push(
      csvLine([
        r.invoice,
        r.date,
        r.party,
        r.gstin,
        r.partyState,
        r.placeOfSupply,
        yn(r.interState),
        r.isReturn ? 'Y' : 'N',
        r.returnAgainst,
        r.invoiceValue,
        r.supply,
        r.rate,
        r.taxableValue,
        r.igst,
        r.cgst,
        r.sgst,
        r.cess,
        r.otherTax,
        r.afterTaxAdjustment,
        r.exportType,
        r.shippingBill?.portCode ?? null,
        r.shippingBill?.billNumber ?? null,
        r.shippingBill?.billDate ?? null,
      ])
    );
  }
  return `${lines.join('\n')}\n`;
}

const TAX_COLUMNS = [
  'Taxable Value',
  'Integrated Tax Amount',
  'Central Tax Amount',
  'State/UT Tax Amount',
  'Cess Amount',
];

/** GSTR-1's tables as CSV, in the portal's column order where it has one. */
export const GSTR1_CSV_COLUMNS: Record<typeof GSTR1_TABLES[number], string[]> =
  {
    b2b: [
      'GSTIN/UIN of Recipient',
      'Receiver Name',
      'Invoice Number',
      'Invoice date',
      'Invoice Value',
      'Place Of Supply',
      'Reverse Charge',
      'Rate',
      ...TAX_COLUMNS,
    ],
    b2cl: [
      'Invoice Number',
      'Invoice date',
      'Invoice Value',
      'Place Of Supply',
      'Rate',
      ...TAX_COLUMNS,
    ],
    b2cs: ['Place Of Supply', 'Inter-state', 'Rate', ...TAX_COLUMNS],
    // #52: the portal's exp columns (its EXPWP / EXPWOP export types).
    exp: [
      'Export Type',
      'Invoice Number',
      'Invoice date',
      'Invoice Value',
      'Port Code',
      'Shipping Bill Number',
      'Shipping Bill Date',
      'Rate',
      ...TAX_COLUMNS,
    ],
    cdnr: [
      'GSTIN/UIN of Recipient',
      'Receiver Name',
      'Note Number',
      'Note Date',
      'Note Type',
      'Against Invoice',
      'Place Of Supply',
      'Note Value',
      'Rate',
      ...TAX_COLUMNS,
    ],
    cdnur: [
      'UR Type',
      'Note Number',
      'Note Date',
      'Note Type',
      'Against Invoice',
      'Place Of Supply',
      'Note Value',
      'Rate',
      ...TAX_COLUMNS,
    ],
    nil: ['Description', 'Nil Rated Supplies', 'Exempted', 'Non-GST supplies'],
    hsn: [
      'HSN',
      'UQC',
      'Total Quantity',
      'Rate',
      'Total Value',
      ...TAX_COLUMNS,
    ],
  };

function gstr1Csv(g: Gstr1Result, table: typeof GSTR1_TABLES[number]): string {
  const tax = (r: {
    taxableValue: string;
    igst: string;
    cgst: string;
    sgst: string;
    cess: string;
  }) => [r.taxableValue, r.igst, r.cgst, r.sgst, r.cess];
  const rows: (string | number | null)[][] =
    table === 'b2b'
      ? g.b2b.map((r) => [
          r.gstin,
          r.party,
          r.invoice,
          r.date,
          r.invoiceValue,
          r.placeOfSupply,
          r.reverseCharge,
          r.rate,
          ...tax(r),
        ])
      : table === 'b2cl'
      ? g.b2cl.map((r) => [
          r.invoice,
          r.date,
          r.invoiceValue,
          r.placeOfSupply,
          r.rate,
          ...tax(r),
        ])
      : table === 'b2cs'
      ? g.b2cs.map((r) => [
          r.placeOfSupply,
          yn(r.interState),
          r.rate,
          ...tax(r),
        ])
      : table === 'cdnr'
      ? g.cdnr.map((r) => [
          r.gstin,
          r.party,
          r.invoice,
          r.date,
          r.noteType,
          r.against,
          r.placeOfSupply,
          r.invoiceValue,
          r.rate,
          ...tax(r),
        ])
      : table === 'exp'
      ? g.exp.map((r) => [
          r.exportType,
          r.invoice,
          r.date,
          r.invoiceValue,
          r.portCode,
          r.shippingBillNo,
          r.shippingBillDate,
          r.rate,
          ...tax(r),
        ])
      : table === 'cdnur'
      ? g.cdnur.map((r) => [
          r.urType ?? null,
          r.invoice,
          r.date,
          r.noteType,
          r.against,
          r.placeOfSupply,
          r.invoiceValue,
          r.rate,
          ...tax(r),
        ])
      : table === 'nil'
      ? g.nil.map((r) => [r.description, r.nil, r.exempt, r.nonGst])
      : g.hsn.map((r) => [
          r.hsnCode,
          r.unit,
          r.quantity,
          r.rate,
          r.totalValue,
          ...tax(r),
        ]);
  return `${[GSTR1_CSV_COLUMNS[table], ...rows].map(csvLine).join('\n')}\n`;
}

export const getGstRegisterTool: ReadTool = {
  name: 'get_gst_register',
  kind: 'read',
  description:
    "India (#24, preview): the GST register for fromDate..toDate (both inclusive, by posting date), from the live ledger: one row per submitted, uncancelled sales invoice (kind \"sales\") or purchase invoice (\"purchase\") and GST category on it: `supply` taxable (at `rate`, the template's total GST rate), nil, exempt (an Exempt template), nonGst (no tax template) or zeroRated (#52: every line of an export, gstExport WPAY/WOPAY, at its rate; place of supply 96-Other Countries, inter-state, with `exportType` and `shippingBill` {portCode, billNumber, billDate} once set_shipping_bill recorded it, null on notes). Each tax head (igst, cgst, sgst, cess) is the invoice's movement on that head's accounts (found by name: IGST, CGST, SGST/UTGST, Cess, or under a group so named) and `taxableValue` the value the tax was computed on (the invoice's lines), so a row's tax is its rate × its value, and `afterTaxAdjustment` (on the invoice's largest row) what is left of the invoice value: loyalty points redeemed, an invoice-level discount the tax was not reduced by, the round-off (AFTER_TAX_REDUCTION in issues when it is a rupee or more); values + tax + afterTaxAdjustment = the invoice value, the party's movement, and the tax heads equal the ledger exactly; an invoice with several rates has its posted tax split by category from its lines, each row's `hsn` split further by HSN code and unit. Credit and debit notes count negative (isReturn, returnAgainst). `interState` by the tax charged (IGST or CGST/SGST), else by the party's and the company's states; `placeOfSupply` (sales) is the party's state (its address, else its GSTIN), else the company's for an intra-state supply. `issues` lists what a return would need fixed (PLACE_OF_SUPPLY_UNKNOWN, IGST_ON_INTRA_STATE_SUPPLY, CGST_ON_INTER_STATE_SUPPLY, MIXED_TAX_HEADS, COMPANY_STATE_UNKNOWN, AFTER_TAX_REDUCTION, TAXABLE_AMOUNT_READ (an invoice from Frappe Books whose taxable amount is read from the tax it posted; v0.4.19 and later showed it lower until this was put right, so a filed return can differ: the accountant decides), TAXABLE_AMOUNT_NO_TAX (an invoice or bill from Frappe Books with its option Apply Discount After Tax ticked, on which no tax was posted, though its lines have a rate; its taxable amount is shown in full, and the message says what to ask the accountant and whether it was shown lower before), HSN_MISSING once per sales line that has a tax template but no HSN/SAC code, with `line` (1-based) and `item`, and SHIPPING_BILL_MISSING for an export of goods (a line whose HSN/SAC is not a 99… service code) with no shipping bill, naming that line; PLACE_OF_SUPPLY_UNKNOWN for a customer abroad says to set gstExport if it is an export). India companies only (BUSINESS_RULE_VIOLATION otherwise). format \"csv\" gives the rows in `csv`.",
  input: registerInput,
  async run(ctx, args: InferShape<typeof registerInput.shape>) {
    await requireIndia(ctx.fyo);
    checkDates(args.fromDate, args.toDate);
    const reg = await core(() =>
      getGstRegister(ctx.fyo, {
        kind: args.kind,
        fromDate: args.fromDate,
        toDate: args.toDate,
      })
    );
    if (args.format !== 'csv') return reg;
    const { rows, ...rest } = reg;
    return { ...rest, rowCount: rows.length, csv: registerCsv(rows) };
  },
};

export const getGstr1Tool: ReadTool = {
  name: 'get_gstr1',
  kind: 'read',
  description:
    'India (#24, preview): GSTR-1, the outward supplies of fromDate..toDate, from the GST register (get_gst_register kind sales), so every table adds up to the ledger. Tables: b2b (4A, to a party with a GSTIN; per invoice and rate), b2cl (5, unregistered, inter-state, invoice value above ₹1,00,000, or ₹2,50,000 before 2024-08-01), b2cs (7, the other unregistered supplies with their credit notes, per place of supply, rate and inter/intra-state), exp (6A, #52: exports, gstExport WPAY/WOPAY, per invoice and rate, with the shipping bill\'s port code, number and date, blank until set_shipping_bill records it; never in b2b, b2cl, b2cs or nil), cdnr / cdnur (9B, credit notes to registered persons / against a B2CL invoice or an export; noteType C; cdnur `urType` B2CL, EXPWP or EXPWOP), nil (8, nil rated, exempted and non-GST, inter/intra-state × registered/unregistered), hsn (12, per HSN code, unit and rate). Credit notes count negative. `totals` per table, `total` = the register\'s; `notFilled` names the tables Pacioli has nothing for (6B/6C SEZ and deemed exports, advances, amendments, documents issued, e-commerce); `issues` as get_gst_register\'s (HSN_MISSING among them). GSTR-3B: get_statutory_form with form "IN-GSTR-3B". format "csv" with `table` gives that table in `csv`, in the portal\'s column order.',
  input: gstr1Input,
  async run(ctx, args: InferShape<typeof gstr1Input.shape>) {
    await requireIndia(ctx.fyo);
    checkDates(args.fromDate, args.toDate);
    if (args.format === 'csv' && !args.table) {
      throw fieldError('table', 'format "csv" needs the table to give');
    }
    const g = await core(() => getGstr1(ctx.fyo, args.fromDate, args.toDate));
    if (args.format !== 'csv') return g;
    const table = args.table!;
    return {
      fromDate: g.fromDate,
      toDate: g.toDate,
      currency: g.currency,
      table,
      rowCount: g[table].length,
      totals: g.totals,
      total: g.total,
      issues: g.issues,
      csv: gstr1Csv(g, table),
    };
  },
};
