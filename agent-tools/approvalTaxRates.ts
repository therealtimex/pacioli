/**
 * Pacioli (task pr1, Refs #175): each tax rate inside an approval's signed
 * tax rows.
 *
 * What an approval signs holds the stored tax rows, and outside Vietnam a
 * row is one per tax account with one line's rate (the first's) when its
 * lines are at different rates. The signed content stays as it is (its hash
 * covers it); this gives the rates beside it: display only, outside the
 * snapshot, the content hash, the posting and the signature.
 *
 * - They are read from the live document (taxRowRates), only while it still
 *   has the tax working that was signed: the same lines (item, quantity,
 *   amount, template, discount), discounts, points, tax rows and totals.
 *   Then the parts add up exactly to the signed rows.
 * - When it doesn't (the draft changed, or is gone), a row whose signed
 *   lines are at different rates has no rate (null), never one line's.
 *
 * Null when every signed row's rate is right as signed: Vietnam's rows (one
 * per rate), and rows whose lines share one rate. Templates are read by the
 * names signed on the lines; a template a document uses is frozen
 * (TAX_TEMPLATE_IN_USE).
 */
import { Fyo } from 'fyo';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { ModelNameEnum } from 'models/types';
import {
  ApprovalAction,
  approvalContent,
  documentContentOf,
  loadProjected,
} from './approvals';
import { readTaxRows } from './taxRowRates';
import { afterTaxDiscountField } from './afterTaxDiscount';
import type { ApprovalTaxRate, AfterTaxDiscount } from './viewTypes';

type Row = Record<string, unknown>;

const TAXED: string[] = [
  ModelNameEnum.SalesInvoice,
  ModelNameEnum.PurchaseInvoice,
  ModelNameEnum.SalesOrder,
  ModelNameEnum.PurchaseOrder,
];

const INVOICES: string[] = [
  ModelNameEnum.SalesInvoice,
  ModelNameEnum.PurchaseInvoice,
];

/** What the tax rows are worked out from, as posting content names it. */
const DOCUMENT_FIELDS = [
  'currency',
  'discountAmount',
  'discountPercent',
  'discountAfterTax',
  'redeemLoyaltyPoints',
  'loyaltyProgram',
  'loyaltyPoints',
  'netTotal',
  'grandTotal',
];
const LINE_FIELDS = [
  'item',
  'quantity',
  'amount',
  'tax',
  'itemDiscountAmount',
  'itemDiscountPercent',
];
const TAX_FIELDS = ['account', 'rate', 'amount'];

const rowsOf = (v: unknown): Row[] => (Array.isArray(v) ? (v as Row[]) : []);
const text = (v: unknown) => (v === null || v === undefined ? '' : String(v));

/** Equal in `fields`; one content recorded before a field has isn't asked. */
const sameFields = (signed: Row, live: Row, fields: string[]) =>
  fields.every(
    (f) => signed[f] === undefined || text(signed[f]) === text(live[f])
  );
const sameRows = (signed: Row[], live: Row[], fields: string[]) =>
  signed.length === live.length &&
  signed.every((row, i) => sameFields(row, live[i], fields));

/** Whether `live` has the tax working `signed` was signed with. */
function sameTaxWorking(signed: Row, live: Row): boolean {
  return (
    sameFields(signed, live, DOCUMENT_FIELDS) &&
    sameRows(rowsOf(signed.items), rowsOf(live.items), LINE_FIELDS) &&
    sameRows(rowsOf(signed.taxes), rowsOf(live.taxes), TAX_FIELDS)
  );
}

/** The accounts the signed lines tax at more than one rate. */
async function mixedAccounts(fyo: Fyo, signed: Row): Promise<Set<string>> {
  const templates = [
    ...new Set(
      rowsOf(signed.items)
        .map((l) => text(l.tax))
        .filter(Boolean)
    ),
  ];
  const mixed = new Set<string>();
  if (templates.length < 2) return mixed;
  const details = (await fyo.db.getAllRaw(ModelNameEnum.TaxDetail, {
    fields: ['account', 'rate'],
    filters: { parent: ['in', templates] },
  })) as { account: string; rate: unknown }[];
  const first = new Map<string, number>();
  for (const { account, rate } of details) {
    const known = first.get(account);
    if (known === undefined) first.set(account, Number(rate));
    else if (known !== Number(rate)) mixed.add(account);
  }
  return mixed;
}

/** One per signed tax row, in its order. */
export async function approvalTaxRates(
  fyo: Fyo,
  approval: {
    schemaName: string;
    name: string;
    action: ApprovalAction;
    snapshot?: Row | null;
  },
  /** Issues 273, 288: in a batch, its returns, asked for only when needed. */
  planned?: () => Promise<Invoice[]>
): Promise<ApprovalTaxRate[] | null> {
  const { schemaName, name, action } = approval;
  if (!TAXED.includes(schemaName) || isVietnamCompany(fyo)) return null;
  const signed = documentContentOf(approval.snapshot ?? {}) ?? {};
  const taxes = rowsOf(signed.taxes);
  const mixed = await mixedAccounts(fyo, signed);
  if (!taxes.some((row) => mixed.has(text(row.account)))) return null;

  if (await fyo.db.exists(schemaName, name)) {
    const doc = await loadProjected(
      fyo,
      schemaName,
      name,
      'name',
      await planned?.()
    );
    const live = documentContentOf(approvalContent(doc, action)) ?? {};
    if (sameTaxWorking(signed, live))
      return (await readTaxRows(doc)).map(({ account, rate, rates }) => ({
        account,
        rate,
        rates,
      }));
  }
  return taxes.map((row) => ({
    account: text(row.account),
    rate: mixed.has(text(row.account)) ? null : Number(row.rate ?? 0),
    rates: null,
  }));
}

/**
 * Issue 133: what the signed discount after tax does to the signed tax, read
 * as the rates are: from the live document, only while it has the figures
 * that were signed. Else nothing, and the page shows the discount as entered.
 */
async function approvalAfterTaxDiscount(
  fyo: Fyo,
  approval: Parameters<typeof approvalTaxRates>[1],
  planned?: Parameters<typeof approvalTaxRates>[2]
): Promise<{ afterTaxDiscount?: AfterTaxDiscount }> {
  const { schemaName, name, action } = approval;
  if (!INVOICES.includes(schemaName)) return {};
  const signed = documentContentOf(approval.snapshot ?? {}) ?? {};
  if (!signed.discountAfterTax) return {};
  if (!(await fyo.db.exists(schemaName, name))) return {};
  const others = await planned?.();
  const doc = await loadProjected(fyo, schemaName, name, 'name', others);
  const live = documentContentOf(approvalContent(doc, action)) ?? {};
  return sameTaxWorking(signed, live) ? await afterTaxDiscountField(doc) : {};
}

/**
 * `{ taxRates }` for an answer, nothing when the signed rates are right; and
 * `{ afterTaxDiscount }` with a discount after tax.
 */
export async function withTaxRates(
  fyo: Fyo,
  approval: Parameters<typeof approvalTaxRates>[1],
  planned?: Parameters<typeof approvalTaxRates>[2]
): Promise<{
  taxRates?: ApprovalTaxRate[];
  afterTaxDiscount?: AfterTaxDiscount;
}> {
  const taxRates = await approvalTaxRates(fyo, approval, planned);
  return {
    ...(taxRates ? { taxRates } : {}),
    ...(await approvalAfterTaxDiscount(fyo, approval, planned)),
  };
}
