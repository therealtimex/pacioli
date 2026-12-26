import { Doc } from 'fyo/model/doc';
import { ListViewSettings } from 'fyo/model/types';
import { ValidationError } from 'fyo/utils/errors';
import { companyTodaySync } from 'models/companyTimeZone';
import { ModelNameEnum } from 'models/types';
import { assertNoImportVatOnSupplier } from './importVat';
import {
  cleanJurisdiction,
  hasJurisdictions,
  jurisdictionKey,
  jurisdictionSpellings,
} from 'regional/us/jurisdiction';

export const TAX_TEMPLATE_IN_USE = 'TAX_TEMPLATE_IN_USE';

export class TaxTemplateInUseError extends ValidationError {
  code = TAX_TEMPLATE_IN_USE;
  constructor(message: string, public readonly documents: number) {
    super(message);
    this.name = 'TaxTemplateInUseError';
  }
}

/** What a template row charges: the fields frozen once a line names it. */
export function rowFields(withJurisdiction: boolean) {
  return [
    'account',
    'payment_account',
    'rate',
    ...(withJurisdiction ? ['jurisdiction', 'jurisdictionType'] : []),
  ];
}

const norm = (field: string, v: unknown) =>
  field === 'jurisdiction'
    ? jurisdictionKey(v) || null
    : field === 'rate'
    ? Number(v ?? 0)
    : v === null || v === undefined || v === ''
    ? null
    : String(v);

/** The fields an empty value of may be filled in on a used template. */
const FILLABLE = ['jurisdiction', 'jurisdictionType'];

/**
 * How new rows differ from a template's stored rows, row by row in order:
 * - 'same': nothing;
 * - 'fill': only a jurisdiction or jurisdiction type that was empty is now
 *   set (lead r20: how an existing US company fills in its old templates;
 *   tax reported as unassigned gets its jurisdiction, and nothing reported
 *   under one moves);
 * - 'change': anything else (a row added or removed, an account, rate or
 *   payment account changed, a jurisdiction set to another or cleared).
 * A jurisdiction compares by its folded key (jurisdictionKey), so a
 * re-spelling of the same one ("california ") is not a change.
 * Used by the core freeze below and by update_tax_template's early answer.
 */
export function taxRowChange(
  stored: Record<string, unknown>[],
  now: Record<string, unknown>[],
  fields: string[]
): 'same' | 'fill' | 'change' {
  if (stored.length !== now.length) return 'change';
  let filled = false;
  for (let i = 0; i < stored.length; i++) {
    for (const f of fields) {
      const was = norm(f, stored[i][f]);
      const is = norm(f, now[i][f]);
      if (was === is) continue;
      if (FILLABLE.includes(f) && was === null) {
        filled = true;
        continue;
      }
      return 'change';
    }
  }
  return filled ? 'fill' : 'same';
}

export class Tax extends Doc {
  static getListViewSettings(): ListViewSettings {
    return { columns: ['name'] };
  }

  /**
   * Pacioli (#30, verifier-2 r20 note 2): one jurisdiction, one spelling on
   * every path, as the tools store it: cleaned, and in the first spelling
   * of one already on a template with the same folded key.
   */
  async beforeSync() {
    await super.beforeSync();
    if (!hasJurisdictions(this.fyo)) return;
    const spellings = await jurisdictionSpellings(this.fyo);
    for (const row of (this.details ?? []) as Doc[]) {
      const cleaned = cleanJurisdiction(row.jurisdiction);
      const spelling = cleaned
        ? spellings.get(jurisdictionKey(cleaned)) ?? cleaned
        : null;
      if (spelling) spellings.set(jurisdictionKey(spelling), spelling);
      if ((row.jurisdiction ?? null) !== spelling) row.jurisdiction = spelling;
    }
  }

  /**
   * Pacioli (#30, lead r15; #8's rule, moved into the core): the rows of a
   * template a document line names are frozen. The core reads an invoice's
   * tax from its template whenever the invoice is synced again (a payment
   * or a return re-syncs a posted one), and a payment reads its payment
   * account, and the US sales tax report its jurisdictions: changing a used
   * template's account, rate, payment account or jurisdiction would change
   * what posted invoices say they charged, and to whom, away from the
   * ledger. So it is refused here, on every path (update_tax_template, which
   * answers first, the UI, a CSV import): TAX_TEMPLATE_IN_USE. The name and
   * other fields stay editable; for new rows, make a new template.
   * One exception (lead r20): an empty jurisdiction or jurisdiction type may
   * be filled in (taxRowChange 'fill'); one set cannot change or be cleared.
   */
  async validate() {
    await super.validate();
    if (this.notInserted || !this.name) return assertImportVat(this);

    const fields = rowFields(hasJurisdictions(this.fyo));
    const stored = (await this.fyo.db.getAllRaw(ModelNameEnum.TaxDetail, {
      fields: [...fields, 'idx'],
      filters: { parent: this.name },
      orderBy: 'idx',
      order: 'asc',
    })) as Record<string, unknown>[];
    const now = ((this.details ?? []) as Doc[]).map((d) =>
      Object.fromEntries(fields.map((f) => [f, d.get(f)]))
    );
    if (taxRowChange(stored, now, fields) !== 'change') return;

    const documents = await documentsUsingTax(this.fyo, this.name);
    if (!documents) return assertImportVat(this);
    // Refused: drop this document from the cache. Invoices read their
    // templates through it (Invoice.getTax), and the caller's edited copy
    // would otherwise give the next invoice synced (a posted one, by a
    // payment) the rows this refusal kept out.
    this.fyo.doc.removeFromCache(this.schemaName, this.name);
    throw new TaxTemplateInUseError(
      `Tax template "${this.name}" is used on ${documents} document${
        documents === 1 ? '' : 's'
      }: its rows (account, rate, payment account${
        fields.includes('jurisdiction') ? ', jurisdiction' : ''
      }) cannot change, because posted invoices and their payments read them again${
        fields.includes('jurisdiction')
          ? ' (an empty jurisdiction may only be filled in)'
          : ''
      }. Make a new template with the new rows and use it from now on.`,
      documents
    );
  }
}

/**
 * Issue 403: rows that put the VAT on imports on what a supplier is owed.
 * Asked only of a new template or of new rows, so that one from an earlier
 * version or a Frappe Books file still opens, and its name can change.
 */
async function assertImportVat(tax: Tax) {
  try {
    await assertNoImportVatOnSupplier(
      tax.fyo,
      ((tax.details ?? []) as Doc[]).map((d) => ({
        account: d.account,
        payment_account: d.payment_account,
        rate: d.rate,
      })),
      companyTodaySync(tax.fyo)
    );
  } catch (error) {
    // The refused rows must not reach the next invoice synced, as above.
    if (tax.name) tax.fyo.doc.removeFromCache(tax.schemaName, tax.name);
    throw error;
  }
}

/** How many documents have a line naming the template (drafts included). */
export async function documentsUsingTax(
  fyo: Doc['fyo'],
  name: string
): Promise<number> {
  let documents = 0;
  for (const schema of Object.values(fyo.schemaMap)) {
    if (!schema?.isChild) continue;
    for (const f of schema.fields) {
      if (f.fieldtype !== 'Link' || (f as { target?: string }).target !== 'Tax')
        continue;
      const rows = (await fyo.db.getAllRaw(schema.name, {
        fields: ['parent'],
        filters: { [f.fieldname]: name },
      })) as { parent: string }[];
      documents += new Set(rows.map((r) => r.parent)).size;
    }
  }
  return documents;
}
