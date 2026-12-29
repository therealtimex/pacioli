/**
 * Pacioli (Spike 04 / WP1.4): Bảng kê hóa đơn bán ra / mua vào, the VAT
 * lists of sales and purchase invoices for a period.
 *
 * One row per submitted, uncancelled invoice dated in the period and per VAT
 * category on it (`10`, `8`, `5`, `0`, `KCT`, `KKKNT`; items without a VAT
 * template are category `none`). Credit and debit notes (returns) count
 * negative.
 *
 * The figures come from the ledger. For each invoice, `vat` is its movement
 * on the VAT accounts of the side (sales: credit − debit on the `-OUT`
 * templates' account, 33311; purchases: debit − credit on the `-IN` one,
 * 1331) and `net` is its movement on the party account less `vat`. So the
 * totals equal the ledger exactly. A purchase's VAT is also read from the
 * chart's other input VAT accounts (1332, fixed assets) and from the tax rows
 * that hold it until payment, such as on 1388 (issue 291): it counts on the
 * bill's own date, and its payment moves nothing. There are two exceptions.
 * A sale's line on a company's own template for purchases keeps its VAT here,
 * under the template's name, though it was posted to 1331 (issue 289); the
 * return leaves that line out and names it. And loyalty points redeemed on a
 * sale are a way of paying (agent r190; kept by #122 until the
 * accountant answers H-122-3): their value as posted is added back, so the
 * sale's net is its full amount. On such a sale the list's net is AR − VAT
 * plus the points' value, which is why it no longer reconciles to 131
 * alone.
 *
 * Upstream's tax summary has one row per tax account, so an invoice with 10%
 * and 8% items posts one 33311 amount. That amount is split by category
 * from the items (base and tax per category, rounded), and any rounding
 * difference left goes to the category with the largest amount, so the
 * categories still add up to the ledger. An invoice-level discount (the net
 * left beyond rounding) is first spread over the categories by base.
 *
 * Issue 287: a purchase whose VAT was posted to its cost, as the company
 * couldn't deduct it, posts nothing to 1331. It keeps its place here with the
 * VAT its tax rows hold (the supplier's own), marked `vatInCost`, and `net`
 * is the rest of its total. `vatInCost` of the result adds those up: the VAT
 * less it is what 1331 moved by.
 */
import { outputVatAccounts } from 'models/baseModels/Tax/outputVatAccounts';
import { fromBooks, inBooks } from 'models/baseModels/Invoice/bookRate';
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { foreignBaseAmounts } from 'models/baseModels/Invoice/foreignInvoice';
import { heldTaxMovesOf } from 'models/baseModels/Invoice/heldTax';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { vatInCostOf } from 'models/baseModels/Invoice/vatInCost';
import {
  IMPORT_VAT_ACCOUNT,
  TaxSide,
  accountSideOf,
  isUnderCode,
  taxSideOf,
} from 'models/baseModels/Tax/taxSide';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import {
  OwnSalesCategory,
  ownSalesCategories,
} from 'models/regionalModels/vn/ownSalesTax';
import {
  DocumentVnd,
  MissingVnd,
  refKey,
  vndFiguresFor,
  toVnd,
} from 'models/regionalModels/vn/vndFigures';

export class VatVndMissingError extends ValidationError {
  constructor(public documents: MissingVnd[]) {
    super(
      `The VAT return needs each document's amount in VND. These ${
        documents.length
      } documents have no VND rate: ${documents
        .slice(0, 50)
        .map((d) => `${d.referenceType} ${d.referenceName} (${d.currency})`)
        .join(
          ', '
        )}. Record each rate with set_vnd_rates, then open the return again.`
    );
  }
}

import {
  INPUT_VAT_ACCOUNT,
  OUTPUT_VAT_ACCOUNT,
  parseVatTemplateName,
  VAT_CATEGORIES,
} from 'regional/vn';
import { getCurrencyMinorUnit, roundHalfAwayFromZero } from 'utils/currency';
import { isCalendarDateString } from 'utils/dates';
import { quantityText } from 'models/inventory/quantities';
import { taxNotPaidOf } from './taxNotPaid';

export type VatListKind = 'sales' | 'purchase';

export interface VatListInput {
  /**
   * By the rules before issues 289 and 291, to show what a period's return
   * was in earlier versions.
   */
  asBefore?: boolean;
  fromDate: string;
  toDate: string;
  kind: VatListKind;
  /** Internal: the books view for reconciliation. */
  books?: boolean;
  /** Internal: only these invoices. */
  only?: Set<string>;
  /**
   * For the lists: whether a tax on this account can be VAT though the list
   * doesn't read it, such as one without a number in a file from Frappe Books,
   * or 01 below 33311 for sales.
   * It is then named in `unread`, and isn't part of the amount before tax. The
   * return names such invoices by its own codes.
   */
  mayBeVat?: (account: string) => Promise<boolean>;
}

export interface VatListRow {
  invoice: string;
  /** Posting date, `YYYY-MM-DD`. */
  date: string;
  invoiceSeries: string | null;
  invoiceNumber: string | null;
  /** The date on the invoice (the supplier's, for a purchase). */
  invoiceDate: string | null;
  party: string;
  taxId: string | null;
  isReturn: boolean;
  /**
   * VAT category: 10, 8, 5, 0, KCT, KKKNT, or none. The template's name for a
   * company's own template whose category isn't clear.
   */
  rate: string;
  /** Issue 289: the company's own template, when `rate` was read from it. */
  ownTemplate?: string;
  net: string;
  vat: string;
  /**
   * Spike 04 r2 addendum: when the stated VAT at this rate has a foreign
   * basis, that basis as printed on the invoice. Absent otherwise.
   */
  foreignBasis?: VatForeignBasis;
  /** Issue 287: the VAT is in the purchase's cost, not on 1331. */
  vatInCost?: true;
}

export interface VatForeignBasis {
  currency: string;
  /** The net at this rate in `currency`. */
  foreignNet: string;
  /** Company currency per unit of `currency`. */
  exchangeRate: string;
}

/** `contractorVat`: only in `changes` (issue 298, withoutBills). */
export type RecountedWhy =
  | 'ownTemplate'
  | 'contractorVat'
  | 'inputVat'
  | 'reverseCharge'
  | 'notPaid'
  | 'mixedSale';

/** A sale's lines in the return, per rate, by the rule before issue 299 and now. */
export interface SplitAnew {
  invoice: string;
  lines: {
    rate: string;
    netBefore: string;
    vatBefore: string;
    net: string;
    vat: string;
  }[];
}

export interface SelfOwedVat {
  invoice: string;
  vat: string;
  credited: string;
  /** A line of it owes more than it deducts (half of it in the cost). */
  partly?: true;
  /** Its part of the list's `selfPaid`. */
  newlyCounted?: string;
  /** What it also holds until payment and doesn't owe itself, by account. */
  heldElse?: Record<string, string>;
}

export interface Recounted {
  invoice: string;
  why: RecountedWhy;
  /** A sale whose VAT was held until the customer paid (issue 296). */
  held?: true;
}

export interface OtherInputVat {
  invoice: string;
  account: string;
  vat: string;
  held?: true;
}

export interface UnreadTax {
  invoice: string;
  account: string;
  vat: string;
  /** The company can't deduct this bill's VAT: it belongs in the cost. */
  vatInCost?: true;
}

