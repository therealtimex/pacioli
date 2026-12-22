/**
 * Pacioli (issue 256): the tax of an invoice line drafted from a receipt or a
 * shipment, for goods both bought and sold. An item has one tax template; in
 * Vietnam and Singapore a template is for sales or for purchases, so one of
 * the two invoices finds the other side's.
 *
 * The rule, per line:
 * 1. A tax stated for the line is used.
 * 2. The item's tax isn't known to be the other side's: nothing is done.
 * 3. It is the other side's. Start from the order line's tax if it has one,
 *    else from the item's. The order's tax for the right side is used as it
 *    is; else the one template of the right side with the same kind and the
 *    same rate. None or several: refused, with what fits. Never a guess.
 *
 * Side and kind come from the packs' reserved names only (regional/vn.ts,
 * regional/sg.ts). A template of any other name has neither, so it is never
 * chosen, never counted as a match, and never refused here.
 *
 * Invoice.validate still refuses a wrong-side tax on every save, behind this.
 */
import type { Fyo } from 'fyo';
import { ValidationError } from 'fyo/utils/errors';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { sgGstRegistered } from 'models/baseModels/Invoice/singaporeInvoice';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { organizationTypeOn } from 'models/organizationType';
import { ModelNameEnum } from 'models/types';
import {
  isSingaporeCompany,
  SG_CHARGING_CODES,
  SG_GST_KINDS,
  SgGstCode,
  sgGstCodeSide,
} from 'regional/sg';
import { parseVatTemplateName, VAT_CATEGORIES_OF_GOODS } from 'regional/vn';
import { HOUSEHOLD_VAT_CUT } from 'regional/vnHouseholdTax';
import { toCalendarDate } from 'utils/dates';

export type TaxSide = 'sales' | 'purchase';

/** Why no template was chosen for a line. */
export type NoCounterpart =
  | 'STATED_OTHER_SIDE'
  | 'ORDER_SIDE_UNKNOWN'
  | 'KIND_OF_DEAL'
  | 'PARTY_ABROAD'
  | 'VAT_NOT_DEDUCTED'
  | 'CUT_DATE_UNKNOWN'
  | 'NOT_REGISTERED'
  | 'SUPPLIER_NOT_REGISTERED'
  | 'NONE_FITS'
  | 'SEVERAL_FIT';

/** What the rule needs to know of the invoice. */
export interface CounterpartContext {
  side: TaxSide;
  /** The invoice's date, YYYY-MM-DD. */
  date: string;
  /**
   * The shipment's date, for a sale drafted from one: it decides Vietnam's
   * 8% cut when that had ended by the invoice's date (issue 258).
   */
  shipmentDate?: string;
  party?: string | null;
  /** Left out, the party's. */
  currency?: string | null;
  /**
   * Whether a Vietnamese micro-enterprise deducts VAT on a day, from its tax
   * group (agent-tools/micro.ts). Left out, it isn't known, so nothing is
   * chosen for one.
   */
  microDeductsVat?: (date: string) => Promise<boolean>;
}

export interface StatedLineTax {
  /** The invoice's line, from 1. */
  line: number;
  /**
   * A template, or null for none. The caller refuses null for an item with a
   * default (agent-tools lineTaxIssue): the line's formula would put the
   * default back on a later save.
   */
  tax: string | null;
}

export interface ChosenTax {
  line: number;
  /**
   * The line's row name, set by the caller once saved: a line sent again is
   * another row, so what is said of this one no longer applies.
   */
  row: string;
  item: string;
  itemTax: string;
  tax: string;
  /**
   * order: the order line's own tax. counterpart: the item's tax's
   * counterpart. orderCounterpart: the order line's tax's.
   */
  from: 'counterpart' | 'order' | 'orderCounterpart';
  order?: string;
  orderTax?: string;
}

export interface LineTaxNeeded {
  line: number;
  item: string;
  itemTax: string | null;
  /** The tax stated for the line, when that is what is refused. */
  statedTax?: string;
  orderTax?: string;
  reason: NoCounterpart;
  why: string;
  /** The pack's templates for this side. */
  fits: string[];
  /** Templates whose side Pacioli doesn't know. */
  sideUnknown: string[];
}

const sideWord = (side: TaxSide) => (side === 'sales' ? 'sales' : 'purchases');

