/**
 * Pacioli (#30, lead r15): a US customer's sales tax exemption, kept on the
 * sales invoice.
 *
 * `Party.salesTaxExempt` and `exemptionCertificate` say whether a customer
 * holds an exemption now. A sales invoice copies them into its own
 * read-only `customerTaxExempt` and `exemptionCertificate` when the draft is
 * made, and again when its customer (or the invoice it returns) really
 * changes, as due dates are (dueDate.ts): any other save keeps the copy.
 * A credit note takes its invoice's copy. So the sales tax report
 * (reports/us/salesTaxLiability.ts) reads what the invoice was made with,
 * and a customer gaining or losing an exemption later moves no past
 * period; the party's flag can change freely.
 *
 * They change nothing in the ledger, but the report reads them, so since
 * v0.4.71 (issue 407) the posting content of an exempt sale has them: an
 * approval shows and covers them. Any other sale is signed as before.
 *
 * The fields exist on US sales invoices only (schemas/regional/us); fyo
 * runs a formula only for a field the schema has, so elsewhere this never
 * runs.
 */
import type { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';

export interface TaxExemption {
  exempt: boolean;
  certificate: string | null;
}

/** The exemption in an invoice's posting content; null when not exempt. */
export const exemptionIn = (
  content: Record<string, unknown> | null | undefined
): { certificate: string | null } | null =>
  content?.customerTaxExempt
    ? {
        certificate: content.exemptionCertificate
          ? String(content.exemptionCertificate)
          : null,
      }
    : null;

/** The fields whose real change copies the exemption again. */
export const EXEMPTION_TRIGGERS = ['party', 'returnAgainst'];

const text = (v: unknown) => (v === null || v === undefined ? '' : String(v));

/**
 * The exemption to copy onto `doc`, or undefined to keep what it holds:
 * for a new draft, and for a saved draft whose party or returnAgainst is
 * being changed to something other than what is stored.
 */
export async function taxExemptionFor(
  doc: Doc,
  fieldname?: string
): Promise<TaxExemption | undefined> {
  if (!doc.notInserted) {
    if (!fieldname || !EXEMPTION_TRIGGERS.includes(fieldname)) {
      return undefined;
    }
    const [row] = (await doc.fyo.db.getAllRaw(doc.schemaName, {
      fields: [
        'party',
        'returnAgainst',
        'submitted',
        'customerTaxExempt',
        'exemptionCertificate',
      ],
      filters: { name: doc.name as string },
    })) as Record<string, unknown>[];
    if (!row || row.submitted) return undefined;
    if (
      text(row.party) === text(doc.party) &&
      text(row.returnAgainst) === text(doc.returnAgainst)
    ) {
      // Set back to what is stored (X -> Y -> X in one edit, verifier-2
      // r20 note 1): the copy stored with it, not Y's.
      const exempt = !!row.customerTaxExempt;
      return {
        exempt,
        certificate: exempt
          ? (row.exemptionCertificate as string | null) || null
          : null,
      };
    }
  }

  if (doc.returnAgainst) {
    const [original] = (await doc.fyo.db.getAllRaw(doc.schemaName, {
      fields: ['customerTaxExempt', 'exemptionCertificate'],
      filters: { name: doc.returnAgainst as string },
    })) as Record<string, unknown>[];
    const exempt = !!original?.customerTaxExempt;
    return {
      exempt,
      certificate: exempt
        ? (original?.exemptionCertificate as string | undefined) || null
        : null,
    };
  }

  if (!doc.party) {
    return { exempt: false, certificate: null };
  }
  const exempt = !!(await doc.fyo.getValue(
    ModelNameEnum.Party,
    doc.party as string,
    'salesTaxExempt'
  ));
  const certificate = exempt
    ? ((await doc.fyo.getValue(
        ModelNameEnum.Party,
        doc.party as string,
        'exemptionCertificate'
      )) as string | undefined) || null
    : null;
  return { exempt, certificate };
}