export interface VatListTotal {
  rate: string;
  invoices: number;
  net: string;
  vat: string;
}

export interface VatListResult {
  kind: VatListKind;
  fromDate: string;
  toDate: string;
  currency: string;
  /** The VAT account(s) the `vat` column is read from. */
  vatAccounts: string[];
  vndFrom?: { asEntered: number; converted: number; documents: DocumentVnd[] };
  /**
   * Issue 291: the input VAT in `rows` that isn't on the account of Pacioli's
   * own templates, by invoice and account; `held` until the bill is paid.
   */
  otherInputVat?: OtherInputVat[];
  /** Issues 289, 291: the invoices the rules before them counted otherwise. */
  recounted?: Recounted[];
  /**
   * Issue 299: the sales whose lines in the return had another value or VAT
   * until then, such as one beside a line with a charge that isn't VAT.
   */
  splitAnew?: SplitAnew[];
  /**
   * Of `otherInputVat`, what the company owes itself on 33311 (a reverse
   * charge): deductible only once it is declared and paid.
   */
  selfPaid?: string;
  /**
   * Issue 297: the bills with VAT the company owes itself (a row below zero
   * on 33311), how much of it is in their VAT, and what those rows put on
   * 33311, in the books' currency.
   */
  selfOwed?: SelfOwedVat[];
  /**
   * Issue 298: of a bill's VAT here, what stands against 33312: VAT on
   * imports, the company's own whoever the supplier is. Not what is in the
   * cost, nor, `asBefore`, on an account that list doesn't read.
   */
  importVat?: { invoice: string; vat: string }[];
  /**
   * Issue 423 (taxNotPaid.ts): bills with tax that the supplier isn't paid, on
   * an account that isn't for VAT by its number. `net`: how much higher that
   * makes their amount before tax than versions before it had it.
   */
  notPaid?: { invoice: string; net: string }[];
  /** Of it, what can be VAT the company owes itself, and is in their VAT. */
  mayOwe?: { invoice: string; account: string; vat: string }[];
  /** `mayBeVat`: tax on accounts that `vat` isn't read from. */
  unread?: UnreadTax[];
  rows: VatListRow[];
  /** Per category, in the order 10, 8, 5, 0, KCT, KKKNT, none. */
  byRate: VatListTotal[];
  total: { invoices: number; net: string; vat: string };
  /** Issue 287: of `total`, the purchases with their VAT in the cost. */
  vatInCost?: { invoices: number; net: string; vat: string };
}

const CATEGORY_ORDER = [...VAT_CATEGORIES, 'none'] as string[];

interface InvoiceRecord {
  name: string;
  date: string;
  /** The posting date, `YYYY-MM-DD`. */
  day: string;
  party: string;
  account: string;
  returnAgainst?: string | null;
  exchangeRate?: number | null;
  invoiceSeries?: string | null;
  invoiceNumber?: string | null;
  invoiceDate?: string | null;
  vatPostedTo?: string | null;
}

interface Part {
  rate: string;
  ownTemplate?: string;
  /** A sale's line whose tax template posts to an input VAT account. */
  onInputVat?: true;
  template?: string;
  base: Money;
  tax: Money;
  foreignBasis?: VatForeignBasis;
}

