/**
 * Pacioli (issues 256 and 261): the tax of an invoice line drafted from a
 * receipt or a shipment. The order's line has the tax agreed; the item has
 * one tax template, and in Vietnam and Singapore a template is for sales or
 * for purchases, so one of the two invoices finds the other side's.
 *
 * The rule, per line:
 * 1. A tax stated for the line is used.
 * 2. The order line's tax, unless it is known to be the other side's; said
 *    when the item's is another. Not one this company can't use on this
 *    document: an 8% that had ended by the day that decides, a GST charge
 *    with no registration. Then the item's, and why.
 * 3. The order's is the other side's: the one template of this side with the
 *    same kind and rate; else the item's, and why.
 * 4. No order, or no tax on its line: the item's; if that is the other
 *    side's, the one template of this side like it.
 * Where neither has a tax for this side: refused, with what fits. Never a
 * guess, and never an invoice without a tax because none was found.
 *
 * Sides are taxSide.ts's. Kinds come from the packs' reserved names only
 * (regional/vn.ts, regional/sg.ts): a company's own template is never chosen
 * as a match, nor counted as one.
 *
 * Invoice.validate still refuses a wrong-side tax on every save, behind this.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { sgGstRegistered } from 'models/baseModels/Invoice/singaporeInvoice';
import { cannotDeductVatOn } from 'models/baseModels/Invoice/vatInCost';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import type { StatedLineTax } from 'models/baseModels/Tax/lineTaxes';
import { sideInName, TaxSide, taxSideOf } from 'models/baseModels/Tax/taxSide';
import { organizationTypeOn } from 'models/organizationType';
import {
  shipmentDays,
  vatCutDay,
  vatCutSpans,
  vatInvoiceDate,
  vatRateDay,
} from 'models/regionalModels/vn/vatCut';
import { ModelNameEnum } from 'models/types';
import {
  isSingaporeCompany,
  SG_CHARGING_CODES,
  SG_GST_KINDS,
  SgGstCode,
} from 'regional/sg';
import {
  FIXED_ASSET_VAT_ACCOUNT,
  FIXED_ASSET_VAT_CATEGORIES,
  fixedAssetVatTemplateName,
  isFixedAssetCode,
  parseVatTemplateName,
  VAT_CATEGORIES_OF_GOODS,
} from 'regional/vn';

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
  /**
   * The day a bill's goods were received, on an order at 8%: the supplier's
   * own rule goes by the delivery, so 8% stays the proposal for goods that
   * came while it applied (issue 261). Issue 258's rule for the bill itself,
   * its own date, is unchanged: its warning still comes.
   */
  receivedOn?: string | null;
  /** How many of a bill's units had come by the end of a day, of how many. */
  receivedBy?: { of: number; units: (day: string) => number };
  party?: string | null;
  /** The line's account: a fixed asset's takes 1332's template (issue 291). */
  account?: string | null;
  /** Left out, the party's. */
  currency?: string | null;
  /**
   * Whether a Vietnamese micro-enterprise deducts VAT on a day, from its tax
   * group (agent-tools/micro.ts). Left out, it isn't known, so nothing is
   * chosen for one.
   */
  microDeductsVat?: (date: string) => Promise<boolean>;
}

export interface ChosenTax {
  line: number;
  /**
   * The line's row name, set by the caller once saved: a line sent again is
   * another row, so what is said of this one no longer applies.
   */
  row: string;
  item: string;
  /** The item's tax; '' when it has none. */
  itemTax: string;
  tax: string;
  from: ChosenFrom;
  order?: string;
  orderTax?: string;
  /** itemCutEnded, itemCutOutside: the days that say so. */
  cut?: OutsideCut;
}

/** Why an 8% isn't Pacioli's to choose: its days (YYYY-MM-DD). */
export interface OutsideCut {
  /** The last day of the cut that had ended; none before the first known. */
  through?: string;
  /** The day that decides. */
  day: string;
  /** A bill's: the day all its goods had been received. */
  received?: string;
  /** And how many of them by `through`, when only some. */
  early?: number;
  units?: number;
}

