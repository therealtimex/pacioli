/**
 * Pacioli (#30): US sales tax liability by jurisdiction, read-only (preview,
 * needs local review). The figures are reports/us/salesTaxLiability.ts's;
 * this checks the company and the period and gives a table as CSV.
 * Pacioli does not look up rates or file returns.
 */
import type { Fyo } from 'fyo';
import { ValidationError } from 'fyo/utils/errors';
import {
  getSalesTaxLiability,
  SalesTaxLiabilityResult,
} from 'reports/us/salesTaxLiability';
import { fieldError } from '../errors';
import { InferShape, s } from '../spec';
import { ReadTool } from '../types';
import { csvLine } from './vnReports';

export const SALES_TAX_TABLES = [
  'jurisdictions',
  'accounts',
  'exempt',
  'notTaxed',
] as const;
type Table = typeof SALES_TAX_TABLES[number];

export const SALES_TAX_CSV_COLUMNS: Record<Table, string[]> = {
  jurisdictions: [
    'Jurisdiction',
    'Type',
    'Account',
    'Rate',
    'Taxable sales',
    'Sales tax',
    'Taxable returns',
    'Returns tax',
    'Taxable',
    'Tax',
    'Invoices',
    'Credit notes',
  ],
  accounts: [
    'Account',
    'Opening',
    'Invoice tax',
    'Other movement',
    'Closing',
    'By jurisdiction',
    'Ties',
  ],
  exempt: [
    'State',
    'Amount',
    'Invoices',
    'Certificates',
    'Amount without certificate',
    'Invoices without certificate',
  ],
  notTaxed: ['State', 'Amount', 'Invoices'],
};

const input = s.object({
  fromDate: s.date('First day of the period (inclusive), by posting date.'),
  toDate: s.date('Last day of the period (inclusive), by posting date.'),
  format: s.optional(
    s.enum(
      ['json', 'csv'] as const,
      '"json" (default): the tables as objects. "csv": one table as CSV text in `csv` (see `table`); the issues and `ties` are given either way.'
    )
  ),
  table: s.optional(
    s.enum(
      SALES_TAX_TABLES,
      'With format "csv": the table to give (default "jurisdictions").'
    )
  ),
});

async function requireUs(fyo: Fyo) {
  const country = (await fyo.getValue('AccountingSettings', 'country')) as
    | string
    | undefined;
  if (country !== 'United States') {
    throw fieldError(
      'region',
      `sales tax by jurisdiction is for US companies; this company is in ${
        country ?? 'an unknown country'
      }`,
      'BUSINESS_RULE_VIOLATION'
    );
  }
}

function csvOf(r: SalesTaxLiabilityResult, table: Table): string {
  const lines = [csvLine(SALES_TAX_CSV_COLUMNS[table])];
  if (table === 'jurisdictions') {
    for (const j of r.jurisdictions) {
      lines.push(
        csvLine([
          j.jurisdiction,
          j.jurisdictionType,
          j.account,
          j.rate,
          j.taxableSales,
          j.salesTax,
          j.taxableReturns,
          j.returnsTax,
          j.taxable,
          j.tax,
          j.invoices,
          j.creditNotes,
        ])
      );
    }
  } else if (table === 'accounts') {
    for (const a of r.accounts) {
      lines.push(
        csvLine([
          a.account,
          a.opening,
          a.invoiceTax,
          a.otherMovement,
          a.closing,
          a.byJurisdiction,
          a.ties ? 'Y' : 'N',
        ])
      );
    }
  } else {
    for (const u of r[table]) {
      lines.push(
        csvLine([
          u.state,
          u.amount,
          u.invoices,
          ...(table === 'exempt'
            ? [
                (u.certificates ?? []).join('; '),
                u.withoutCertificate?.amount ?? '0.00',
                u.withoutCertificate?.invoices ?? 0,
              ]
            : []),
        ])
      );
    }
  }
  return lines.join('\n') + '\n';
}

export const getSalesTaxLiabilityTool: ReadTool = {
  name: 'get_sales_tax_liability',
  kind: 'read',
  description:
    "United States (#30, preview): sales tax for fromDate..toDate (both inclusive, by posting date), from the posted sales invoices and credit notes and the live ledger. `jurisdictions`: per jurisdiction (each tax template row names one: create_tax_template details[].jurisdiction), liability account and rate, the taxable sales and the tax, credit notes apart (taxableReturns, returnsTax, negative) and net (taxable, tax); a combined template (state + county + city) counts a line in each of its jurisdictions; a row with no jurisdiction is reported with jurisdiction null. `accounts`: per sales tax liability account, opening balance, the tax the period's invoices and notes put on it (invoiceTax), other movement (payments to the state, journal entries; listed in `other`), closing (the tax owed), and `ties` (the jurisdictions' tax on it = invoiceTax; `ties` overall). The tax is the ledger's: an account's tax on an invoice is split over its jurisdictions by the template rows, the rounding cent to the largest. `exempt`: untaxed lines on invoices made for a customer holding an exemption (the invoice keeps it as made: a later change of the customer's flag moves no past period), by the state the invoice was posted with, with the certificates and, apart, the sales `withoutCertificate`; `exemptNote` with them says what Pacioli doesn't check: tell the Human. `notTaxed`: other untaxed lines, by state. `notTaxedExemptNow` (only when there are any): of those, the sales to customers who are marked as exempt now, made before the mark (set_party_sales_tax_exemption), with `message`: tell the Human before they file. `issues`: JURISDICTION_MISSING, TAX_NOT_FROM_TEMPLATE, STATE_UNKNOWN, EXEMPT_CUSTOMER_TAXED (an exempt customer charged tax anyway), TAXABLE_AMOUNT_READ (an invoice from Frappe Books whose taxable amount is read from the tax it posted; v0.4.19 and later showed it lower until this was put right, so a filed return can differ: the accountant decides), TAXABLE_AMOUNT_NO_TAX (an invoice or bill from Frappe Books with its option Apply Discount After Tax ticked, on which no tax was posted, though its lines have a rate; its taxable amount is shown in full, and the message says what to ask the accountant and whether it was shown lower before). Pacioli does not look up rates or file returns. US companies only (BUSINESS_RULE_VIOLATION otherwise). format \"csv\" with `table` (default jurisdictions) gives that table in `csv`.",
  input,
  async run(ctx, args: InferShape<typeof input.shape>) {
    await requireUs(ctx.fyo);
    if (args.toDate < args.fromDate) {
      throw fieldError(
        'toDate',
        `must be on or after fromDate (${args.fromDate})`
      );
    }
    let r: SalesTaxLiabilityResult;
    try {
      r = await getSalesTaxLiability(ctx.fyo, {
        fromDate: args.fromDate,
        toDate: args.toDate,
      });
    } catch (e) {
      if (e instanceof ValidationError) throw fieldError('fromDate', e.message);
      throw e;
    }
    if (args.format !== 'csv') return r;
    const table = args.table ?? 'jurisdictions';
    return {
      fromDate: r.fromDate,
      toDate: r.toDate,
      currency: r.currency,
      table,
      rowCount: r[table].length,
      ties: r.ties,
      issues: r.issues,
      ...(r.exemptAtZero ? { exemptAtZero: r.exemptAtZero } : {}),
      ...(r.notTaxedExemptNow
        ? { notTaxedExemptNow: r.notTaxedExemptNow }
        : {}),
      ...(r.exemptNote ? { exemptNote: r.exemptNote } : {}),
      csv: csvOf(r, table),
    };
  },
};