export async function getVatInvoiceList(
  fyo: Fyo,
  input: VatListInput
): Promise<VatListResult> {
  const { fromDate, toDate, kind } = input;
  if (!isCalendarDateString(fromDate) || !isCalendarDateString(toDate)) {
    throw new ValidationError(
      `fromDate and toDate must be YYYY-MM-DD (got ${String(
        fromDate
      )}, ${String(toDate)}).`
    );
  }

  if (kind !== 'sales' && kind !== 'purchase') {
    throw new ValidationError(`kind must be sales or purchase.`);
  }

  const sales = kind === 'sales';
  const schemaName = sales
    ? ModelNameEnum.SalesInvoice
    : ModelNameEnum.PurchaseInvoice;
  const side = sales ? 'OUT' : 'IN';
  const books = (fyo.singles.SystemSettings?.currency as string) || '';
  const inVnd =
    fyo.singles.SystemSettings?.countryCode === 'vn' &&
    books !== 'VND' &&
    !input.books;
  const currency = inVnd ? 'VND' : books;
  const decimals = getCurrencyMinorUnit(currency)?.decimals ?? 2;
  const round = (m: Money) => roundHalfAwayFromZero(m, decimals);
  const out = (m: Money) => m.round(decimals);
  const zero = () => fyo.pesa(0);

  // The VAT accounts of this side: those of its VAT templates, else the
  // TT133 default (33311 or 1331).
  const templates = (
    (await fyo.db.getAllRaw(ModelNameEnum.Tax, { fields: ['name'] })) as {
      name: string;
    }[]
  ).filter((t) => {
    const parsed = parseVatTemplateName(t.name);
    // 1332 is read apart, with what is held (issue 291).
    return parsed?.side === side && !parsed.fixedAssets;
  });
  const details = (await fyo.db.getAllRaw(ModelNameEnum.TaxDetail, {
    fields: ['parent', 'account'],
  })) as { parent: string; account: string }[];
  const vatAccounts = new Set(
    details
      .filter((d) => templates.some((t) => t.name === d.parent))
      .map((d) => d.account)
  );
  if (!vatAccounts.size) {
    const fallback = await getAccountByCode(
      fyo,
      sales ? OUTPUT_VAT_ACCOUNT : INPUT_VAT_ACCOUNT
    );
    if (fallback) {
      vatAccounts.add(fallback.name);
    }
  }

  // And the accounts below 33311, such as 33311-01 (issue 427).
  if (sales) {
    const out = await getAccountByCode(fyo, OUTPUT_VAT_ACCOUNT);
    if (out && vatAccounts.has(out.name))
      for (const account of await outputVatAccounts(fyo, out.name))
        vatAccounts.add(account);
  }

  const hasVnFields = fyo.schemaMap[schemaName]?.fields.some(
    (f) => f.fieldname === 'invoiceSeries'
  );
  const invoices = (
    (await fyo.db.getAllRaw(schemaName, {
      fields: [
        'name',
        'date',
        'party',
        'account',
        'returnAgainst',
        'exchangeRate',
        ...(sales ? [] : ['vatPostedTo']),
        ...(hasVnFields
          ? ['invoiceSeries', 'invoiceNumber', 'invoiceDate']
          : []),
      ],
      filters: { submitted: true, cancelled: false },
    })) as unknown as InvoiceRecord[]
  )
    .map((r) => ({ ...r, day: calendarDateString(r.date) ?? '' }))
    .filter(
      (r) =>
        r.day >= fromDate &&
        r.day <= toDate &&
        (!input.only || input.only.has(r.name))
    )
    .sort((a, b) =>
      a.day === b.day ? (a.name < b.name ? -1 : 1) : a.day < b.day ? -1 : 1
    );

  const vnd = inVnd
    ? await vndFiguresFor(
        fyo,
        invoices.map((r) => ({
          referenceType: schemaName,
          referenceName: r.name,
        }))
      )
    : null;
  if (vnd?.missing.length) throw new VatVndMissingError(vnd.missing);

  const now = !input.asBefore;
  const ownCategory =
    sales && now ? ownSalesCategories(fyo, vatAccounts) : undefined;
  const recounted: Recounted[] = [];
  const splitAnew: SplitAnew[] = [];
  const wrongSide = new Map<string, boolean>();
  const onInputVat =
    sales && now
      ? async (tax: string) => {
          const known = wrongSide.get(tax);
          if (known !== undefined) return known;
          const is = (await taxSideOf(fyo, tax)) === 'purchase';
          wrongSide.set(tax, is);
          return is;
        }
      : undefined;
  const otherVatOf =
    sales || !(now || invoices.some((r) => r.vatPostedTo === 'Cost'))
      ? null
      : await inputVatOf(fyo, vatAccounts);
  const notPaidOf =
    sales || !now || !isVietnamCompany(fyo) ? null : taxNotPaidOf(fyo);
  const notPaid: { invoice: string; net: string }[] = [];
  const mayOwe: { invoice: string; account: string; vat: string }[] = [];
  const importVatOf = sales ? null : importVatIn(fyo, vatAccounts, now);
  const heldVatOf =
    sales && now
      ? await heldOutputVatOf(fyo, vatAccounts, (a) =>
          Promise.resolve(vatAccounts.has(a))
        )
      : null;
  // The same, for one that the list doesn't read, such as 01 below 33311.
  const { mayBeVat } = input;
  const heldElsewhereOf =
    sales && now && mayBeVat
      ? await heldOutputVatOf(
          fyo,
          vatAccounts,
          async (a) => !vatAccounts.has(a) && (await mayBeVat(a))
        )
      : null;
  const heldOn = new Set<string>();
  const otherInputVat: OtherInputVat[] = [];
  let selfPaid = zero();
  const selfOwed: SelfOwedVat[] = [];
  const importVat: { invoice: string; vat: string }[] = [];
  const unread: UnreadTax[] = [];
  const taxIds = new Map<string, string | null>();
  const result: VatListRow[] = [];
  const totals = new Map<
    string,
    { invoices: number; net: Money; vat: Money }
  >();
  const inCost = { invoices: 0, net: zero(), vat: zero() };

  for (const record of invoices) {
    // From the ledger: the party account and the VAT accounts.
    const ledger = (await fyo.db.getAllRaw(
      ModelNameEnum.AccountingLedgerEntry,
      {
        fields: ['account', 'debit', 'credit'],
        filters: {
          referenceType: schemaName,
          referenceName: record.name,
          reverted: false,
        },
      }
    )) as { account: string; debit: string; credit: string }[];
    const invoice = (await fyo.doc.getDoc(schemaName, record.name)) as Invoice;
    // agent r190 (#109, bookkeeper v0.4.8 S2): points redeemed on a sale
    // are a way of paying. Its points line (Dr the loyalty expense) takes
    // their value off the party's debit, so the value is added back: the
    // sale's net is its full amount, never less the points. (A discount
    // after tax is still spread over the rates: core-verify r1 §5.1.)
    // #122: in Vietnam the points stay a way of paying until the
    // accountant answers H-122-3 (lead's L-1 amended), so they are added
    // back whenever they took nothing off the VAT base: every Vietnam sale
    // today. Should they ever come off it, the net is AR − VAT, the base
    // the VAT was charged on. The posted discount below reads the invoice's
    // tax base too.
    const state = await invoice.loadTaxBase();
    const pointsPaid = state.lines.every((l) => l.loyaltyExTax.isZero());
    const pointsAccount =
      sales && invoice.redeemLoyaltyPoints && pointsPaid
        ? await loyaltyAccountAsPosted(fyo, invoice)
        : null;
    let pointsDebit = zero();
    let gross = zero();
    let vat = zero();
    for (const row of ledger) {
      // Sales: Dr party, Cr VAT. Purchases: Cr party, Dr VAT.
      const dr = fyo.pesa(row.debit ?? 0).sub(row.credit ?? 0);
      if (row.account === record.account) {
        gross = gross.add(sales ? dr : dr.neg());
      }

      if (pointsAccount && row.account === pointsAccount) {
        pointsDebit = pointsDebit.add(dr);
      }

      if (vatAccounts.has(row.account)) {
        vat = vat.add(sales ? dr.neg() : dr);
      }
    }

    if (pointsAccount) {
      gross = gross.add(
        await pointsValue(fyo, invoice, pointsAccount, pointsDebit)
      );
    }
    const figure = vnd?.documents.get(
      refKey({ referenceType: schemaName, referenceName: record.name })
    );
    if (figure) {
      gross = fyo
        .pesa(figure.byAccount[record.account] ?? 0)
        .mul(sales ? 1 : -1);
      vat = [...vatAccounts].reduce(
        (sum, account) =>
          sum.add(fyo.pesa(figure.byAccount[account] ?? 0).mul(sales ? -1 : 1)),
        zero()
      );
      if (pointsAccount)
        gross = gross.add(
          toVnd(
            fyo,
            await pointsValue(fyo, invoice, pointsAccount, pointsDebit),
            String(
              fromBooks(fyo.pesa(figure.rate), record.exchangeRate || 1).float
            )
          )
        );
    }
    // Issue 287: nothing went to 133, nor is held for it; the VAT is what the
    // bill's own rows say.
    const vatInCost = record.vatPostedTo === 'Cost';
    let inLines = new Set<number>();
    if (vatInCost) {
      inLines = (await vatInCostOf(invoice))?.rows ?? inLines;
      vat = ((invoice.taxes ?? []) as Doc[])
        .filter((_, i) => inLines.has(i))
        .reduce((sum, row) => {
          const amount = row.amount as Money;
          return sum.add(
            round(
              figure
                ? toVnd(fyo, amount, String(figure.rate))
                : inBooks(amount, record.exchangeRate || 1)
            )
          );
        }, zero());
    }
    // Issue 296: a sale's VAT held until it is paid is VAT of the sale.
    let held: true | undefined;
    let heldVat = zero();
    const readHere = new Set(vatAccounts);
    for (const { account, amount } of (await heldVatOf?.(
      invoice,
      record,
      ledger,
      figure
    )) ?? []) {
      vat = vat.add(amount);
      heldVat = heldVat.add(amount);
      heldOn.add(account);
      readHere.add(account);
      held = true;
    }
    // Issue 291: the bill's VAT on 1332, or held until it is paid; and the
    // VAT a reverse charge owes on it, which the supplier isn't paid.
    let owed = zero();
    let owedOn = new Set<string>();
    if (otherVatOf && (now || vatInCost)) {
      const other = await otherVatOf(invoice, record, ledger, figure);
      for (const { account, amount, held } of other.vat) {
        vat = vat.add(amount);
        readHere.add(account);
        // Issue 287: a row that stayed as before on a bill in the cost isn't
        // in [24], so it isn't named as VAT that is.
        if (!vatInCost)
          otherInputVat.push({
            invoice: record.name,
            account,
            vat: out(amount),
            ...(held ? { held } : {}),
          });
      }
      owed = other.owed;
      owedOn = other.owedOn;
      const more = other.vat.reduce((n, v) => n.add(v.amount), zero());
      const newly =
        !vatInCost && !more.isZero() && !other.onOutput.isZero()
          ? more.abs().lt(other.onOutput.abs())
            ? more
            : other.onOutput
          : zero();
      selfPaid = selfPaid.add(newly);
      // Issue 287: one in the cost isn't in [24], so nothing is deducted yet.
      if (
        !vatInCost &&
        other.deducted &&
        !vat.isZero() &&
        !other.onOutput.isZero()
      ) {
        const owes = round(other.onOutput.mul(quantityText(other.deducted)));
        const heldElse = other.vat
          .filter((v) => v.held)
          .map((v) => {
            const own = other.heldOwn.get(v.account) ?? 0;
            return [v.account, out(round(v.amount.mul(quantityText(1 - own))))];
          });
        selfOwed.push({
          invoice: record.name,
          vat: out(vat.abs().lt(owes.abs()) ? vat : owes),
          credited: String(other.credited.store),
          ...(newly.isZero() ? {} : { newlyCounted: out(newly) }),
          ...(other.deducted < 1 ? { partly: true as const } : {}),
          ...(heldElse.length
            ? {
                heldElse: Object.fromEntries(heldElse) as Record<
                  string,
                  string
                >,
              }
            : {}),
        });
      }
      // Issue 287: no earlier version posted, or showed, one that is in the cost.
      if (other.vat.length && !vatInCost)
        recounted.push({ invoice: record.name, why: 'inputVat' });
      if (!owed.isZero() && !vatInCost)
        recounted.push({ invoice: record.name, why: 'reverseCharge' });
    }
    if (importVatOf && !vatInCost && !vat.isZero()) {
      const own = round(
        await importVatOf(invoice, record, ledger, figure, vat)
      );
      if (!own.isZero())
        importVat.push({ invoice: record.name, vat: out(own) });
    }
    const unreadOf = async (owes = false) =>
      input.mayBeVat
        ? await unreadTaxesOf(
            fyo,
            invoice,
            record,
            ledger,
            figure,
            async (account) =>
              !readHere.has(account) &&
              !(owes && owedOn.has(account)) &&
              (await input.mayBeVat!(account)),
            owes,
            inLines
          )
        : new Map<string, Money>();
    const elsewhere = await unreadOf();
    // By its own number it is there already.
    for (const { account, amount } of (await heldElsewhereOf?.(
      invoice,
      record,
      ledger,
      figure
    )) ?? [])
      if (!(await mayBeVat!(account)))
        elsewhere.set(account, (elsewhere.get(account) ?? zero()).add(amount));
    for (const [account, amount] of elsewhere)
      unread.push({
        invoice: record.name,
        account,
        vat: out(amount),
        ...(vatInCost ? { vatInCost: true as const } : {}),
      });
    // What a bill's company owes itself of it, the supplier isn't paid.
    const owes =
      sales || !elsewhere.size
        ? new Map<string, Money>()
        : await unreadOf(true);
    const sumOf = (of: Map<string, Money>) =>
      [...of.values()].reduce((n, amount) => n.add(amount), zero());
    const [other, own] = [sumOf(elsewhere), sumOf(owes).neg()];
    let paid = own.abs().lt(other.abs()) ? other.sub(own) : zero();
    let back = zero();
    const apart = await notPaidOf?.(invoice, {
      isInput: (account) =>
        Promise.resolve(readHere.has(account)).then(
          (is) => is || otherVatOf!.isInput(account)
        ),
      isOwed: (account) => owedOn.has(account),
    });
    if (apart) {
      const part = (of: Map<string, Money>, shares: Map<string, number>) =>
        [...of].reduce(
          (n, [account, amount]) =>
            n.add(shareOf(amount, shares.get(account) ?? 0, round)),
          zero()
        );
      const below = await unreadTaxesOf(
        fyo,
        invoice,
        record,
        ledger,
        figure,
        (account) => Promise.resolve(apart.back.has(account)),
        true
      );
      paid = part(elsewhere, apart.paid);
      back = part(below, apart.back).neg();
      if (!back.isZero()) {
        notPaid.push({ invoice: record.name, net: out(back) });
        recounted.push({ invoice: record.name, why: 'notPaid' });
      }
      if (!vatInCost)
        for (const [account, amount] of below) {
          const may = shareOf(amount, apart.mayOwe.get(account) ?? 0, round);
          if (!may.isZero())
            mayOwe.push({
              invoice: record.name,
              account,
              vat: out(may.neg()),
            });
        }
    }
    const net = gross.sub(vat).add(owed).sub(paid).add(back);
    if (vatInCost) {
      inCost.invoices += 1;
      inCost.net = inCost.net.add(net);
      inCost.vat = inCost.vat.add(vat);
    }
    const parts = await categoryParts(
      fyo,
      invoice,
      record,
      figure?.rate,
      ownCategory,
      onInputVat,
      !now,
      sales && now ? vatAccounts : undefined,
      elsewhere,
      new Set([...owes.keys(), ...owedOn]),
      apart?.aside
    );
    // Issue 289 (verifier): a sale's line whose VAT went to 1331 keeps it
    // apart, so the sale's other lines are what they are. On Pacioli's own
    // purchase template it stays in the net, as the return says it is.
    if (parts.length > 1 && parts.some((p) => p.onInputVat))
      recounted.push({ invoice: record.name, why: 'mixedSale' });
    if (parts.some((p) => p.ownTemplate))
      recounted.push({
        invoice: record.name,
        why: 'ownTemplate',
        ...(held ? { held } : {}),
      });
    // Issue 133: without a tax row and without VAT in the books, no line has
    // any. What the lines would come to was spread over them as x and -x.
    const isUntaxed = !invoice.taxes?.length && vat.isZero();
    const splitOf = (of: Part[], net: Money, vat: Money) => {
      if (isUntaxed) for (const part of of) part.tax = zero();
      let apart = zero();
      for (const part of of) {
        if (!part.onInputVat) continue;
        if (part.rate === part.template) apart = apart.add(round(part.tax));
        else {
          part.base = part.base.add(part.tax);
          part.tax = zero();
        }
      }
      return allocate(of, net.sub(apart), vat.add(apart), round);
    };
    const split = splitOf(parts, net, vat);
    // Issue 299: what the rule before it gave. Pacioli's own templates alone
    // give the same by both.
    if (
      sales &&
      now &&
      parts.length > 1 &&
      ((invoice.items ?? []) as Doc[]).some(
        (i) => i.tax && !parseVatTemplateName(String(i.tax))
      )
    ) {
      // The VAT it holds too: what its payment moves.
      const heldWas = held
        ? (await heldVatOf!(invoice, record, ledger, figure, false)).reduce(
            (n, h) => n.add(h.amount),
            zero()
          )
        : heldVat;
      const more = heldWas.sub(heldVat);
      const lines = changedLines(
        splitOf(
          await categoryParts(
            fyo,
            invoice,
            record,
            figure?.rate,
            ownCategory,
            onInputVat,
            true
          ),
          net.sub(more),
          vat.add(more)
        ),
        split,
        out,
        zero
      );
      if (lines) splitAnew.push({ invoice: record.name, lines });
    }

    if (!taxIds.has(record.party)) {
      taxIds.set(
        record.party,
        ((await fyo.getValue(ModelNameEnum.Party, record.party, 'taxId')) as
          | string
          | null) || null
      );
    }

    const rates = new Set<string>();
    for (const part of split) {
      result.push({
        invoice: record.name,
        date: record.day,
        invoiceSeries: record.invoiceSeries || null,
        invoiceNumber: record.invoiceNumber || null,
        invoiceDate: calendarDateString(record.invoiceDate) ?? null,
        party: record.party,
        taxId: taxIds.get(record.party) ?? null,
        isReturn: Boolean(record.returnAgainst),
        rate: part.rate,
        ...(part.ownTemplate ? { ownTemplate: part.ownTemplate } : {}),
        net: out(part.base),
        vat: out(part.tax),
        ...(part.foreignBasis ? { foreignBasis: part.foreignBasis } : {}),
        ...(vatInCost ? { vatInCost: true as const } : {}),
      });
      const t = totals.get(part.rate) ?? {
        invoices: 0,
        net: zero(),
        vat: zero(),
      };
      // Pacioli's template and an own one at the same rate: one invoice.
      if (!rates.has(part.rate)) t.invoices += 1;
      rates.add(part.rate);
      t.net = t.net.add(part.base);
      t.vat = t.vat.add(part.tax);
      totals.set(part.rate, t);
    }
  }

  const order = (rate: string) => {
    const i = CATEGORY_ORDER.indexOf(rate);
    return i === -1 ? CATEGORY_ORDER.length : i;
  };
  const byRate = [...totals.entries()]
    .sort(([a], [b]) => order(a) - order(b) || (a < b ? -1 : 1))
    .map(([rate, t]) => ({
      rate,
      invoices: t.invoices,
      net: out(t.net),
      vat: out(t.vat),
    }));

  return {
    kind,
    fromDate,
    toDate,
    currency,
    vatAccounts: [
      ...new Set([
        ...vatAccounts,
        ...otherInputVat.map((o) => o.account),
        ...heldOn,
      ]),
    ].sort(),
    ...(otherInputVat.length ? { otherInputVat } : {}),
    ...(recounted.length ? { recounted } : {}),
    ...(splitAnew.length ? { splitAnew } : {}),
    ...(selfPaid.isZero() ? {} : { selfPaid: out(selfPaid) }),
    ...(selfOwed.length ? { selfOwed } : {}),
    ...(importVat.length ? { importVat } : {}),
    ...(notPaid.length ? { notPaid } : {}),
    ...(mayOwe.length ? { mayOwe } : {}),
    ...(unread.length ? { unread } : {}),
    ...(vnd
      ? {
          vndFrom: {
            asEntered: [...vnd.documents.values()].filter(
              (d) => d.basis === 'asEntered'
            ).length,
            converted: [...vnd.documents.values()].filter(
              (d) => d.basis !== 'asEntered'
            ).length,
            documents: [...vnd.documents.values()],
          },
        }
      : {}),
    rows: result,
    byRate,
    total: {
      invoices: invoices.length,
      net: out(
        [...totals.values()].reduce((a, t) => a.add(t.net), fyo.pesa(0))
      ),
      vat: out(
        [...totals.values()].reduce((a, t) => a.add(t.vat), fyo.pesa(0))
      ),
    },
    ...(inCost.invoices
      ? {
          vatInCost: {
            invoices: inCost.invoices,
            net: out(inCost.net),
            vat: out(inCost.vat),
          },
        }
      : {}),
  };
}