/** Every line of a draft that needs a tax stated; nothing was saved. */
export class LineTaxNeededError extends ValidationError {
  code: 'VAT_TEMPLATE_WRONG_SIDE' | 'SG_GST_CODE_OTHER_SIDE';
  lines: LineTaxNeeded[];
  constructor(
    code: LineTaxNeededError['code'],
    side: TaxSide,
    lines: LineTaxNeeded[]
  ) {
    const { fits, sideUnknown } = lines[0];
    const each = lines.map((l) =>
      l.statedTax
        ? `Line ${l.line}, ${l.item}: ${l.why}.`
        : `Line ${l.line}, ${l.item}: its tax is ${String(l.itemTax)}, for ${
            side === 'sales' ? 'purchases' : 'sales'
          }, and Pacioli can't tell which template for ${sideWord(
            side
          )} is right: ${l.why}.`
    );
    super(
      [
        ...each,
        fits.length
          ? `Templates for ${sideWord(side)}: ${fits.join(', ')}.`
          : `There is no template for ${sideWord(side)}.`,
        ...(sideUnknown.length
          ? [`Side not known: ${sideUnknown.join(', ')}.`]
          : []),
        'Nothing was saved.',
        `${
          side === 'purchase'
            ? "Look at the supplier's invoice, or ask which tax it shows"
            : 'Check which tax this sale takes'
        }, then call again with lineTaxes: [${lines
          .map((l) => `{ line: ${l.line}, tax: "…" }`)
          .join(', ')}].`,
      ].join(' ')
    );
    this.name = 'LineTaxNeededError';
    this.code = code;
    this.lines = lines;
  }
}

/** The side a template's reserved name says, in this company; else null. */
export function taxSideOf(fyo: Fyo, tax: unknown): TaxSide | null {
  if (typeof tax !== 'string' || !tax) return null;
  if (isVietnamCompany(fyo)) {
    const parsed = parseVatTemplateName(tax);
    return parsed && (parsed.side === 'OUT' ? 'sales' : 'purchase');
  }
  return isSingaporeCompany(fyo) ? sgGstCodeSide(tax) : null;
}

/** The kind a template shares with the other side's; null if it has none. */
function kindOf(fyo: Fyo, tax: string): string | null {
  if (isVietnamCompany(fyo)) {
    const category = parseVatTemplateName(tax)?.category;
    return category && VAT_CATEGORIES_OF_GOODS.includes(category)
      ? category
      : null;
  }
  for (const [kind, codes] of Object.entries(SG_GST_KINDS))
    if ([...codes.sales, ...codes.purchase].includes(tax as SgGstCode))
      return kind;
  return null;
}

/**
 * Whether the 8% cut applies, and the day that decides: the invoice's own
 * date (for a bill, the supplier's); if the cut had ended by then, a sale's
 * shipment. Until issue 258 is merged this stands in for its vatCutFor
 * (models/regionalModels/vn/vatCut.ts), with the same answers.
 */
function cutFor(ctx: CounterpartContext) {
  const { from, through } = HOUSEHOLD_VAT_CUT;
  const on = (day: string, of: 'invoice' | 'shipment') => ({
    day,
    of,
    from,
    through,
    inForce: day >= from && day <= through,
  });
  return ctx.side === 'sales' && ctx.shipmentDate && ctx.date > through
    ? on(ctx.shipmentDate, 'shipment')
    : on(ctx.date, 'invoice');
}

/** Why the 8% template isn't Pacioli's to choose here, or null. */
function outsideCut(
  fyo: Fyo,
  tax: string,
  ctx: CounterpartContext
): string | null {
  if (!isVietnamCompany(fyo) || parseVatTemplateName(tax)?.category !== '8')
    return null;
  const { day, of, from, through, inForce } = cutFor(ctx);
  return inForce
    ? null
    : `Pacioli knows the 8% cut only for ${from} to ${through}, and the ${of} is dated ${day}`;
}

/** Why the other party may be abroad, so the tax may differ; else null. */
async function partyAbroad(
  fyo: Fyo,
  ctx: CounterpartContext
): Promise<string | null> {
  const who = ctx.side === 'sales' ? 'customer' : 'supplier';
  const so =
    ctx.side === 'sales'
      ? 'so the sale may be an export'
      : "so its invoice may carry no tax of this country's";
  let currency = ctx.currency;
  if (ctx.party) {
    const row = (
      await fyo.db.getAllRaw(ModelNameEnum.Party, {
        fields: ['*'],
        filters: { name: ctx.party },
      })
    )[0] as Record<string, unknown> | undefined;
    currency ??= row?.currency as string | null | undefined;
    if (row?.foreignContractor)
      return `the ${who} is marked as a foreign contractor, ${so}`;
    if (row?.address) {
      // Both are names from the same list of countries.
      const country = await fyo.getValue(
        ModelNameEnum.Address,
        row.address as string,
        'country'
      );
      const home = fyo.singles.AccountingSettings?.country;
      if (country && home && country !== home)
        return `the ${who}'s address is in ${String(country)}, ${so}`;
    }
  }
  const own = fyo.singles.SystemSettings?.currency;
  return currency && own && currency !== own
    ? `the invoice is in ${currency}, so the ${who} may be abroad`
    : null;
}

