/**
 * Issue 340: one VAT invoice for several deliveries, each delivery's bill
 * made from its own goods receipt. The parts are the bills with the same
 * seller, series and number (agent-tools/imports/vatInvoices.ts areParts):
 * nothing records them. `partOfInvoice` names them beside a bill, with their
 * sum, for the owner to compare with the paper. Read live, for display only:
 * not in contentHash, the snapshot or the signature.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';
import { ZERO, formatUnits, parseUnits } from './decimal';
import { areParts } from './imports/vatInvoices';
import { vatInvoicesInBooks } from './vatInvoicesInBooks';
import type { PartOfInvoiceView } from './viewTypes';

export async function partOfInvoiceNote(
  doc: Doc
): Promise<PartOfInvoiceView | null> {
  const fyo: Fyo = doc.fyo;
  if (
    doc.schemaName !== ModelNameEnum.PurchaseInvoice ||
    doc.cancelled ||
    !doc.backReference ||
    !doc.invoiceSeries ||
    !doc.invoiceNumber
  )
    return null;
  const series = String(doc.invoiceSeries);
  const number = String(doc.invoiceNumber);
  const parts = await vatInvoicesInBooks(
    fyo,
    doc.schemaName,
    String(doc.party),
    series,
    number
  );
  if (!areParts(parts)) return null;
  const currency = String(doc.currency);
  const together = parts.every((p) => p.currency === currency)
    ? formatUnits(
        parts.reduce(
          (a, p) => a + (parseUnits(p.grandTotal ?? '') ?? ZERO),
          ZERO
        )
      )
    : null;
  const others = parts.map((p) => p.name).filter((n) => n !== doc.name);
  return {
    party: String(doc.party),
    series,
    number,
    parts: parts.map((p) => p.name),
    together,
    currency,
    message: `Part of VAT invoice ${series} ${number}, with ${others.join(
      ', '
    )}.${
      together ? ` Together ${together} ${currency}, VAT included.` : ''
    } Tell the Human to compare this with the supplier's invoice.`,
  };
}

/** `{ partOfInvoice }` for an answer, only on a part. */
export async function partOfInvoiceField(
  doc: Doc
): Promise<{ partOfInvoice?: PartOfInvoiceView }> {
  const note = await partOfInvoiceNote(doc);
  return note ? { partOfInvoice: note } : {};
}