/** All of it, to the đồng, where nothing has to be divided. */
const shareOf = (amount: Money, part: number, round: (m: Money) => Money) =>
  part === 1 ? amount : round(amount.mul(quantityText(part)));

/** The return's lines of one sale, by two rules; null when they are the same. */
function changedLines(
  before: Part[],
  now: Part[],
  out: (m: Money) => string,
  zero: () => Money
): SplitAnew['lines'] | null {
  const sum = (parts: Part[], rate: string, key: 'base' | 'tax') =>
    out(
      parts
        .filter((p) => p.rate === rate)
        .reduce((n, p) => n.add(p[key]), zero())
    );
  const lines = (VAT_CATEGORIES as readonly string[])
    .filter((rate) => [...before, ...now].some((p) => p.rate === rate))
    .map((rate) => ({
      rate,
      netBefore: sum(before, rate, 'base'),
      vatBefore: sum(before, rate, 'tax'),
      net: sum(now, rate, 'base'),
      vat: sum(now, rate, 'tax'),
    }));
  return lines.some((l) => l.netBefore !== l.net || l.vatBefore !== l.vat)
    ? lines
    : null;
}

/** The templates with a row that holds its tax until payment. */
async function holdingTemplates(fyo: Fyo): Promise<Set<string>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.TaxDetail, {
    fields: ['parent', 'account', 'payment_account'],
  })) as { parent: string; account: string; payment_account?: string }[];
  return new Set(
    rows
      .filter((d) => d.payment_account && d.payment_account !== d.account)
      .map((d) => d.parent)
  );
}