/** Whether this company isn't known to deduct its input VAT on the day. */
async function vatNotDeducted(
  fyo: Fyo,
  ctx: CounterpartContext
): Promise<boolean> {
  const type = await organizationTypeOn(fyo, ctx.date);
  if (type === 'household' || type === 'landlord') return true;
  return type === 'micro' && !(await ctx.microDeductsVat?.(ctx.date));
}

/** A template's rates, in order: what "the same rate" compares. */
async function ratesOf(fyo: Fyo, tax: string): Promise<string> {
  const rows = (await fyo.db.getAllRaw('TaxDetail', {
    fields: ['rate'],
    filters: { parent: tax },
    orderBy: 'idx',
    order: 'asc',
  })) as { rate: unknown }[];
  return JSON.stringify(rows.map((r) => Number(r.rate ?? 0)));
}

/** The templates of a side, and those whose side isn't known. */
async function templatesFor(fyo: Fyo, side: TaxSide) {
  const names = (
    (await fyo.db.getAllRaw(ModelNameEnum.Tax, {
      fields: ['name'],
      orderBy: 'name',
      order: 'asc',
    })) as { name: string }[]
  ).map((r) => r.name);
  const charges =
    !isSingaporeCompany(fyo) || (await sgGstRegistered(fyo))
      ? () => true
      : (n: string) => !SG_CHARGING_CODES.includes(n as SgGstCode);
  return {
    fits: names.filter((n) => taxSideOf(fyo, n) === side && charges(n)),
    sideUnknown: names.filter((n) => taxSideOf(fyo, n) === null),
  };
}

/** Why a kind doesn't carry to the other side. */
function kindOfDeal(fyo: Fyo, tax: string): string {
  const category = isVietnamCompany(fyo)
    ? parseVatTemplateName(tax)?.category
    : undefined;
  if (category === '5' || category === 'KCT')
    return '5% and not-subject goods can change kind with the seller and the buyer: farm produce is not subject from the grower, not declared between companies, and 5% to others (VAT Law Art. 5(1), 9(2)(d))';
  if (category === '0')
    return '0% depends on the sale being an export, not on the goods';
  return `${tax} depends on the deal, not only on the goods`;
}

export type Counterpart =
  | { tax: string }
  | { reason: NoCounterpart; why: string };

/**
 * The one template of `ctx.side` that stands for `tax`, a template of the
 * other side; or why there isn't one.
 */
export async function counterpartOf(
  fyo: Fyo,
  tax: string,
  ctx: CounterpartContext
): Promise<Counterpart> {
  const no = (reason: NoCounterpart, why: string) => ({ reason, why });
  const kind = kindOf(fyo, tax);
  if (!kind) return no('KIND_OF_DEAL', kindOfDeal(fyo, tax));
  if (
    isSingaporeCompany(fyo) &&
    kind === 'standard' &&
    !(await sgGstRegistered(fyo))
  )
    return no(
      'NOT_REGISTERED',
      'this company has no GST registration number in Settings'
    );
  if (isVietnamCompany(fyo) && (await vatNotDeducted(fyo, ctx)))
    return no('VAT_NOT_DEDUCTED', "this company isn't known to deduct VAT");
  const abroad = await partyAbroad(fyo, ctx);
  if (abroad) return no('PARTY_ABROAD', abroad);
  const ended = outsideCut(fyo, tax, ctx);
  if (ended) return no('CUT_DATE_UNKNOWN', ended);
  if (
    isSingaporeCompany(fyo) &&
    ctx.side === 'purchase' &&
    !(await supplierGstNumber(fyo, ctx.party))
  )
    return no(
      'SUPPLIER_NOT_REGISTERED',
      `the supplier has no GST registration number on file (NR if it isn't registered; if it is, ${
        kind === 'standard' ? 'TX' : 'EP'
      })`
    );

  const rates = await ratesOf(fyo, tax);
  const matches: string[] = [];
  for (const name of (await templatesFor(fyo, ctx.side)).fits)
    if (kindOf(fyo, name) === kind && (await ratesOf(fyo, name)) === rates)
      matches.push(name);
  if (matches.length === 1) return { tax: matches[0] };
  return matches.length
    ? no('SEVERAL_FIT', `${matches.join(' and ')} fit alike`)
    : no('NONE_FITS', 'none has the same rate and kind');
}

