/**
 * Issue 261: a line whose tax is for the other side, on a sale, a purchase, an
 * order or a quote (sides: taxSide.ts). In Vietnam and Singapore a bill whose
 * VAT posts to the output account, or a sale's to the input account, makes the
 * return wrong and nothing says so, so saving, asking for approval and
 * approving all refuse it. Until issue 261 only the packs' own names were
 * read (core2 r179, r183): a company's own template went through.
 *
 * Never refused:
 * - a template whose side isn't known (reverse charge, 0%, every other
 *   country), but for one that puts the VAT on imports on a supplier's debt
 *   (issue 403, importVat.ts);
 * - a credit or debit note's line on the tax its item has on the invoice
 *   returned: a note mirrors its invoice, also one posted by an old version;
 * - a posted document (the callers check that): it can be paid, returned and
 *   cancelled as before.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import {
  InvoiceTaxError,
  isVietnamCompany,
} from 'models/baseModels/Invoice/vietnamInvoice';
import { companyTodaySync } from 'models/companyTimeZone';
import { ModelNameEnum } from 'models/types';
import { isSingaporeCompany, sgGstCodesFor } from 'regional/sg';
import {
  INPUT_VAT_ACCOUNT,
  OUTPUT_VAT_ACCOUNT,
  FIXED_ASSET_VAT_ACCOUNT,
  fixedAssetVatTemplateName,
  parseVatTemplateName,
  vatTemplateName,
} from 'regional/vn';
import { whoCannotDeductOn } from 'models/vatMethod';
import { toCalendarDate } from 'utils/dates';
import { counterpartOf, onFixedAsset, templatesFor } from './counterpartTax';
import {
  ImportVatEffect,
  importVatEffectOf,
  importVatWay,
  IMPORT_VAT_ON_SUPPLIER,
  onSupplierWords,
} from './importVat';
import {
  returnedTaxes,
  sideInName,
  TaxSide,
  taxSideOf,
  wrongAccountOf,
} from './taxSide';

/**
 * What is wrong, for the words of a page:
 * - pack: Vietnam's own templates (VAT-10-OUT on a bill);
 * - code: a Singapore GST code;
 * - ownVat, ownGst: a company's own template, by the account it posts to;
 * - order: a line of an order or a quote;
 * - importVat: Vietnam's 33312 on what a supplier is owed (issue 403,
 *   importVat.ts). It is no side: the way out is no tax on the line.
 */
export type WrongSideKind =
  | 'pack'
  | 'code'
  | 'ownVat'
  | 'ownGst'
  | 'order'
  | 'importVat';

export interface WrongSide {
  kind: WrongSideKind;
  /** The document's side. */
  side: TaxSide;
  /** 1-based. */
  line: number;
  item: string;
  tax: string;
  /** An own template's: the other side's account it posts to. */
  account: string | null;
  /** The one template that stands for it on this side; null if not one. */
  takes: string | null;
  /** This side's templates, to choose from when `takes` is null. */
  fits: string[];
  /** A bill in Vietnam may be a customer's own invoice for a return. */
  customerReturn: boolean;
  /** 'importVat' only: how that VAT is booked instead, … */
  way?: string;
  /** … whether the tax adds it to what is owed, or takes it off, … */
  effect?: ImportVatEffect;
  /** … and that the company can't deduct VAT on the document's day. */
  noDeduction?: boolean;
  sentence: string;
}

/** The code each refusal is told apart by. */
export const wrongSideCode = ({ kind }: Pick<WrongSide, 'kind'>): string =>
  kind === 'importVat' ? IMPORT_VAT_ON_SUPPLIER : 'VAT_TEMPLATE_WRONG_SIDE';

/** On a bill's refusal, Vietnam only (finance-architect, issue 261). */
export const CUSTOMER_RETURN_WORDS =
  "If this is a customer's own invoice for goods they returned, don't record it as a bill. Record a credit note against the sale. If Pacioli issued that sale's e-invoice, ask your accountant first: the credit note would issue another one.";

/** What to use instead, in a sentence: one template, or the choice. */
export const takesWords = ({
  takes,
  fits,
  side,
}: Pick<WrongSide, 'takes' | 'fits' | 'side'>): string =>
  takes ??
  (fits.length
    ? `one of ${fits.join(', ')}`
    : `a tax template for ${side === 'sales' ? 'sales' : 'purchases'}`);