type LedgerSides = { account: string; debit: string; credit: string }[];

/** Debit less credit by account. */
function movementOf(fyo: Fyo, ledger: LedgerSides): Map<string, Money> {
  const books = new Map<string, Money>();
  for (const { account, debit, credit } of ledger)
    books.set(
      account,
      (books.get(account) ?? fyo.pesa(0)).add(debit ?? 0).sub(credit ?? 0)
    );
  return books;
}

/** A debit less credit on an account, in the list's currency. */
function inListMoney(
  fyo: Fyo,
  books: Map<string, Money>,
  record: InvoiceRecord,
  figure: DocumentVnd | undefined
) {
  return (account: string, amount: Money): Money => {
    if (!figure) return amount;
    // All of the account's movement: as the VND figures have it.
    return books.get(account)?.eq(amount)
      ? fyo.pesa(figure.byAccount[account] ?? 0)
      : toVnd(
          fyo,
          amount,
          String(
            fromBooks(fyo.pesa(figure.rate), record.exchangeRate || 1).float
          )
        );
  };
}

/**
 * An invoice's taxes on the accounts that `isUnread` says, as posted: below
 * zero on a note. Only rows above zero, or with `owes` only those below zero,
 * which the company owes itself or withholds.
 */
async function unreadTaxesOf(
  fyo: Fyo,
  invoice: Invoice,
  record: InvoiceRecord,
  ledger: LedgerSides,
  figure: DocumentVnd | undefined,
  isUnread: (account: string) => Promise<boolean>,
  owes = false,
  /** Tax rows that are in the bill's lines, by index: read already. */
  inLines = new Set<number>()
): Promise<Map<string, Money>> {
  const inList = inListMoney(fyo, movementOf(fyo, ledger), record, figure);
  const posted = invoice.isMultiCurrency
    ? foreignBaseAmounts(invoice).taxes
    : null;
  const taxes = new Map<string, Money>();
  for (const [j, row] of ((invoice.taxes ?? []) as Doc[]).entries()) {
    if (inLines.has(j)) continue;
    const account = String(row.account);
    const rate = Number(row.rate);
    if (!(owes ? rate < 0 : rate > 0) || !(await isUnread(account))) continue;
    const amount =
      posted?.[j] ?? inBooks(row.amount as Money, record.exchangeRate || 1);
    if (!amount.isZero())
      taxes.set(account, (taxes.get(account) ?? fyo.pesa(0)).add(amount));
  }
  // A sale credits them.
  const sales = invoice.schemaName === ModelNameEnum.SalesInvoice;
  for (const [account, amount] of taxes)
    taxes.set(
      account,
      sales ? inList(account, amount.neg()).neg() : inList(account, amount)
    );
  return taxes;
}

