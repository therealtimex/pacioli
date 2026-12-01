import { Doc } from 'fyo/model/doc';
import { ListViewSettings } from 'fyo/model/types';
import { ValidationError } from 'fyo/utils/errors';
import { ModelNameEnum } from 'models/types';
import { hasJurisdictions } from 'regional/us/jurisdiction';

export const TAX_TEMPLATE_IN_USE = 'TAX_TEMPLATE_IN_USE';

export class TaxTemplateInUseError extends ValidationError {
  code = TAX_TEMPLATE_IN_USE;
  constructor(message: string, public readonly documents: number) {
    super(message);
    this.name = 'TaxTemplateInUseError';
  }
}

/** What a template row charges: the fields frozen once a line names it. */
function rowFields(withJurisdiction: boolean) {
  return [
    'account',
    'payment_account',
    'rate',
    ...(withJurisdiction ? ['jurisdiction', 'jurisdictionType'] : []),
  ];
}

const norm = (field: string, v: unknown) =>
  field === 'rate'
    ? Number(v ?? 0)
    : v === null || v === undefined || v === ''
    ? null
    : String(v);

export class Tax extends Doc {
  static getListViewSettings(): ListViewSettings {
    return { columns: ['name'] };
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
   */
  async validate() {
    await super.validate();
    if (this.notInserted || !this.name) return;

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
    const same =
      stored.length === now.length &&
      stored.every((r, i) =>
        fields.every((f) => norm(f, r[f]) === norm(f, now[i][f]))
      );
    if (same) return;

    const documents = await documentsUsingTax(this.fyo, this.name);
    if (!documents) return;
    throw new TaxTemplateInUseError(
      `Tax template "${this.name}" is used on ${documents} document${
        documents === 1 ? '' : 's'
      }: its rows (account, rate, payment account${
        fields.includes('jurisdiction') ? ', jurisdiction' : ''
      }) cannot change, because posted invoices and their payments read them again. Make a new template with the new rows and use it from now on.`,
      documents
    );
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
