/**
 * Issue 407 (United States): what the tools say of a customer's exemption
 * from sales tax and of the invoice's own copy of it (models/regionalModels/
 * us/taxExemption.ts).
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { exemptionIn } from 'models/regionalModels/us/taxExemption';
import { ModelNameEnum } from 'models/types';

export type Exemption = ReturnType<typeof exemptionIn>;

export interface ExemptCustomerTaxed {
  code: 'EXEMPT_CUSTOMER_TAXED';
  /** 1-based. */
  lines: { line: number; tax: string }[];
  message: string;
}

/** A customer's mark, now. */
export async function customerExemption(
  fyo: Fyo,
  party: string
): Promise<Exemption> {
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.Party, {
    fields: ['salesTaxExempt', 'exemptionCertificate'],
    filters: { name: party },
  })) as { salesTaxExempt?: unknown; exemptionCertificate?: unknown }[];
  return exemptionIn({
    customerTaxExempt: Number(row?.salesTaxExempt ?? 0),
    exemptionCertificate: row?.exemptionCertificate,
  });
}

/** Whether a tax template charges anything. */
async function charges(fyo: Fyo, tax: string) {
  const rows = (await fyo.db.getAllRaw('TaxDetail', {
    fields: ['rate'],
    filters: { parent: tax },
  })) as { rate: unknown }[];
  return rows.some((r) => Number(r.rate) !== 0);
}

/** Whether a new sale to this customer counts as exempt. */
export async function countsAsExempt(fyo: Fyo, party: string) {
  const { fields = [] } = fyo.schemaMap[ModelNameEnum.Party] ?? {};
  return (
    fields.some((f) => f.fieldname === 'salesTaxExempt') &&
    !!(await customerExemption(fyo, party))
  );
}

/**
 * Where a line without tax is refused though the customer is marked as exempt:
 * an order's, a quote's, an imported sale's (a file may just lack the column),
 * and a draft's that doesn't have the mark. What to do instead of naming the
 * default tax. Not a 0% template: the sales tax report has such a line under
 * its jurisdiction, as taxable, and not under `exempt`. Null when the customer
 * isn't exempt, or the template charges nothing.
 */
export async function exemptDefaultTax(
  fyo: Fyo,
  party: string,
  tax: string,
  isDraftUnmarked = false
): Promise<string | null> {
  if (!(await countsAsExempt(fyo, party)) || !(await charges(fyo, tax)))
    return null;
  const exempt = await customerExemption(fyo, party);
  return `${party} is marked as exempt from sales tax (${
    exempt?.certificate ?? 'no certificate recorded'
  })${
    isDraftUnmarked ? ", but this draft isn't: it is older than the mark" : ''
  }. Ask the Human whether the customer's certificate covers this line: the goods, and what they are bought for. If not, pass tax: "${tax}". If it does, ${
    isDraftUnmarked
      ? 'give takeExemption: true in the same call; the line can then be without tax'
      : "the sales invoice itself can have the line without tax: create_draft_sales_invoice with tax: null, or lineTaxes with tax: null when it is drafted from an order, a quote or a shipment. An order or a quote names the tax. A sale that is imported or recurring can't leave it out: draft that sale by itself, or use an item without a default tax for it"
  }. Don't use a 0% template: the sales tax report would count the line as taxable at 0%, not as exempt.`;
}

/** The lines that carry sales tax, 1-based. */
async function taxedLines(doc: Doc): Promise<ExemptCustomerTaxed['lines']> {
  const lines: ExemptCustomerTaxed['lines'] = [];
  for (const [i, row] of ((doc.items ?? []) as Doc[]).entries())
    if (row.tax && (await charges(doc.fyo, String(row.tax))))
      lines.push({ line: i + 1, tax: String(row.tax) });
  return lines;
}

/** The lines at 0%: every row of their template charges nothing. */
async function zeroLines(doc: Doc): Promise<ExemptCustomerTaxed['lines']> {
  const lines: ExemptCustomerTaxed['lines'] = [];
  for (const [i, row] of ((doc.items ?? []) as Doc[]).entries())
    if (row.tax && !(await charges(doc.fyo, String(row.tax))))
      lines.push({ line: i + 1, tax: String(row.tax) });
  return lines;
}

/** The sales taxes an invoice charges, each once. */
export const taxesCharged = async (doc: Doc): Promise<string[]> => [
  ...new Set((await taxedLines(doc)).map((l) => l.tax)),
];

/**
 * For an invoice tool's answer: that the sale counts as exempt, and on a
 * draft the lines that carry sales tax all the same. Nothing for any other
 * invoice. Display only: it isn't signed and refuses nothing.
 */
export async function taxExemptionField(doc: Doc): Promise<{
  taxExemption?: { certificate: string | null };
  exemptCustomerTaxed?: ExemptCustomerTaxed;
  exemptCustomerAtZero?: {
    lines: { line: number; tax: string }[];
    message: string;
  };
}> {
  if (!doc.fieldMap?.customerTaxExempt) return {};
  const taxExemption = exemptionIn(doc as unknown as Record<string, unknown>);
  if (!taxExemption) return {};
  if (doc.submitted || doc.cancelled || doc.returnAgainst)
    return { taxExemption };
  const lines = await taxedLines(doc);
  const zero = await zeroLines(doc);
  const atZero = zero.length
    ? {
        exemptCustomerAtZero: {
          lines: zero,
          message: `These lines are at 0%: ${zero
            .map((l) => `${l.line} (${l.tax})`)
            .join(', ')}, and ${String(
            doc.party
          )} is marked as exempt. Ask the Human which of them the customer's certificate covers. Give those no tax with update_draft_invoice (tax: null), so that the sales tax report lists them as exempt; at 0% they count as taxable. Leave the others, if the goods themselves are taxed at 0%.`,
        },
      }
    : {};
  if (!lines.length) return { taxExemption, ...atZero };
  const { certificate } = taxExemption;
  return {
    taxExemption,
    ...atZero,
    exemptCustomerTaxed: {
      code: 'EXEMPT_CUSTOMER_TAXED',
      lines,
      message: `Ask the Human: ${String(
        doc.party
      )} is marked as exempt from sales tax (${
        certificate ?? 'no certificate recorded'
      }), and these lines carry sales tax: ${lines
        .map((l) => `${l.line} (${l.tax})`)
        .join(
          ', '
        )}. Ask which of these lines the certificate covers: the goods, what they are bought for, and the state. Give those no tax with update_draft_invoice (tax: null, also for an item with a default tax); the others keep theirs.`,
    },
  };
}