/**
 * Issue 296: a sale's VAT that its template holds on another account until
 * the sale is paid, and then moves to one that `goesTo` says. A credit note's
 * is below zero.
 */
async function heldOutputVatOf(
  fyo: Fyo,
  vatAccounts: Set<string>,
  goesTo: (account: string) => Promise<boolean>
) {
  const holding = await holdingTemplates(fyo);
  return async (
    invoice: Invoice,
    record: InvoiceRecord,
    ledger: LedgerSides,
    figure: DocumentVnd | undefined,
    /** Its own VAT; false: as before issue 299, in proportion. */
    own = true
  ) => {
    const out: { account: string; amount: Money }[] = [];
    if (
      !((invoice.items ?? []) as Doc[]).some((i) => holding.has(String(i.tax)))
    )
      return out;
    const inList = inListMoney(fyo, movementOf(fyo, ledger), record, figure);
    // Issue 299: its own VAT, also beside a charge below zero on that account.
    for (const move of await heldTaxMovesOf(fyo, invoice, !own))
      if (
        !vatAccounts.has(move.account) &&
        !move.amount.isZero() &&
        (await goesTo(move.payment_account))
      )
        out.push({
          account: move.account,
          amount: inList(move.account, move.amount.neg()).neg(),
        });
    return out;
  };
}

/**
 * Issue 291: a bill's input VAT besides what is on `vatAccounts`: on the
 * chart's other input VAT accounts, as posted, and in the tax rows that hold
 * it until payment (the rows, as the account may hold other money). `owed` is
 * what its rows below zero put on the output VAT account (a reverse charge,
 * also given as `onOutput`) or on 33312 (VAT on imports): the supplier isn't
 * paid it.
 */
async function inputVatOf(fyo: Fyo, vatAccounts: Set<string>) {
  const sides = new Map<string, TaxSide | null>();
  const sideOf = async (account: string) => {
    if (!sides.has(account))
      sides.set(account, await accountSideOf(fyo, account));
    return sides.get(account) ?? null;
  };
  const imports = new Map<string, boolean>();
  const isImport = async (account: string) => {
    if (!imports.has(account))
      imports.set(account, await isUnderCode(fyo, account, IMPORT_VAT_ACCOUNT));
    return imports.get(account)!;
  };
  const isInput = async (account: string) =>
    vatAccounts.has(account) || (await sideOf(account)) === 'purchase';
  const holding = await holdingTemplates(fyo);

  const read = async (
    invoice: Invoice,
    record: InvoiceRecord,
    ledger: { account: string; debit: string; credit: string }[],
    figure: DocumentVnd | undefined
  ) => {
    const zero = fyo.pesa(0);
    const books = movementOf(fyo, ledger);
    const inList = inListMoney(fyo, books, record, figure);
    const vat: { account: string; amount: Money; held?: true }[] = [];
    const add = (account: string, amount: Money, held?: true) => {
      if (!amount.isZero())
        vat.push({
          account,
          amount: inList(account, amount),
          ...(held ? { held } : {}),
        });
    };
    for (const [account, amount] of books)
      if (!vatAccounts.has(account) && (await isInput(account)))
        add(account, amount);
    if (
      ((invoice.items ?? []) as Doc[]).some((i) => holding.has(String(i.tax)))
    )
      for (const move of await heldTaxMovesOf(fyo, invoice))
        if (
          (await isInput(move.payment_account)) &&
          !(await isInput(move.account))
        )
          add(move.account, move.amount, true);
    let owed = zero;
    const owedOn = new Set<string>();
    let onOutput = zero;
    let credited = zero;
    // As posted: each row of a bill in another currency is rounded.
    const posted = invoice.isMultiCurrency
      ? foreignBaseAmounts(invoice).taxes
      : null;
    for (const [j, row] of ((invoice.taxes ?? []) as Doc[]).entries()) {
      if (!(Number(row.rate) < 0)) continue;
      const account = String(row.account);
      const reverse = (await sideOf(account)) === 'sales';
      if (!reverse && !(await isImport(account))) continue;
      const booked = inBooks(row.amount as Money, record.exchangeRate || 1);
      const amount = inList(account, booked);
      owed = owed.sub(amount);
      owedOn.add(account);
      if (!reverse) continue;
      onOutput = onOutput.sub(amount);
      credited = credited.sub(posted?.[j] ?? booked);
    }
    return {
      vat,
      owed,
      owedOn,
      onOutput,
      credited,
      ...(onOutput.isZero()
        ? { deducted: 0, heldOwn: new Map<string, number>() }
        : await selfOwedShares(invoice, isInput, sideOf)),
    };
  };
  return Object.assign(read, { isInput });
}

/** Each line's tax rows, unrounded; a line without a template has none. */
export async function taxRowsByLine(invoice: Invoice) {
  const all = await invoice.getTaxItems();
  const lines: typeof all[] = [];
  let next = 0;
  for (const item of (invoice.items ?? []) as Doc[]) {
    if (!item.tax) continue;
    const { details } = (await invoice.getTax(item.tax as string)) as Doc;
    lines.push(all.slice(next, (next += (details as Doc[])?.length ?? 0)));
  }
  return lines;
}

/**
 * Issue 298: how much of a bill's input VAT (`vat`, as the list has it) is VAT
 * on imports. Line by line, as a line can put only a part of it on input VAT,
 * the rest in the cost, beside a line with the supplier's own VAT.
 *
 * Within one line nothing says which row stands against which, so VAT on
 * imports goes first: before VAT on 33311, and before the supplier's own. A
 * known limit: a line with the supplier's VAT on 1331 and an import's in the
 * cost would count as an import's.
 */
function importVatIn(fyo: Fyo, vatAccounts: Set<string>, now: boolean) {
  const known = new Map<string, boolean>();
  const isImport = async (account: string) => {
    if (!known.has(account))
      known.set(account, await isUnderCode(fyo, account, IMPORT_VAT_ACCOUNT));
    return known.get(account)!;
  };
  const inputs = new Map([...vatAccounts].map((a) => [a, true]));
  const isInput = async (account?: string | null) => {
    if (!account) return false;
    if (!inputs.has(account))
      inputs.set(
        account,
        now && (await accountSideOf(fyo, account)) === 'purchase'
      );
    return inputs.get(account)!;
  };

  return async (
    invoice: Invoice,
    record: InvoiceRecord,
    ledger: { account: string; debit: string; credit: string }[],
    figure: DocumentVnd | undefined,
    vat: Money
  ): Promise<Money> => {
    const inList = inListMoney(fyo, movementOf(fyo, ledger), record, figure);
    let posted = fyo.pesa(0);
    for (const row of (invoice.taxes ?? []) as Doc[]) {
      const account = String(row.account);
      if (Number(row.rate) < 0 && (await isImport(account)))
        posted = posted.sub(
          inList(
            account,
            inBooks(row.amount as Money, record.exchangeRate || 1)
          )
        );
    }
    if (posted.isZero()) return posted;

    let input = 0;
    let own = 0;
    // What is on input VAT for another reason, and in the cost.
    let other = 0;
    let inCost = 0;
    for (const rows of await taxRowsByLine(invoice)) {
      let onInput = 0;
      let imported = 0;
      for (const { details, taxAmount } of rows) {
        const { account, rate, payment_account: later } = details;
        if (rate < 0 && (await isImport(account))) imported -= taxAmount.float;
        else if ((await isInput(account)) || (now && (await isInput(later))))
          onInput += taxAmount.float;
      }
      const both =
        onInput * imported <= 0
          ? 0
          : Math.sign(onInput) *
            Math.min(Math.abs(onInput), Math.abs(imported));
      input += onInput;
      own += both;
      other += Math.abs(onInput - both);
      inCost += Math.abs(imported - both);
    }
    // To the đồng where nothing has to be divided.
    const none = (n: number) => n <= Math.abs(input) * 1e-9;
    if (!input || !own) return fyo.pesa(0);
    if (none(other)) return vat;
    if (none(inCost)) return posted;
    return vat.mul(quantityText(own / input));
  };
}

