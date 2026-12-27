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

/** The lines that carry sales tax, 1-based. */
async function taxedLines(doc: Doc): Promise<ExemptCustomerTaxed['lines']> {
  const lines: ExemptCustomerTaxed['lines'] = [];
  for (const [i, row] of ((doc.items ?? []) as Doc[]).entries())
    if (row.tax && (await charges(doc.fyo, String(row.tax))))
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
}> {
  if (!doc.fieldMap?.customerTaxExempt) return {};
  const taxExemption = exemptionIn(doc as unknown as Record<string, unknown>);
  if (!taxExemption) return {};
  if (doc.submitted || doc.cancelled || doc.returnAgainst)
    return { taxExemption };
  const lines = await taxedLines(doc);
  if (!lines.length) return { taxExemption };
  const { certificate } = taxExemption;
  return {
    taxExemption,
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
        )}. If the exemption covers this sale, give the lines no tax with update_draft_invoice; if not (another state, or goods the certificate doesn't cover), the tax stays.`,
    },
  };
}