async function supplierGstNumber(fyo: Fyo, party?: string | null) {
  if (!party) return false;
  const taxId = await fyo.getValue(ModelNameEnum.Party, party, 'taxId');
  return typeof taxId === 'string' && taxId.trim() !== '';
}

/** The tax of the order line a line fulfils; '' when it has none. */
async function orderTaxOf(
  fyo: Fyo,
  invoice: Invoice,
  orderItem: unknown
): Promise<string> {
  if (typeof orderItem !== 'string' || !orderItem) return '';
  const [row] = (await fyo.db.getAllRaw(
    invoice.isSales ? 'SalesOrderItem' : 'PurchaseOrderItem',
    { fields: ['tax'], filters: { name: orderItem } }
  )) as { tax?: string | null }[];
  return row?.tax ?? '';
}

/**
 * Sets each line's tax by the rule above, on an invoice not saved yet, and
 * returns what Pacioli chose (never what was stated). Refused, naming every
 * line that needs a tax, as one LineTaxNeededError.
 */
export async function chooseLineTaxes(
  invoice: Invoice,
  stated: readonly StatedLineTax[],
  more: Pick<CounterpartContext, 'microDeductsVat' | 'shipmentDate'> = {}
): Promise<ChosenTax[]> {
  const { fyo } = invoice;
  const ctx: CounterpartContext = {
    side: invoice.isSales ? 'sales' : 'purchase',
    date: toCalendarDate(invoice.date as Date | string) ?? '',
    party: invoice.party,
    currency: invoice.currency,
    ...more,
  };
  const otherSide = (tax: string) => {
    const side = taxSideOf(fyo, tax);
    return side !== null && side !== ctx.side;
  };
  const chosen: ChosenTax[] = [];
  const needed: Omit<LineTaxNeeded, 'fits' | 'sideUnknown'>[] = [];

  for (const [i, row] of (invoice.items ?? []).entries()) {
    const line = i + 1;
    const item = String(row.item ?? '');
    const itemTax = typeof row.tax === 'string' ? row.tax : '';

    const given = stated.find((s) => s.line === line);
    if (given) {
      if (given.tax && otherSide(given.tax))
        needed.push({
          line,
          item,
          itemTax: itemTax || null,
          statedTax: given.tax,
          reason: 'STATED_OTHER_SIDE',
          why: `${given.tax} is for ${
            ctx.side === 'sales' ? 'purchases' : 'sales'
          }, and this is a ${ctx.side === 'sales' ? 'sale' : 'purchase'}`,
        });
      else await row.set('tax', given.tax ?? '');
      continue;
    }

    if (!otherSide(itemTax)) continue;

    const orderTax = await orderTaxOf(fyo, invoice, row.orderItem);
    const ordered = orderTax
      ? { orderTax, order: String(invoice.order ?? '') }
      : {};
    const refuse = (reason: NoCounterpart, why: string) =>
      needed.push({
        line,
        item,
        itemTax,
        ...(orderTax ? { orderTax } : {}),
        reason,
        why: orderTax ? `on the order it is ${orderTax}, and ${why}` : why,
      });
    const use = async (tax: string, from: ChosenTax['from']) => {
      await row.set('tax', tax);
      chosen.push({
        line,
        row: '',
        item,
        itemTax,
        tax,
        from,
        ...ordered,
      });
    };

    if (orderTax && taxSideOf(fyo, orderTax) === null) {
      refuse(
        'ORDER_SIDE_UNKNOWN',
        "Pacioli doesn't know whether that is for sales or for purchases"
      );
      continue;
    }
    if (orderTax && !otherSide(orderTax)) {
      const ended = outsideCut(fyo, orderTax, ctx);
      if (ended) refuse('CUT_DATE_UNKNOWN', ended);
      else await use(orderTax, 'order');
      continue;
    }
    const found = await counterpartOf(fyo, orderTax || itemTax, ctx);
    if ('tax' in found)
      await use(found.tax, orderTax ? 'orderCounterpart' : 'counterpart');
    else refuse(found.reason, found.why);
  }

  if (needed.length) {
    const lists = await templatesFor(fyo, ctx.side);
    throw new LineTaxNeededError(
      isSingaporeCompany(fyo)
        ? 'SG_GST_CODE_OTHER_SIDE'
        : 'VAT_TEMPLATE_WRONG_SIDE',
      ctx.side,
      needed.map((n) => ({ ...n, ...lists }))
    );
  }
  return chosen;
}