/** 'importVat': the bill has the price alone. */
export const takeItOff = ({ line }: Pick<WrongSide, 'line'>): string =>
  `Take the tax off line ${line}.`;

/** Saving a line on the other side's tax. */
export class TaxSideError extends InvoiceTaxError {
  wrong: WrongSide;
  /** The line's tax, `items[0].tax`. */
  field: string;
  constructor(wrong: WrongSide, more = '') {
    super(
      wrongSideCode(wrong),
      [
        wrong.sentence,
        more,
        ...(wrong.way ? [takeItOff(wrong), wrong.way] : []),
        ...(wrong.customerReturn ? [CUSTOMER_RETURN_WORDS] : []),
      ]
        .filter(Boolean)
        .join(' ')
    );
    this.name = 'TaxSideError';
    this.wrong = wrong;
    this.field = `items[${wrong.line - 1}].tax`;
  }
}

const ORDERS: string[] = [
  ModelNameEnum.SalesOrder,
  ModelNameEnum.PurchaseOrder,
  ModelNameEnum.SalesQuote,
];

const NAMES: Record<string, string> = {
  [ModelNameEnum.SalesOrder]: 'sales order',
  [ModelNameEnum.PurchaseOrder]: 'purchase order',
  [ModelNameEnum.SalesQuote]: 'quote',
};

/**
 * The first line on the other side's tax, or null. `only`: the lines to look
 * at (an amendment looks at the ones it sets).
 */
export async function wrongSideOf(
  doc: Doc,
  only: (row: Doc) => boolean = () => true
): Promise<WrongSide | null> {
  return (await wrongSidesOf(doc, only, 1))[0] ?? null;
}

/** Every such line, in order; at most `most`. */
export async function wrongSidesOf(
  doc: Doc,
  only: (row: Doc) => boolean = () => true,
  most = Infinity
): Promise<WrongSide[]> {
  const { fyo } = doc;
  const found: WrongSide[] = [];
  if (!isVietnamCompany(fyo) && !isSingaporeCompany(fyo)) return found;
  const side: TaxSide = doc.schemaName.startsWith('Purchase')
    ? 'purchase'
    : 'sales';
  const mirrors = await returnedTaxes(doc);
  // Issue 403: on no side, so asked before the side is.
  const imports = new Map<string, WrongSide | null>();
  const importVat = async (tax: string) => {
    if (side !== 'purchase' || !isVietnamCompany(fyo)) return null;
    let found = imports.get(tax);
    if (found === undefined) {
      found = await importVatOn(doc, tax);
      imports.set(tax, found);
    }
    return found;
  };
  // Once a template: each walks its accounts' tree.
  const sides = new Map<string, TaxSide | null>();
  for (const [i, row] of ((doc.items ?? []) as Doc[]).entries()) {
    const tax = typeof row.tax === 'string' ? row.tax : '';
    if (!tax || !only(row)) continue;
    const imported = await importVat(tax);
    if (imported) {
      if (mirrors(row)) continue;
      found.push({
        ...imported,
        line: i + 1,
        item: String(row.item ?? ''),
        sentence: `Line ${i + 1}'s tax, ${tax}, ${imported.sentence}`,
      });
      if (found.length >= most) break;
      continue;
    }
    if (!sides.has(tax)) sides.set(tax, await taxSideOf(fyo, tax));
    const taxSide = sides.get(tax);
    if (!taxSide || taxSide === side || mirrors(row)) continue;
    found.push(
      await describe(
        fyo,
        doc,
        side,
        i + 1,
        String(row.item ?? ''),
        tax,
        row.account
      )
    );
    if (found.length >= most) break;
  }
  return found;
}

/** Issue 403: what is said of each line on this template. */
async function importVatOn(doc: Doc, tax: string): Promise<WrongSide | null> {
  const effect = await importVatEffectOf(doc.fyo, tax);
  if (!effect) return null;
  const day =
    toCalendarDate(doc.date as Date | string) ?? companyTodaySync(doc.fyo);
  return {
    kind: 'importVat',
    effect,
    noDeduction: !!(await whoCannotDeductOn(doc.fyo, day)),
    side: 'purchase',
    line: 0,
    item: '',
    tax,
    account: null,
    takes: null,
    fits: [],
    customerReturn: false,
    way: await importVatWay(doc.fyo, day),
    sentence: onSupplierWords(effect),
  };
}

