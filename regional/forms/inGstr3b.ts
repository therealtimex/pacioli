/**
 * Pacioli (#24): India's GSTR-3B, the monthly summary return, as a form
 * (preview, needs local review).
 *
 * Its figures are those of the GST register (reports/in/gstRegister.ts),
 * read through the engine's `gstr3b` statement (reports/in/gstReturns.ts,
 * getGstr3bFigures), so they equal the ledger's tax movement: output tax
 * from posted sales invoices and their credit notes, input tax credit from
 * posted purchase invoices and their debit notes.
 *
 * A table's columns (taxable value, integrated, central, state/UT tax,
 * cess) are lines of their own: `3.1.a.tv`, `3.1.a.igst`, …
 *
 * Left empty, with why: supplies to SEZ, reverse charge, imports, ISD,
 * ITC reversals and ineligible ITC (Pacioli records none of them), 3.2
 * (by place, in GSTR-1's B2CS and B2CL), and 6.1 (the payment of tax
 * applies the order of utilisation of credit, which is the portal's).
 */
import type { FormDefinition, FormLine } from './types';

const PREVIEW_NOTE =
  "Preview, needs local review: built from the GST law's published tables and the India chart, not yet reviewed by an Indian tax practitioner. The figures come from posted invoices only; journal entries on the GST accounts are not in the return.";

const L = (en: string) => ({ local: en, en });

const HEADS = [
  ['igst', 'Integrated tax'],
  ['cgst', 'Central tax'],
  ['sgst', 'State/UT tax'],
  ['cess', 'Cess'],
] as const;

const fig = (
  code: string,
  label: string,
  path: string,
  extra: Partial<FormLine> = {}
): FormLine => ({
  code,
  label: L(label),
  level: 2,
  top: true,
  source: { kind: 'statement', statement: 'gstr3b', path },
  ...extra,
});
const none = (
  code: string,
  label: string,
  reason: string,
  extra: Partial<FormLine> = {}
): FormLine => ({
  code,
  label: L(label),
  level: 1,
  top: true,
  source: { kind: 'none', reason },
  ...extra,
});
const heading = (code: string, label: string): FormLine =>
  none(code, label, 'a heading of the table', { level: 0 });

/** A table row's value and tax columns. */
const taxRow = (
  code: string,
  label: string,
  path: string,
  withValue = true
): FormLine[] => [
  ...(withValue
    ? [
        fig(
          `${code}.tv`,
          `${label}: total taxable value`,
          `${path}.taxableValue`
        ),
      ]
    : []),
  ...HEADS.map(([h, name]) =>
    fig(`${code}.${h}`, `${label}: ${name.toLowerCase()}`, `${path}.${h}`)
  ),
];

export const IN_GSTR_3B: FormDefinition = {
  id: 'IN-GSTR-3B',
  country: 'India',
  name: L('GSTR-3B'),
  basis: 'Central Goods and Services Tax Rules, 2017, rule 61(5), Form GSTR-3B',
  status: 'preview',
  statusNote: PREVIEW_NOTE,
  kind: 'period',
  columns: ['current'],
  columnLabels: { current: L('Tax period') },
  csvHeaders: { label: 'Nature of supplies', code: 'Code', note: 'Note' },
  // No account lines: the figures are the register's.
  coverage: { rootTypes: [] },
  appliesTo: { country: 'India', accountNames: ['IGST', 'CGST', 'SGST'] },
  lines: [
    heading(
      '3.1',
      '3.1 Details of outward supplies and inward supplies liable to reverse charge'
    ),
    ...taxRow(
      '3.1.a',
      '(a) Outward taxable supplies (other than zero rated, nil rated and exempted)',
      'outward.taxable'
    ),
    // #52: exports (WPAY and WOPAY, net of their notes); the return's
    // columns for (b) are the value, integrated tax and cess. Supplies to
    // SEZ are not recorded as such.
    fig(
      '3.1.b.tv',
      '(b) Outward taxable supplies (zero rated): total taxable value',
      'outward.zeroRated.taxableValue'
    ),
    fig(
      '3.1.b.igst',
      '(b) Outward taxable supplies (zero rated): integrated tax',
      'outward.zeroRated.igst'
    ),
    fig(
      '3.1.b.cess',
      '(b) Outward taxable supplies (zero rated): cess',
      'outward.zeroRated.cess'
    ),
    fig(
      '3.1.c.tv',
      '(c) Other outward supplies (nil rated, exempted): total taxable value',
      'outward.nilExempt.taxableValue'
    ),
    none(
      '3.1.d',
      '(d) Inward supplies (liable to reverse charge)',
      'reverse charge is not recorded'
    ),
    fig(
      '3.1.e.tv',
      '(e) Non-GST outward supplies: total taxable value',
      'outward.nonGst.taxableValue'
    ),
    none(
      '3.1.1',
      '3.1.1 Supplies notified under section 9(5)',
      'supplies through e-commerce operators are not recorded'
    ),
    none(
      '3.2',
      '3.2 Inter-state supplies to unregistered persons, composition taxable persons and UIN holders',
      'by place of supply: see GSTR-1 (get_gstr1, tables 5 and 7)'
    ),
    heading('4', '4. Eligible ITC'),
    none('4.A.1', '(A)(1) Import of goods', 'imports are not recorded'),
    none('4.A.2', '(A)(2) Import of services', 'imports are not recorded'),
    none(
      '4.A.3',
      '(A)(3) Inward supplies liable to reverse charge',
      'reverse charge is not recorded'
    ),
    none('4.A.4', '(A)(4) Inward supplies from ISD', 'ISD is not recorded'),
    ...taxRow('4.A.5', '(A)(5) All other ITC', 'itc.all', false),
    none(
      '4.B',
      '(B) ITC reversed',
      'reversals (rules 38, 42, 43, section 17(5)) are not computed; the net ITC below is the ITC available'
    ),
    ...HEADS.map(([h, name]) => ({
      code: `4.C.${h}`,
      label: L(`(C) Net ITC available (A) − (B): ${name.toLowerCase()}`),
      level: 2,
      top: true,
      source: { kind: 'formula' as const, expression: `4.A.5.${h}` },
    })),
    none('4.D', '(D) Other details', 'ineligible ITC is not computed'),
    heading('5', '5. Values of exempt, nil-rated and non-GST inward supplies'),
    fig(
      '5.a.inter',
      'From a supplier under composition scheme, exempt and nil rated supply: inter-state',
      'inward.nilExempt.interState'
    ),
    fig(
      '5.a.intra',
      'From a supplier under composition scheme, exempt and nil rated supply: intra-state',
      'inward.nilExempt.intraState'
    ),
    fig('5.b.inter', 'Non GST supply: inter-state', 'inward.nonGst.interState'),
    fig('5.b.intra', 'Non GST supply: intra-state', 'inward.nonGst.intraState'),
    none(
      '5.1',
      '5.1 Interest and late fee',
      'interest and late fees are not computed'
    ),
    none(
      '6.1',
      '6.1 Payment of tax',
      'the order in which credit pays each tax (section 49, rule 88A) is applied on the portal'
    ),
  ],
};