/**
 * Where a chosen tax came from.
 * - counterpart: the match of the item's, which is the other side's.
 * - order: the order line's; the item's is the other side's.
 * - orderDiffers: the order line's; the item's is another.
 * - orderOnly: the order line's; the item has none.
 * - orderCounterpart: the match of the order line's.
 * - itemCutEnded, itemCutOutside, itemOrderNoGst, itemOrderOther,
 *   itemOrderNone: the item's. The order's is an 8% that had ended or isn't
 *   known on that day, a GST charge this company can't make, the other
 *   side's with no match; or it has none.
 */
export const CHOSEN_FROM = [
  'counterpart',
  'order',
  'orderDiffers',
  'orderOnly',
  'orderCounterpart',
  'itemCutEnded',
  'itemCutOutside',
  'itemOrderNoGst',
  'itemOrderOther',
  'itemOrderNone',
] as const;
export type ChosenFrom = typeof CHOSEN_FROM[number];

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
        : `Line ${l.line}, ${l.item}: ${
            l.itemTax
              ? `its tax is ${l.itemTax}, for ${
                  side === 'sales' ? 'purchases' : 'sales'
                }`
              : 'the item has no tax'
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
 * Why the 8% template isn't Pacioli's to choose here, or null. The day that
 * decides is issue 258's rule (vatCutFor); an extension the owner recorded
 * counts.
 */
async function outsideCut(
  fyo: Fyo,
  tax: string | null,
  ctx: CounterpartContext
): Promise<{ why: string; cut: OutsideCut } | null> {
  if (!isVietnamCompany(fyo) || !tax) return null;
  if (parseVatTemplateName(tax)?.category !== '8') return null;
  const spans = await vatCutSpans(fyo);
  const { day, of, inForce, ended, through } = vatRateDay(spans, {
    side: ctx.side,
    invoiceDate: ctx.date,
    shipmentDate: ctx.shipmentDate,
  });
  if (inForce) return null;
  const received = ctx.side === 'purchase' && ended ? ctx.receivedOn : null;
  if (received && vatCutDay(spans, received).inForce) return null;
  const known = spans.map((x) => `${x.from} to ${x.through}`).join(' and ');
  // Goods that came on both sides of the day: one line has one tax.
  const early = received ? ctx.receivedBy?.units(through) ?? 0 : 0;
  const part = early
    ? ` (${early} of ${String(
        ctx.receivedBy?.of
      )} by ${through}: bill those apart, at ${tax})`
    : '';
  const why = `Pacioli knows the 8% cut only for ${known}, and the ${of} is dated ${day}${
    received ? `, for goods received by ${received}${part}` : ''
  }`;
  return {
    why,
    cut: {
      ...(ended ? { through } : {}),
      day,
      ...(received ? { received } : {}),
      ...(early ? { early, units: ctx.receivedBy?.of } : {}),
    },
  };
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

/**
 * Whether this company isn't known to deduct its input VAT on the day.
 *
 * Issue 287: known not to deduct is enough for a bill. It keeps the VAT the
 * supplier printed, and posts it to the goods' cost (Invoice/vatInCost.ts).
 */
async function vatNotDeducted(
  fyo: Fyo,
  ctx: CounterpartContext
): Promise<boolean> {
  if (ctx.side === 'purchase' && (await cannotDeductVatOn(fyo, ctx.date)))
    return false;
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
export async function templatesFor(
  fyo: Fyo,
  side: TaxSide,
  /** The line is booked to a fixed asset: 1332's templates fit it too. */
  fixedAssets = false
) {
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
  const sides = new Map<string, TaxSide | null>();
  for (const name of names) sides.set(name, await taxSideOf(fyo, name));
  const assets = fixedAssets ? await fixedAssetTemplates(fyo) : null;
  return {
    fits: names.filter(
      (n) =>
        sides.get(n) === side &&
        charges(n) &&
        (!isFixedAssetTemplate(fyo, n) || !!assets?.has(n))
    ),
    sideUnknown: names.filter((n) => sides.get(n) === null),
  };
}

/** Issue 291: the name of Pacioli's template for input VAT on 1332. */
const isFixedAssetTemplate = (fyo: Fyo, tax: string): boolean =>
  isVietnamCompany(fyo) && !!parseVatTemplateName(tax)?.fixedAssets;

/**
 * Issue 291 (core-dev): the company's templates of those names in the shape
 * the name says: one row on 1332 at its rate, no payment account. One made in
 * another shape, before the names were Pacioli's, is never proposed.
 */
export async function fixedAssetTemplates(fyo: Fyo): Promise<Set<string>> {
  const on =
    isVietnamCompany(fyo) &&
    (await getAccountByCode(fyo, FIXED_ASSET_VAT_ACCOUNT));
  if (!on) return new Set();
  const rows = (await fyo.db.getAllRaw('TaxDetail', {
    fields: ['parent', 'account', 'payment_account', 'rate'],
    filters: {
      parent: ['in', FIXED_ASSET_VAT_CATEGORIES.map(fixedAssetVatTemplateName)],
    },
  })) as {
    parent: string;
    account: string;
    payment_account?: string | null;
    rate: unknown;
  }[];
  return new Set(
    FIXED_ASSET_VAT_CATEGORIES.filter((category) => {
      const own = rows.filter(
        (r) => r.parent === fixedAssetVatTemplateName(category)
      );
      return (
        own.length === 1 &&
        own[0].account === on.name &&
        !own[0].payment_account &&
        Number(own[0].rate) === Number(category)
      );
    }).map(fixedAssetVatTemplateName)
  );
}

/**
 * Whether a purchase line is booked to a fixed asset: an account numbered so
 * (regional/vn.ts FIXED_ASSET_ACCOUNTS), or under one, as a company's own
 * sub-account may have no number, or only a code of its own (issue 381). It decides only what is
 * proposed, so it doesn't ask the root type, as the rule for what a line may
 * name does (agent-tools/lineAccount.ts).
 */
export async function onFixedAsset(
  fyo: Fyo,
  account: unknown
): Promise<boolean> {
  if (!isVietnamCompany(fyo) || typeof account !== 'string' || !account)
    return false;
  const seen = new Set<string>();
  let at: unknown = account;
  while (typeof at === 'string' && at && !seen.has(at)) {
    seen.add(at);
    const [number, parent] = await Promise.all([
      fyo.getValue(ModelNameEnum.Account, at, 'accountNumber'),
      fyo.getValue(ModelNameEnum.Account, at, 'parentAccount'),
    ]);
    if (isFixedAssetCode(number)) return true;
    // A number says what it is; a code of the company's own, XE-01, doesn't.
    if (/^\d/.test(String(number ?? ''))) return false;
    at = parent;
  }
  return false;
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
  const rates = await ratesOf(fyo, tax);
  const alike: string[] = [];
  // A sale finds none of them: they are for purchases.
  const asset = await onFixedAsset(fyo, ctx.account);
  for (const name of (await templatesFor(fyo, ctx.side, asset)).fits)
    if (kindOf(fyo, name) && (await ratesOf(fyo, name)) === rates)
      alike.push(name);
  // A company's own template has a rate and no kind: the kind of the pack's
  // template at that rate.
  const own = sideInName(fyo, tax) === null;
  const kind = own ? alike[0] && kindOf(fyo, alike[0]) : kindOf(fyo, tax);
  if (!kind)
    return own
      ? no('NONE_FITS', "none of Pacioli's own has the same rate")
      : no('KIND_OF_DEAL', kindOfDeal(fyo, tax));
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
  const ended = await outsideCut(fyo, own ? alike[0] : tax, ctx);
  if (ended) return no('CUT_DATE_UNKNOWN', ended.why);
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

  const sameKind = alike.filter((name) => kindOf(fyo, name) === kind);
  // A fixed asset's own template, where the company has added it.
  const own1332 = sameKind.filter((name) => isFixedAssetTemplate(fyo, name));
  const matches = own1332.length ? own1332 : sameKind;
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

/** The tax of the order line a line fulfils: '' for none, null for no line. */
async function orderTaxOf(
  fyo: Fyo,
  invoice: Invoice,
  orderItem: unknown
): Promise<string | null> {
  if (typeof orderItem !== 'string' || !orderItem) return null;
  const [row] = (await fyo.db.getAllRaw(
    invoice.isSales ? 'SalesOrderItem' : 'PurchaseOrderItem',
    { fields: ['tax'], filters: { name: orderItem } }
  )) as { tax?: string | null }[];
  return row ? row.tax ?? '' : null;
}

/** The tax an item puts on an invoice's line: its own, else its group's. */
export async function itemTaxOf(fyo: Fyo, item: unknown): Promise<string> {
  if (typeof item !== 'string' || !item) return '';
  const own = await fyo.getValue(ModelNameEnum.Item, item, 'tax');
  if (own) return String(own);
  const group = await fyo.getValue(ModelNameEnum.Item, item, 'itemGroup');
  return group
    ? String((await fyo.getValue('ItemGroup', String(group), 'tax')) ?? '')
    : '';
}

export interface ChooseOptions
  extends Pick<CounterpartContext, 'microDeductsVat' | 'shipmentDate'> {
  /**
   * The invoice is drafted from the order itself, its lines on the order's
   * taxes: taking those is no choice to speak of. An 8% sale after the cut
   * is refused by its own check (issue 258), so it keeps the order's here;
   * so does a bill for goods with no receipt, whose day isn't known.
   */
  fromOrder?: boolean;
  /** Issue 258: when a sale's goods or service were delivered, if stated. */
  deliveredOn?: string;
}

/**
 * Sets each line's tax by the rule above, on an invoice not saved yet, and
 * returns what Pacioli chose (never what was stated). Refused, naming every
 * line that needs a tax, as one LineTaxNeededError.
 */
export async function chooseLineTaxes(
  invoice: Invoice,
  stated: readonly StatedLineTax[],
  { fromOrder, deliveredOn, ...more }: ChooseOptions = {}
): Promise<ChosenTax[]> {
  const { fyo } = invoice;
  const ctx: CounterpartContext = {
    side: invoice.isSales ? 'sales' : 'purchase',
    // Issue 340: a bill's is the date on the supplier's invoice, if given.
    date: vatInvoiceDate(invoice),
    party: invoice.party,
    currency: invoice.currency,
    ...more,
  };
  const otherSide = async (tax: string) => {
    const side = await taxSideOf(fyo, tax);
    return side !== null && side !== ctx.side;
  };
  const noGst = async (tax: string) =>
    isSingaporeCompany(fyo) &&
    SG_CHARGING_CODES.includes(tax as SgGstCode) &&
    !(await sgGstRegistered(fyo));
  /** The context with the day a line's goods moved, where 8% turns on it. */
  const withMovedOn = async (row: Doc): Promise<CounterpartContext> => {
    if (!isVietnamCompany(fyo)) return ctx;
    const { last, leftBy } = await shipmentDays(
      fyo,
      invoice,
      row,
      deliveredOn ?? undefined
    );
    const receivedBy = { of: Number(row.quantity ?? 0), units: leftBy };
    return ctx.side === 'purchase'
      ? { ...ctx, receivedOn: last, receivedBy }
      : { ...ctx, shipmentDate: ctx.shipmentDate ?? last ?? deliveredOn };
  };
  const chosen: ChosenTax[] = [];
  const needed: Omit<LineTaxNeeded, 'fits' | 'sideUnknown'>[] = [];

  for (const [i, row] of (invoice.items ?? []).entries()) {
    const line = i + 1;
    const item = String(row.item ?? '');
    const itemTax = fromOrder
      ? await itemTaxOf(fyo, item)
      : typeof row.tax === 'string'
      ? row.tax
      : '';

    const given = stated.find((s) => s.line === line);
    if (given) {
      if (given.tax && (await otherSide(given.tax)))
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
      else if (given.tax === null && invoice.customerTaxExempt)
        await invoice.leaveUntaxed(row);
      else await row.set('tax', given.tax ?? '');
      continue;
    }

    const orderTax = await orderTaxOf(fyo, invoice, row.orderItem);
    const itemOther = await otherSide(itemTax);
    // No order's line, or the two agree on a tax for this side.
    if (!itemOther && (orderTax === null || orderTax === itemTax)) continue;
    // A sale's own match turns on that day too, without a tax on the order.
    const at = {
      ...(orderTax || ctx.side === 'sales' ? await withMovedOn(row) : ctx),
      account: row.account,
    };

    const refuse = (reason: NoCounterpart, why: string) =>
      needed.push({
        line,
        item,
        itemTax: itemTax || null,
        ...(orderTax ? { orderTax } : {}),
        reason,
        why: orderTax ? `on the order it is ${orderTax}, and ${why}` : why,
      });
    const use = async (tax: string, from: ChosenFrom, cut?: OutsideCut) => {
      await row.set('tax', tax);
      chosen.push({
        line,
        row: '',
        item,
        itemTax,
        tax,
        from,
        ...(orderTax === null ? {} : { order: String(invoice.order ?? '') }),
        ...(orderTax ? { orderTax } : {}),
        ...(cut ? { cut } : {}),
      });
    };
    /** The item's tax can be used: it has one, for this side or not known. */
    const itemFits = Boolean(itemTax) && !itemOther;

    if (!orderTax) {
      if (itemFits) {
        await use(itemTax, 'itemOrderNone');
        continue;
      }
      const found = await counterpartOf(fyo, itemTax, at);
      if ('tax' in found) await use(found.tax, 'counterpart');
      else refuse(found.reason, found.why);
      continue;
    }

    if (await otherSide(orderTax)) {
      const found = await counterpartOf(fyo, orderTax, at);
      if ('tax' in found) {
        // From goods, the item's own is there already: nothing to say. A row
        // drafted from the order still has the order's: changed, and said.
        if (fromOrder || found.tax !== itemTax)
          await use(found.tax, 'orderCounterpart');
      } else if (itemFits) await use(itemTax, 'itemOrderOther');
      else refuse(found.reason, found.why);
      continue;
    }

    if (itemOther && (await taxSideOf(fyo, orderTax)) === null) {
      // Agreed for this very line, and not known to be wrong (a reverse
      // charge, the VAT on imports): the bill from the order keeps it.
      if (fromOrder) continue;
      refuse(
        'ORDER_SIDE_UNKNOWN',
        "Pacioli doesn't know whether that is for sales or for purchases"
      );
      continue;
    }
    // Drafted from the order: a sale's own check refuses it (issue 258), and
    // a bill for goods with no receipt has no day to go by.
    const keeps = fromOrder && (ctx.side === 'sales' || !at.receivedOn);
    const ended = keeps ? null : await outsideCut(fyo, orderTax, at);
    if (ended) {
      if (itemFits)
        await use(
          itemTax,
          ended.cut.through ? 'itemCutEnded' : 'itemCutOutside',
          ended.cut
        );
      else refuse('CUT_DATE_UNKNOWN', ended.why);
      continue;
    }
    if (itemFits && (await noGst(orderTax))) {
      await use(itemTax, 'itemOrderNoGst');
      continue;
    }
    if (fromOrder) continue;
    await use(
      orderTax,
      itemOther ? 'order' : itemTax ? 'orderDiffers' : 'orderOnly'
    );
  }

  if (needed.length) {
    const lists = await templatesFor(fyo, ctx.side);
    const assets = await templatesFor(fyo, ctx.side, true);
    const forAssets = new Set<number>();
    for (const { line } of ctx.side === 'purchase' ? needed : [])
      if (await onFixedAsset(fyo, invoice.items?.[line - 1]?.account))
        forAssets.add(line);
    throw new LineTaxNeededError(
      isSingaporeCompany(fyo)
        ? 'SG_GST_CODE_OTHER_SIDE'
        : 'VAT_TEMPLATE_WRONG_SIDE',
      ctx.side,
      needed.map((n) => ({
        ...n,
        ...(forAssets.has(n.line) ? assets : lists),
      }))
    );
  }
  return chosen;
}

/** The choices with their rows' names, which a row has once it is saved. */
export const withRows = (chosen: ChosenTax[], invoice: Invoice): ChosenTax[] =>
  chosen.map((c) => ({
    ...c,
    row: String(invoice.items?.[c.line - 1]?.name ?? ''),
  }));