/**
 * Issue 297: line by line, how much of the VAT that a bill owes itself is in
 * its input VAT (1: all of it), and by account, how much of what it holds
 * until payment is that VAT. Shares, for the amounts as posted.
 */
async function selfOwedShares(
  invoice: Invoice,
  isInput: (account: string) => Promise<boolean>,
  sideOf: (account: string) => Promise<TaxSide | null>
) {
  let owes = 0;
  let deducts = 0;
  const holds = new Map<string, { all: number; own: number }>();
  for (const rows of await taxRowsByLine(invoice)) {
    let mine = 0;
    let input = 0;
    const held: [string, number][] = [];
    for (const { details, taxAmount } of rows) {
      const amount = Math.abs(taxAmount.float);
      const { account, rate, payment_account: later } = details;
      if (rate < 0) {
        if ((await sideOf(account)) === 'sales') mine += amount;
      } else if (await isInput(account)) input += amount;
      else if (later && (await isInput(later))) held.push([account, amount]);
    }
    let left = Math.max(mine - input, 0);
    for (const [account, amount] of held) {
      const own = Math.min(left, amount);
      left -= own;
      const at = holds.get(account) ?? { all: 0, own: 0 };
      holds.set(account, { all: at.all + amount, own: at.own + own });
    }
    owes += mine;
    deducts += mine - left;
  }
  return {
    deducted: share(deducts, owes),
    heldOwn: new Map(
      [...holds].map(([account, h]) => [account, share(h.own, h.all)])
    ),
  };
}

/** `part` of `all`, 0 to 1; exactly 1 when they are the same amount. */
const share = (part: number, all: number): number =>
  !all ? 0 : Math.abs(all - part) < all * 1e-9 ? 1 : part / all;

/**
 * Issue 261: a posted invoice's net and VAT per category (its template's name
 * where that is no category), in VND, from its own lines.
 */
export async function vatPartsOf(
  fyo: Fyo,
  invoice: Invoice,
  vndRate?: string,
  /** The accounts that are for VAT: a tax on another one is part of the net. */
  vatOn?: Set<string>
): Promise<{ rate: string; net: string; vat: string }[]> {
  await invoice.loadTaxBase();
  const { name, party, account, exchangeRate } = invoice;
  const record = { name, party, account, exchangeRate, date: '', day: '' };
  const parts = await categoryParts(
    fyo,
    invoice,
    record as InvoiceRecord,
    vndRate,
    undefined,
    undefined,
    false,
    vatOn
  );
  const books = (fyo.singles.SystemSettings?.currency as string) || '';
  const currency = vndRate === undefined ? books : 'VND';
  const decimals = getCurrencyMinorUnit(currency)?.decimals ?? 2;
  const out = (m: Money) => roundHalfAwayFromZero(m, decimals).round(decimals);
  return parts.map((p) => ({
    rate: p.rate,
    net: out(p.base),
    vat: out(p.tax),
  }));
}

/**
 * Base and tax per VAT category from the invoice's items, in the company
 * currency, unrounded. Mirrors Invoice.getTaxItems (a return's amounts are
 * negative; the item discount comes off the base unless it is after tax).
 */
async function categoryParts(
  fyo: Fyo,
  invoice: Invoice,
  record: InvoiceRecord,
  vndRate?: string,
  ownCategory?: OwnSalesCategory,
  onInputVat?: (tax: string) => Promise<boolean>,
  /** As before issue 299: a rate's tax rows, whichever line they are of. */
  byRateOnly = false,
  /**
   * A sale's accounts for VAT: a charge that isn't VAT (it goes to none of
   * them, now or on payment) stays with its line (issue 299).
   */
  vatOn?: Set<string>,
  /** Accounts whose tax is in neither figure (VatListInput.mayBeVat). */
  elsewhere?: Map<string, unknown>,
  /** The accounts of tax below zero that the company owes itself. */
  owes?: Set<string>,
  /** The accounts of a line whose tax below zero isn't VAT (taxNotPaid.ts). */
  aside?: Map<number, Set<string>>
): Promise<Part[]> {
  const rate = vndRate ?? record.exchangeRate ?? 1;
  const convert = (m: Money) =>
    vndRate === undefined ? inBooks(m, rate) : toVnd(fyo, m, vndRate);
  const parts = new Map<string, Part>();
  /** The parts whose lines are in each tax row (one per account and rate). */
  const partsOf = new Map<string, Set<string>>();
  const rowKey = (account: unknown, r: unknown) =>
    JSON.stringify([account, Number(r ?? 0)]);
  const taxItems = await invoice.getTaxItems();
  let next = 0;
  const state = invoice.taxBaseState;
  // A credit note keeps the rate of the sale it returns.
  const day =
    (ownCategory &&
      record.returnAgainst &&
      calendarDateString(
        await fyo.getValue(invoice.schemaName, record.returnAgainst, 'date')
      )) ||
    record.day;
  for (const [index, item] of ((invoice.items ?? []) as Doc[]).entries()) {
    const template = item.tax as string | undefined;
    const own =
      template && ownCategory ? await ownCategory(template, day) : null;
    const category = template
      ? own ?? parseVatTemplateName(template)?.category ?? template
      : 'none';
    const wrong = !!template && !!(await onInputVat?.(template));
    const key = own || wrong ? JSON.stringify([category, template]) : category;
    let base = zeroOf(fyo);
    let tax = zeroOf(fyo);
    if (template) {
      const count = (
        ((await invoice.getTax(template)).details as Doc[] | undefined) ?? []
      ).length;
      for (let i = 0; i < count; i++) {
        const taxItem = taxItems[next++];
        if (i === 0) {
          base = taxItem.fullAmount;
        }

        const { account, payment_account: later } = taxItem.details;
        if (
          taxItem.details.rate > 0
            ? elsewhere?.has(account)
            : owes?.has(account) || aside?.get(index)?.has(account)
        )
          continue;
        const at = rowKey(account, taxItem.details.rate);
        partsOf.set(at, (partsOf.get(at) ?? new Set()).add(key));
        if (
          vatOn &&
          !wrong &&
          !vatOn.has(account) &&
          !(later && vatOn.has(later))
        ) {
          base = base.add(taxItem.taxAmount);
          continue;
        }
        tax = tax.add(taxItem.taxAmount);
      }
    } else {
      // #122: its base less its share of the invoice's discounts, as a
      // taxed line's (getTaxItems).
      base = invoice.lineTaxBase(
        item as Parameters<Invoice['lineTaxBase']>[0],
        state.lines[index]
      );
    }

    const part: Part = parts.get(key) ?? {
      rate: category,
      ...(own ? { ownTemplate: template } : {}),
      ...(wrong ? { onInputVat: true as const, template } : {}),
      base: zeroOf(fyo),
      tax: zeroOf(fyo),
    };
    part.base = part.base.add(convert(base));
    part.tax = part.tax.add(convert(tax));
    parts.set(key, part);
  }

  // Spike 04 r2: a Vietnam invoice has one tax row per rate (the stated VAT
  // where given). When every row's rate is one category's, the rows are the
  // VAT per category, exactly as posted.
  const wrongParts = [...parts.values()].filter((p) => p.onInputVat);
  const rows: Doc[] = [];
  for (const row of (invoice.taxes ?? []) as Doc[])
    if (
      !(row.amount as Money).isZero() &&
      // Its own lines' VAT, not that of the parts above.
      (!wrongParts.length ||
        (await accountSideOf(fyo, row.account)) !== 'purchase')
    )
      rows.push(row);
  const byRate = new Map<number, Money>();
  for (const row of rows) {
    const r = Number(row.rate ?? 0);
    byRate.set(
      r,
      (byRate.get(r) ?? zeroOf(fyo)).add(convert(row.amount as Money))
    );
  }

  const numeric = [...parts.values()].filter(
    (p) => !p.onInputVat && !Number.isNaN(Number(p.rate)) && Number(p.rate) > 0
  );
  const covered = [...byRate.keys()].every(
    (r) => numeric.filter((p) => Number(p.rate) === r).length === 1
  );
  if (!byRateOnly) {
    // Issue 299: a part has its rows' tax as posted when they are its alone.
    // On a row it shares with another template's lines, it keeps its own.
    const keyOf = new Map([...parts].map(([key, part]) => [part, key]));
    for (const part of numeric) {
      const key = keyOf.get(part)!;
      const mine = rows.filter((row) =>
        partsOf.get(rowKey(row.account, row.rate))?.has(key)
      );
      const alone = mine.every(
        (row) => partsOf.get(rowKey(row.account, row.rate))!.size === 1
      );
      if (mine.length && alone)
        part.tax = mine.reduce(
          (sum, row) => sum.add(convert(row.amount as Money)),
          zeroOf(fyo)
        );
    }
  } else if (rows.length && covered) {
    for (const part of numeric) {
      const r = Number(part.rate);
      if (!Number.isNaN(r) && r > 0) {
        part.tax = byRate.get(r) ?? zeroOf(fyo);
      }
    }
  }

  // Spike 04 r2 addendum: a stated VAT's foreign basis, on its category.
  for (const row of rows) {
    const currency = row.foreignCurrency as string | undefined;
    const part = numeric.find((p) => Number(p.rate) === Number(row.rate));
    if (!currency || !part) {
      continue;
    }

    part.foreignBasis = {
      currency,
      foreignNet: String(row.foreignNet),
      exchangeRate: String(row.foreignExchangeRate),
    };
  }

  return [...parts.values()];
}

