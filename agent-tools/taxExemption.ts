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

/**
 * An item's default tax on a sale to a customer who is marked as exempt: the
 * core puts it on every line of the item, so a line without tax needs an item
 * without one. Not a 0% template: the sales tax report has such a line under
 * its jurisdiction, as taxable, and not under `exempt`. Null when the customer
 * isn't exempt, or the template charges nothing.
 */
export async function exemptDefaultTax(
  fyo: Fyo,
  party: string,
  item: Record<string, unknown>,
  tax: string
): Promise<string | null> {
  const { fields = [] } = fyo.schemaMap[ModelNameEnum.Party] ?? {};
  if (!fields.some((f) => f.fieldname === 'salesTaxExempt')) return null;
  const exempt = await customerExemption(fyo, party);
  if (!exempt || !(await charges(fyo, tax))) return null;
  // Without a tax of its own, the item has its group's.
  const groupTax =
    item.itemGroup &&
    (await fyo.getValue('ItemGroup', String(item.itemGroup), 'tax'));
  const second =
    'make a second item for exempt sales with create_item (tax: null, the same accounts), use it on this line, and tell the Human that you made it and that it is for exempt customers only';
  const takeOff = `this one is kept in stock, so its default has to come off while the sale is made. Ask the Human, and do it only if they say so: update_item (tax: null), draft this sale, and once it is posted, update_item (tax: "${tax}") again. Put back earlier, the tax is on this sale too. If the till sold the item in between, put the tax back only when the till's closing is posted too. In between the till sells the item without tax to everybody, and nothing refuses another customer's line without tax: name the tax on each`;
  const none =
    "this one is kept in stock and its item group has a tax, which no tool takes off. Tell the Human that Pacioli can't draft this line without tax yet; their accountant says how to record the sale. Don't use a 0% template instead";
  return `${party} is marked as exempt from sales tax (${
    exempt.certificate ?? 'no certificate recorded'
  }). Ask the Human whether the exemption covers this sale. If not, pass tax: "${tax}". If it does, don't pass it, and no 0% template either: the sales tax report would count the line as taxable at 0%, not as exempt. Without tax, the line needs an item that has no default tax: ${
    !item.trackItem ? second : groupTax ? none : takeOff
  }.`;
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
        )}. If the exemption covers this sale, give the lines no tax with update_draft_invoice (tax: null; where the item has a default tax, the refusal says what to do); if not (another state, or goods the certificate doesn't cover), the tax stays.`,
    },
  };
}
