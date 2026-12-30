/**
 * The bills in the books by their VAT invoice: the seller's tax code, the
 * series and the number (issue 242), for the once-only check, the imports and
 * the parts of one invoice (issue 340). In a file of its own: helpers.ts
 * reads it, so it imports no tool.
 */
import type { Fyo } from 'fyo';
import { vatInvoiceKey } from './imports/vatInvoices';

export interface PartyIndex {
  byTaxId: Map<string, { name: string; role: string }>;
  names: Set<string>;
  byName: Map<string, { name: string; role: string; taxId: string }>;
}

export async function loadParties(fyo: Fyo): Promise<PartyIndex> {
  const rows = (await fyo.db.getAllRaw('Party', {
    fields: ['name', 'role', 'taxId'],
  })) as {
    name: string;
    role: string;
    taxId: string | null;
  }[];
  const index: PartyIndex = {
    byTaxId: new Map(),
    names: new Set(),
    byName: new Map(),
  };
  for (const r of rows) {
    index.names.add(r.name);
    index.byName.set(r.name, {
      name: r.name,
      role: r.role,
      taxId: (r.taxId ?? '').trim(),
    });
    if (r.taxId?.trim())
      index.byTaxId.set(r.taxId.trim(), { name: r.name, role: r.role });
  }
  return index;
}

/** A bill in the books with a VAT invoice's series and number. */
export interface KeyedInvoice {
  name: string;
  party: string;
  invoiceSeries: string | null;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  cancelled: unknown;
  submitted: unknown;
  /** The goods receipt it was made from. */
  backReference: string | null;
  /** The bill that it is a debit note of. */
  returnAgainst: string | null;
  currency: string | null;
  /** As stored: a decimal string. */
  grandTotal: string | null;
}
const KEYED_FIELDS = [
  'name',
  'party',
  'invoiceSeries',
  'invoiceNumber',
  'invoiceDate',
  'cancelled',
  'submitted',
  'backReference',
  'returnAgainst',
  'currency',
  'grandTotal',
];

/** Existing invoices by series, number and party tax code. */
export async function existingInvoices(
  fyo: Fyo,
  schemaName: string,
  parties: PartyIndex
) {
  const rows = (await fyo.db.getAllRaw(schemaName, {
    fields: KEYED_FIELDS,
  })) as unknown as KeyedInvoice[];
  const out = new Map<string, KeyedInvoice[]>();
  // lead r65: a cancelled invoice posts nothing and may be re-entered; it
  // is only remembered, so the new draft can name what it replaces.
  const cancelled = new Map<string, string>();
  for (const r of rows) {
    if (!r.invoiceSeries || !r.invoiceNumber) continue;
    const taxId = parties.byName.get(r.party)?.taxId ?? '';
    // Stored rows as they are, compared normalized: an older row in another
    // case still blocks a new draft of it (vatcase brief), and one typed
    // with leading zeros (issue 242).
    const key = vatInvoiceKey(taxId, r.invoiceSeries, r.invoiceNumber);
    if (Number(r.cancelled)) cancelled.set(key, r.name);
    else out.set(key, [...(out.get(key) ?? []), r]);
  }
  return { live: out, cancelled };
}

/**
 * Issue 242: the bills in the books with this party's VAT invoice, by the
 * once-only key (a cancelled one doesn't count, as for an import). Without a
 * tax code, the party's own bills only. `except`: a draft moved to this party
 * is not its own duplicate (verifier S3). More than one: the parts of an
 * invoice for several deliveries (issue 340), or an older repeat.
 */
export async function vatInvoicesInBooks(
  fyo: Fyo,
  schemaName: string,
  party: string,
  series: string,
  number: string,
  except?: string
): Promise<KeyedInvoice[]> {
  const parties = await loadParties(fyo);
  const taxIdOf = (p: string) => parties.byName.get(p)?.taxId ?? '';
  const taxId = taxIdOf(party).replace(/\s/g, '');
  const rows = (await fyo.db.getAllRaw(schemaName, {
    fields: KEYED_FIELDS,
    ...(taxId ? {} : { filters: { party } }),
  })) as unknown as KeyedInvoice[];
  const key = vatInvoiceKey(taxId, series, number);
  return rows
    .filter(
      (r) =>
        r.name !== except &&
        r.invoiceSeries &&
        r.invoiceNumber &&
        !Number(r.cancelled) &&
        vatInvoiceKey(
          taxId ? taxIdOf(r.party) : '',
          r.invoiceSeries,
          r.invoiceNumber
        ) === key
    )
    .sort((a, b) => a.name.localeCompare(b.name));
}