function zeroOf(fyo: Fyo) {
  return fyo.pesa(0);
}

/**
 * Rounds each part and puts what is left of `net` and `vat` (the ledger's
 * figures) on the part with the largest amount, so the parts add up to them.
 */
function allocate(
  parts: Part[],
  net: Money,
  vat: Money,
  round: (m: Money) => Money
): Part[] {
  if (!parts.length) {
    return [{ rate: 'none', base: net, tax: vat }];
  }

  const rounded = parts.map((p) => ({
    ...p,
    base: round(p.base),
    tax: round(p.tax),
  }));
  const largest = (key: 'base' | 'tax') =>
    rounded.reduce((best, p) => (p[key].abs().gt(best[key].abs()) ? p : best));
  // core-verify r1 §5.1: what is left of `net` beyond rounding (an
  // invoice-level discount) is spread over the categories in proportion to
  // their base; only the rounding residue goes to the largest.
  const totalBase = rounded.reduce((a, p) => a.add(p.base), net.mul(0));
  let netLeft = rounded.reduce((a, p) => a.sub(p.base), net);
  if (!netLeft.isZero() && !totalBase.isZero() && rounded.length > 1) {
    const share = netLeft;
    for (const p of rounded) {
      const part = round(share.mul(p.base).div(totalBase));
      p.base = p.base.add(part);
      netLeft = netLeft.sub(part);
    }
  }

  const vatLeft = rounded.reduce((a, p) => a.sub(p.tax), vat);
  if (!netLeft.isZero()) {
    const p = largest('base');
    p.base = p.base.add(netLeft);
  }

  if (!vatLeft.isZero()) {
    const p = largest('tax');
    p.tax = p.tax.add(vatLeft);
  }

  return rounded;
}

/**
 * agent r190: the account a sale's points line posted to, as SalesInvoice
 * posts it: the invoice's stored account, else (an invoice posted before it
 * was stored) its program's.
 */
async function loyaltyAccountAsPosted(
  fyo: Fyo,
  invoice: Invoice
): Promise<string | null> {
  const stored = invoice.loyaltyExpenseAccount;
  if (stored) {
    return stored;
  }
  if (!invoice.loyaltyProgram) {
    return null;
  }
  const account = await fyo.getValue(
    ModelNameEnum.LoyaltyProgram,
    invoice.loyaltyProgram,
    'expenseAccount'
  );
  return typeof account === 'string' && account ? account : null;
}

/**
 * agent r190 (verifier-2 r123 S2 1): the points' value as posted, never more.
 * The ledger merges rows by account, so when the discount account is the
 * points' account too (6421 is TT133's account for both) its debit holds a
 * discount after tax as well: that discount, as the invoice posts it, is
 * taken off, so only the points are added back. Points are refused on a
 * foreign-currency invoice, so these amounts are the company currency's.
 */
async function pointsValue(
  fyo: Fyo,
  invoice: Invoice,
  pointsAccount: string,
  pointsDebit: Money
): Promise<Money> {
  const discountAccount =
    invoice.discountAccount ||
    (fyo.singles.AccountingSettings?.discountAccount as string | undefined);
  const discount =
    discountAccount === pointsAccount
      ? invoice.getPostedLineAmounts().discount
      : fyo.pesa(0);
  // Issue 201: a return credits what it gives back, so its net goes down.
  if (invoice.isReturn) {
    const back = pointsDebit.neg().sub(discount.abs());
    const own = await invoice.redeemedLoyaltyValue();
    return (back.gt(own) ? own : back.isPositive() ? back : fyo.pesa(0)).neg();
  }
  const value = pointsDebit.sub(discount.isPositive() ? discount : 0);
  if (!value.isPositive()) return fyo.pesa(0);
  // agent r192 (verifier-2 r123b S4): never more than the points' own
  // value, as the posting debits it: a round-off debit on the same account
  // (round-off account = the program's) merges into that row and stays
  // out of the net, as it does on a sale whose round-off goes elsewhere.
  // Task ly1 (Refs #176): their value when the sale posted, not at the
  // program's point value today, which lowered the net of a past sale once
  // the point value was cut.
  if (!invoice.redeemsPoints) return value;
  const own = await invoice.redeemedLoyaltyValue();
  return value.gt(own) ? own : value;
}