async function describe(
  fyo: Fyo,
  doc: Doc,
  side: TaxSide,
  line: number,
  item: string,
  tax: string,
  /** The line's account. */
  lineAccount: unknown
): Promise<WrongSide> {
  const vietnam = isVietnamCompany(fyo);
  const named = sideInName(fyo, tax) !== null;
  const order = ORDERS.includes(doc.schemaName);
  const parsed = vietnam ? parseVatTemplateName(tax) : null;
  // Pacioli's own only: the returns read those (issues 289 and 291).
  const fits =
    named && !vietnam
      ? [...sgGstCodesFor(side)]
      : (
          await templatesFor(
            fyo,
            side,
            side === 'purchase' && (await onFixedAsset(fyo, lineAccount))
          )
        ).fits.filter((n) => sideInName(fyo, n));
  let takes: string | null = null;
  if (parsed) {
    // A fixed asset's own, where the company has it (issue 291).
    const asset = fixedAssetVatTemplateName(parsed.category);
    takes = fits.includes(asset)
      ? asset
      : vatTemplateName(parsed.category, side === 'sales' ? 'OUT' : 'IN');
  }
  if (!parsed && !named) {
    const found = await counterpartOf(fyo, tax, {
      side,
      date: toCalendarDate(doc.date as Date | string) ?? '',
      party: doc.party as string | undefined,
      currency: doc.currency as string | undefined,
      account: lineAccount as string | undefined,
    });
    takes = 'tax' in found ? found.tax : null;
  }
  const account = named ? null : await wrongAccountOf(fyo, tax, side);
  const other = side === 'sales' ? 'purchases' : 'sales';
  const use = takesWords({ takes, fits, side });
  const base = {
    side,
    line,
    item,
    tax,
    account,
    takes,
    fits,
    customerReturn: vietnam && side === 'purchase' && !order,
  };
  if (order)
    return {
      ...base,
      kind: 'order',
      sentence: `Line ${line}'s tax, ${tax}, is for ${other}, and this is a ${
        NAMES[doc.schemaName]
      }. Use ${use}.`,
    };
  if (!named) {
    const kindOfTax = vietnam ? 'VAT' : 'GST';
    const then = !vietnam
      ? 'be wrong'
      : side === 'sales'
      ? 'leave this sale out'
      : 'leave this VAT out of [24]';
    return {
      ...base,
      kind: vietnam ? 'ownVat' : 'ownGst',
      sentence: `Line ${line}'s tax, ${tax}, posts to ${String(
        account
      )}, the ${kindOfTax} on ${other}. The ${kindOfTax} return would then ${then}. Use ${use}.`,
    };
  }
  if (!parsed)
    return {
      ...base,
      kind: 'code',
      sentence: `Line ${line}'s tax, ${tax}, is a code for ${other}. On a ${
        side === 'sales' ? 'sale' : 'purchase'
      }, use ${use}.`,
    };
  // Product/UX r179: KCT and KKKNT post no VAT, so no account.
  const noVat = parsed.category === 'KCT' || parsed.category === 'KKKNT';
  const [template, vat, number, kind] =
    side === 'sales'
      ? [
          'purchase',
          'input',
          parsed.fixedAssets ? FIXED_ASSET_VAT_ACCOUNT : INPUT_VAT_ACCOUNT,
          'sales',
        ]
      : ['sales', 'output', OUTPUT_VAT_ACCOUNT, 'purchase'];
  return {
    ...base,
    kind: 'pack',
    sentence: `Line ${line}'s tax is ${tax}, the ${template} template${
      noVat ? '' : ` (${vat} VAT, ${number})`
    }. A ${kind} invoice takes ${use}.`,
  };
}

/** An order's or a quote's save, confirm or amendment. */
export async function assertTaxSides(
  doc: Doc,
  only?: (row: Doc) => boolean,
  /** The line was given no tax, so it took its item's. */
  isItems: (line: number) => boolean = () => false
): Promise<void> {
  const wrong = await wrongSideOf(doc, only);
  if (!wrong) return;
  throw new TaxSideError(
    wrong,
    `${
      isItems(wrong.line)
        ? `No tax was given for the line, so it took ${wrong.item}'s. `
        : ''
    }Nothing was saved.`
  );
}
