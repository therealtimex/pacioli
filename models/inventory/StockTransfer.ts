import { inBooks } from 'models/baseModels/Invoice/bookRate';
import { companyTodayDate } from 'models/companyTimeZone';
import { t } from 'fyo';
import { validateLineUnits } from './unitConversions';
import { Attachment, DocValueMap } from 'fyo/core/types';
import { Doc } from 'fyo/model/doc';
import {
  ChangeArg,
  DefaultMap,
  FiltersMap,
  FormulaMap,
  HiddenMap,
} from 'fyo/model/types';
import { ValidationError } from 'fyo/utils/errors';
import { Dimensions, LedgerPosting } from 'models/Transactional/LedgerPosting';
import { Defaults } from 'models/baseModels/Defaults/Defaults';
import { foreignBaseAmounts } from 'models/baseModels/Invoice/foreignInvoice';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { addItem, getNumberSeries } from 'models/helpers';
import { ModelNameEnum } from 'models/types';
import { Money } from 'pesa';
import { TargetField } from 'schemas/types';
import { SerialNumber } from './SerialNumber';
import { StockTransferItem, invoiceLineOf } from './StockTransferItem';
import { addIssuedAmount, receiptLineDiscounts } from './receiptDiscount';
import type { IssuedAmount } from './receiptUnits';
import { vatInCostOf } from 'models/baseModels/Invoice/vatInCost';
import { orderQuantityProblems } from 'models/baseModels/Order/orderChecks';
import { withNeverBilled } from './neverBilledBack';
import { storedAverageRests } from './averageRest';
import { storedSwaps } from './noteSwaps';
import { leftToTransfer, NOTHING_LEFT, quantityText } from './quantities';
import { refsOf, StandsFirstError } from './standsFirst';
import { transferPastInvoiceProblems } from './stockLinkChecks';
import { Transfer } from './Transfer';
import {
  canValidateSerialNumber,
  getSerialNumberFromDoc,
  updateSerialNumbers,
  validateBatch,
  validateSerialNumber,
  generateSerialNumbersForItem,
} from './helpers';
import { ReturnDocItem } from './types';
import { getShipmentCOGSAmountFromSLEs } from 'reports/inventory/helpers';
import {
  documentLineValues,
  postedEntryValues,
  postingPreviewOf,
  sourceOf,
} from './valuation';
import type { LineValues } from './valuation';
import { InvoiceItem } from 'models/baseModels/InvoiceItem/InvoiceItem';
import { allocateToLines } from './lineAllocation';
import { assertLineDimensions } from 'models/baseModels/CostCenter/dimensions';

/** A new kind of transfer also belongs in isStockTransfer (models/helpers.ts). */
export abstract class StockTransfer extends Transfer {
  name?: string;
  date?: Date;
  party?: string;
  terms?: string;
  attachment?: Attachment;
  grandTotal?: Money;
  backReference?: string;
  /** Pacioli (#47): the order this transfer delivers, if any. */
  order?: string;
  items?: StockTransferItem[];
  isReturned?: boolean;
  returnAgainst?: string;

  get isSales() {
    return this.schemaName === ModelNameEnum.Shipment;
  }

  get isReturn(): boolean {
    return !!this.returnAgainst;
  }

  get invoiceSchemaName() {
    if (this.isSales) {
      return ModelNameEnum.SalesInvoice;
    }
    return ModelNameEnum.PurchaseInvoice;
  }

  /**
   * Task st1 (c145 follow-up 2, #145): the discount a transfer made from an
   * invoice takes off its Grand Total, from the invoice's own figures.
   * Upstream re-did the invoice's arithmetic on the transfer, reading
   * fields it doesn't have: an after-tax line % read the transfer row's
   * `itemTaxedTotal` (none: 0 off), a per-unit amount was taken once (not
   * × the quantity, bg1), the invoice-level amount and after-tax switch
   * were read on the transfer (always empty), and an after-tax discount
   * was taken whole while the invoice's tax rows already carry what it
   * carves (#122). The figure was wrong on every save, not stale.
   *
   * Now: the invoice's discount as it posts (getCarvedTotalDiscount, signed
   * for a note), times this transfer's share of it: each line's invoice
   * line discount × the quantity carried ÷ the line's quantity, plus the
   * invoice-level discount whole (upstream's split, lead st1 (c)). A
   * transfer carrying everything takes exactly the invoice's discount, so
   * its Grand Total is the invoice's. Display only: posting reads stock
   * values (getPostingAmount), not this.
   *
   * Task w1215 (fx2 follow-up 1): with the discounting the invoice posted
   * with (#125's rule, as its stored totals tell), not today's setting, so
   * a shipment from a discounted invoice still shows the invoice's total
   * after discounting is switched off. A draft invoice: the setting.
   */
  async getTotalDiscount(invoice: Invoice): Promise<Money> {
    const saved = invoice._postedDiscounting;
    try {
      await invoice.loadPostedDiscounting();
      if (invoice._postedDiscounting === undefined && invoice.submitted) {
        invoice._postedDiscounting = await invoice.postedWithDiscounting();
      }
      const shown = await this.discountAsPosted(invoice);
      // Issue 221: a receipt's rows that came in at the line's net cost hold
      // its discount before tax already: not taken off twice.
      const netted = await this.nettedDiscount(invoice);
      if (netted.isZero()) return shown;
      return shown.isNegative() ? shown.add(netted) : shown.sub(netted);
    } finally {
      invoice._postedDiscounting = saved;
    }
  }

  /**
   * Issue 221: what this receipt's rows at a Vietnamese line's net cost per
   * unit (Invoice.getStockTransfer) already took off: each such line's
   * discount before tax × the quantity carried ÷ the line's. A row at the
   * rate before the discount (a draft made before) takes none. Unsigned.
   */
  async nettedDiscount(invoice: Invoice): Promise<Money> {
    const zero = this.fyo.pesa(0);
    if (this.schemaName !== ModelNameEnum.PurchaseReceipt) return zero;
    const lines = new Map(
      (await receiptLineDiscounts(invoice)).map((x) => [x.row, x])
    );
    if (!lines.size) return zero;
    const rate = invoice.exchangeRate || 1;
    let out = zero;
    for (const row of this.items ?? []) {
      const line = invoiceLineOf(invoice, row);
      const netted = line?.name ? lines.get(line.name) : undefined;
      const lineQuantity = Math.abs(line?.quantity ?? 0);
      if (!line || !netted || !lineQuantity) continue;
      const full = inBooks(line.rate ?? zero, rate);
      // Issue 287: with VAT in its cost, a net row may be above the price.
      const net = netted.vat.isZero()
        ? (row.rate ?? zero).lt(full)
        : (row.rate ?? zero)
            .mul(String(lineQuantity))
            .sub(netted.posted.abs())
            .abs()
            .lt(1);
      if (!net) continue;
      out = out.add(
        netted.discount
          .abs()
          .mul(quantityText(Math.abs(row.quantity ?? 0) / lineQuantity))
      );
    }
    return invoice.roundToMinorUnit(out);
  }

  async discountAsPosted(invoice: Invoice): Promise<Money> {
    const zero = this.fyo.pesa(0);
    if (!invoice.enableDiscounting) {
      return zero;
    }

    const whole = invoice.getTotalDiscount().abs();
    if (whole.isZero()) {
      return zero;
    }

    let carried = invoice.getInvoiceDiscountAmount().abs();
    for (const row of this.items ?? []) {
      const line = invoiceLineOf(invoice, row);
      const lineQuantity = Math.abs(line?.quantity ?? 0);
      if (!line || !lineQuantity) {
        continue;
      }
      const share = Math.abs(row.quantity ?? 0) / lineQuantity;
      carried = carried.add(
        invoice.getDiscountAmount(line).abs().mul(quantityText(share))
      );
    }

    await invoice.loadTaxBase();
    const posted = invoice.getCarvedTotalDiscount();
    if (carried.eq(whole)) {
      return posted;
    }
    return invoice.roundToMinorUnit(posted.mul(carried).div(whole));
  }

  getNetTotal() {
    return this.getSum('items', 'amount', false);
  }

  async getGrandTotal() {
    if (!this.backReference) {
      return this.getSum('items', 'amount', false);
    }

    const invoice = (await this.fyo.doc.getDoc(
      this.invoiceSchemaName,
      this.backReference
    )) as Invoice;

    const totalDiscount = await this.getTotalDiscount(invoice);

    // These lines are in the company's currency: so are its taxes and discount
    // here, also when the invoice is in another one.
    const posted = invoice.isMultiCurrency ? foreignBaseAmounts(invoice) : null;
    const discount = posted
      ? inBooks(totalDiscount, invoice.exchangeRate)
      : totalDiscount;

    // Issue 287: VAT that is in the bill's lines is in these rows already.
    const inCost = await vatInCostOf(invoice);
    const beside = (invoice.taxes ?? [])
      .map((doc, j) => posted?.taxes[j] ?? (doc.amount as Money))
      .filter((_, j) => !inCost?.rows.has(j))
      .reduce((a, b) => a.add(b), this.fyo.pesa(0))
      .sub(discount);
    // Goods that go back take their tax and discount back with them. A note's
    // are below zero already, so what goes back of a note's goes the same way.
    const below = (rows: { quantity?: number }[] = []) =>
      rows.some((row) => (row.quantity ?? 0) < 0);
    const isBack = below(this.items) !== below(invoice.items);
    const net = this.getNetTotal() as Money;
    return isBack ? net.sub(beside) : net.add(beside);
  }

  formulas: FormulaMap = {
    // Pacioli (#18, verifier-2 r20): what this document will post, signed by
    // its approval (models/inventory/valuation.ts postingPreviewOf). Posted,
    // it keeps what it posted.
    postingPreview: {
      formula: async () => {
        if ((this.submitted || this.cancelled) && !this._lineValues) {
          return this.postingPreview as string | undefined;
        }
        return await postingPreviewOf(this);
      },
    },
    grandTotal: {
      formula: async () => {
        // Task st1 (lead's OK (a)): posted, it keeps the Grand Total it was
        // posted with, as postingPreview does; a save of a posted transfer
        // recomputed it (and a receipt posted before the valuation rule
        // posts its stored figure, getPostingAmount).
        if ((this.submitted || this.cancelled) && !this._lineValues) {
          return this.grandTotal;
        }
        return await this.getGrandTotal();
      },
      dependsOn: ['items'],
    },
  };

  hidden: HiddenMap = {
    backReference: () =>
      !(this.backReference || !(this.isSubmitted || this.isCancelled)),
    terms: () => !(this.terms || !(this.isSubmitted || this.isCancelled)),
    attachment: () =>
      !(this.attachment || !(this.isSubmitted || this.isCancelled)),
    returnAgainst: () =>
      (this.isSubmitted || this.isCancelled) && !this.returnAgainst,
  };

  static defaults: DefaultMap = {
    numberSeries: (doc) => getNumberSeries(doc.schemaName, doc.fyo),
    terms: (doc) => {
      const defaults = doc.fyo.singles.Defaults;
      if (doc.schemaName === ModelNameEnum.Shipment) {
        return defaults?.shipmentTerms ?? '';
      }

      return defaults?.purchaseReceiptTerms ?? '';
    },
    date: (doc) => companyTodayDate(doc.fyo),
  };

  static filters: FiltersMap = {
    party: (doc: Doc) => ({
      role: ['in', [doc.isSales ? 'Customer' : 'Supplier', 'Both']],
    }),
    numberSeries: (doc: Doc) => ({ referenceType: doc.schemaName }),
    backReference: () => ({
      stockNotTransferred: ['!=', 0],
      submitted: true,
      cancelled: false,
    }),
  };

  override _getTransferDetails() {
    return (this.items ?? []).map((row) => {
      let fromLocation = undefined;
      let toLocation = undefined;

      if (this.isSales) {
        fromLocation = row.location;
      } else {
        toLocation = row.location;
      }

      return {
        item: row.item!,
        rate: row.rate!,
        quantity: row.quantity!,
        batch: row.batch!,
        serialNumber: row.serialNumber!,
        isReturn: row.isReturn,
        fromLocation,
        toLocation,
      };
    });
  }

  override async buildPosting(): Promise<LedgerPosting | null> {
    await this.validateAccounts();
    const stockInHand = (await this.fyo.getValue(
      ModelNameEnum.InventorySettings,
      'stockInHand'
    )) as string;

    // Pacioli (Spike 03 / WP1.1): a return's amount is negative and is posted
    // in the reversed direction below, so post its magnitude. Upstream posted
    // the negative amount, which read signed repeats the original movement.
    // Valued once for all parts of the posting.
    let valued: Promise<LineValues[]> | undefined;
    const values = () => (valued ??= this.valuedLines());
    let amount = await this.getPostingAmount(values);
    // Issue 369: what goes back keeps its sign, so that stock in hand moves as
    // the stock ledger does. Issue 451: also what a customer brings back of a
    // sale that cost less than nothing. Only Frappe Books' own amount of such a
    // return is below zero because it is a return.
    if (
      this.isSales &&
      this.isReturn &&
      amount.isNegative() &&
      (await this.postedBeforeValues())
    ) {
      amount = amount.neg();
    }
    const posting = new LedgerPosting(this, this.fyo);

    if (this.isSales) {
      const costOfGoodsSold = (await this.fyo.getValue(
        ModelNameEnum.InventorySettings,
        'costOfGoodsSold'
      )) as string;

      // #42 P2: the cost of sales by the lines' cost centres and projects
      // (one part, undimensioned, when no line has any: as before).
      const parts = await this.costByDimensions(amount, values);
      if (this.isReturn) {
        await posting.debit(stockInHand, amount);
        for (const p of parts) {
          await posting.credit(
            costOfGoodsSold,
            p.amount,
            undefined,
            undefined,
            p.dims
          );
        }
        await posting.moveNegativesToOtherSide();
      } else {
        for (const p of parts) {
          await posting.debit(
            costOfGoodsSold,
            p.amount,
            undefined,
            undefined,
            p.dims
          );
        }
        await posting.credit(stockInHand, amount);
      }
    } else {
      const stockReceivedButNotBilled = (await this.fyo.getValue(
        ModelNameEnum.InventorySettings,
        'stockReceivedButNotBilled'
      )) as string;

      if (this.isReturn) {
        // Issue 346: what they carried of a bill goes to the goods it is for.
        const carried = await this.carriedOn(stockReceivedButNotBilled, values);
        await posting.debit(
          stockReceivedButNotBilled,
          carried.reduce((a, x) => a.sub(x.amount), amount)
        );
        // Less than nothing for a discount.
        for (const { account, amount: part, ...dims } of carried)
          if (part.isNegative())
            await posting.credit(
              account,
              part.neg(),
              undefined,
              undefined,
              dims
            );
          else await posting.debit(account, part, undefined, undefined, dims);
        await posting.credit(stockInHand, amount);
        await posting.moveNegativesToOtherSide();
      } else {
        await posting.debit(stockInHand, amount);
        await posting.credit(stockReceivedButNotBilled, amount);
      }
    }

    await posting.makeRoundOffEntry();
    return posting;
  }

  /**
   * Pacioli (#18, r7 item 4): the stock value this document posts, the same
   * value its stock ledger entries store (models/inventory/valuation.ts):
   * a shipment's cost out (a return's value back in), a receipt's value in
   * (a return's cost out). Posted, it reads its stored entries (so a cancel
   * reverses exactly what was posted); one posted before the rule keeps
   * Frappe Books' amount.
   */
  /**
   * Pacioli (#42 P2): `amount` (the cost of sales this shipment posts, or a
   * customer return takes back) split by its lines' cost centre and
   * project, each part its lines' values, the last part what is left so
   * the parts add up to `amount` exactly. One part without dimensions when
   * no line has any, or when the lines' values aren't at hand (a posted
   * shipment read back: its rows, and their reversal, are already stored).
   */
  async costByDimensions(
    amount: Money,
    valued = () => this.valuedLines()
  ): Promise<{ amount: Money; dims?: Dimensions }[]> {
    const rows = this.items ?? [];
    const whole = [{ amount }];
    if (!rows.some((r) => r.costCenter || r.project)) {
      return whole;
    }
    const posted = await postedEntryValues(this);
    if (posted.complete || (this.submitted && !this._lineValues)) {
      return whole;
    }
    const values = await valued();
    const outward = this.isSales !== !!this.isReturn;
    const zero = this.fyo.pesa(0);
    const parts = new Map<string, { amount: Money; dims: Dimensions }>();
    for (const [i, row] of rows.entries()) {
      const value = (outward ? values[i]?.out : values[i]?.in) ?? zero;
      const dims = {
        costCenter: row.costCenter || null,
        project: row.project || null,
      };
      const k = `${dims.costCenter ?? ''}\u0000${dims.project ?? ''}`;
      const p = parts.get(k) ?? { amount: zero, dims };
      p.amount = p.amount.add(value);
      parts.set(k, p);
    }
    const list = [...parts.values()].filter((p) => !p.amount.isZero());
    if (!list.length) {
      return whole;
    }
    const others = list.slice(0, -1).reduce((a, p) => a.add(p.amount), zero);
    list[list.length - 1].amount = amount.sub(others);
    return list;
  }

  /**
   * Issues 346, 337: what a goods return puts on goods sold or used, by
   * account. Of a posted one, what it posted there.
   */
  async carriedOn(
    receivedNotBilled: string,
    valued = () => this.valuedLines()
  ): Promise<IssuedAmount[]> {
    const { fyo } = this;
    const settings = fyo.singles.InventorySettings;
    if (this.submitted && !this._lineValues) {
      const isMarked = (await withNeverBilled(fyo, [this.name!])).size > 0;
      if (
        !isMarked &&
        !(await storedSwaps(this)).length &&
        !(await storedAverageRests(this)).length
      )
        return [];
      const rows = (await fyo.db.getAllRaw(
        ModelNameEnum.AccountingLedgerEntry,
        {
          fields: ['account', 'debit', 'credit', 'costCenter', 'project'],
          filters: {
            referenceType: this.schemaName,
            referenceName: this.name!,
            reverted: false,
          },
        }
      )) as Record<string, string | null>[];
      return rows
        .filter(
          (r) =>
            ![receivedNotBilled, settings?.stockInHand].includes(r.account!)
        )
        .map((r) => ({
          account: r.account!,
          costCenter: r.costCenter,
          project: r.project,
          amount: fyo
            .pesa(String(r.debit ?? 0))
            .sub(fyo.pesa(String(r.credit ?? 0))),
        }));
    }
    const values = await valued();
    const out: IssuedAmount[] = [];
    const zero = fyo.pesa(0);
    for (const p of values.flatMap((v) => v.carried ?? [])) {
      const issued = p.issued ?? [];
      const made = (p.made ?? []).reduce((a, x) => a.add(x.amount), zero);
      const sold = issued.reduce((a, x) => a.sub(x.amount), p.sold.sub(made));
      for (const x of issued)
        addIssuedAmount(out, { ...x, amount: x.amount.neg() });
      if (!sold.isZero())
        addIssuedAmount(out, {
          account: settings?.costOfGoodsSold as string,
          costCenter: null,
          project: null,
          amount: sold.neg(),
        });
    }
    for (const s of values.flatMap((v) => v.swaps ?? []))
      for (const { account, amount, dims } of s.gone)
        addIssuedAmount(out, {
          account,
          amount,
          costCenter: dims.costCenter ?? null,
          project: dims.project ?? null,
        });
    for (const { rest } of values)
      if (rest)
        addIssuedAmount(out, {
          account: rest.account,
          amount: rest.amount,
          costCenter: rest.costCenter,
          project: rest.project,
        });
    return out.filter((x) => !x.amount.isZero());
  }

  /** Its lines' values: on submit those it posts, else as posting would. */
  private async valuedLines(): Promise<LineValues[]> {
    return (
      this._lineValues ??
      (await documentLineValues(this, this._getTransferDetails()))
    );
  }

  /** Posted before stock ledger entries stored a value (Frappe Books). */
  private async postedBeforeValues(): Promise<boolean> {
    if (!this.submitted || this._lineValues) return false;
    return !(await postedEntryValues(this)).complete;
  }

  async getPostingAmount(valued = () => this.valuedLines()): Promise<Money> {
    const zero = this.fyo.pesa(0);
    const posted = await postedEntryValues(this);
    const outward = this.isSales !== !!this.isReturn;
    if (posted.complete) {
      return outward ? posted.outward : posted.inward;
    }
    if (this.submitted && !this._lineValues) {
      // Posted before the rule: Frappe Books' amount.
      if (!this.isSales) {
        const total = this.grandTotal ?? zero;
        return total.isNegative() ? total.neg() : total;
      }
      return await getShipmentCOGSAmountFromSLEs(this);
    }
    const values = await valued();
    // Issue 346: less what goes back on goods in stock (signed as a credit).
    const onStock = values
      .flatMap((v) => v.carried ?? [])
      .reduce(
        (a, p) =>
          (p.made ?? []).reduce((b, x) => b.add(x.amount), a.add(p.inStock)),
        zero
      );
    const swapped = values
      .flatMap((v) => v.swaps ?? [])
      .reduce((a, s) => a.sub(s.inStock), onStock);
    return values.reduce(
      (a, v) =>
        a
          .add((outward ? v.out : v.in) ?? zero)
          // Issue 404: and the difference to the average cost.
          .add(v.rest?.amount ?? zero),
      swapped
    );
  }

  async validateAccounts() {
    const settings: string[] = ['stockInHand'];
    if (this.isSales) {
      settings.push('costOfGoodsSold');
    } else {
      settings.push('stockReceivedButNotBilled');
    }

    const messages: string[] = [];
    for (const setting of settings) {
      const value = this.fyo.singles.InventorySettings?.[setting] as
        | string
        | undefined;
      const field = this.fyo.getField(ModelNameEnum.InventorySettings, setting);
      if (!value) {
        messages.push(t`${field.label} account not set in Inventory Settings.`);
        continue;
      }

      const exists = await this.fyo.db.exists(ModelNameEnum.Account, value);
      if (!exists) {
        messages.push(t`Account ${value} does not exist.`);
      }
    }

    if (messages.length) {
      throw new ValidationError(messages.join(' '));
    }
  }

  override async validate(): Promise<void> {
    await super.validate();
    await validateLineUnits(this);
    // #42 P2: the lines' cost centres and projects.
    await assertLineDimensions(this);
    await validateBatch(this);
    await validateSerialNumber(this);
    await validateSerialNumberStatus(this);
    await this._validateHasReturnDocs();
    // Pacioli (#54 item 4, lead core2-task r30): a return takes stock back,
    // so each line is negative, as getReturnDoc makes it. A return built
    // with positive lines took stock in while posting nothing to the books.
    if (this.returnAgainst) {
      const positive = (this.items ?? []).filter(
        (row) => (row.quantity ?? 0) >= 0
      );
      if (positive.length) {
        throw new ValidationError(
          this.fyo.t`${this.schemaName} ${this.name ?? ''} returns ${
            this.returnAgainst
          }: each return line's quantity must be negative (${positive
            .map((row) => `${row.item ?? ''} ${row.quantity ?? 0}`)
            .join(', ')})`
        );
      }
    }
    // Pacioli (#47): made from an order, it stays within the order's lines
    // (net of posted returns), on every path that posts.
    // The stored row, not fyo.getValue: that reads the cached document, this
    // very instance, already marked submitted, so the check never ran.
    const stored = this.name
      ? (
          (await this.fyo.db.getAllRaw(this.schemaName, {
            fields: ['submitted'],
            filters: { name: this.name },
          })) as { submitted?: unknown }[]
        )[0]
      : undefined;
    if (this.submitted && !this.cancelled && !Number(stored?.submitted ?? 0)) {
      // orderQuantityProblems labels each problem with the document;
      // #19's don't, so only they get the label (verifier-2 r53 note 2:
      // the order refusal named the document twice).
      const label = `${this.schemaName} ${this.name ?? ''}`;
      const problems = [
        ...(await orderQuantityProblems(this.fyo, [this])),
        // #19 in the core (lead r32): made from an invoice, within it.
        ...(await transferPastInvoiceProblems(this.fyo, this)).map(
          (p) => `${label}: ${p}`
        ),
      ];
      if (problems.length) {
        throw new ValidationError(problems.join('; '));
      }
    }
  }

  async afterSubmit() {
    await super.afterSubmit();
    await updateSerialNumbers(this, false, this.isReturn);
    await this._updateBackReference();
    await this._updateItemsReturned();
  }

  async afterCancel(): Promise<void> {
    await super.afterCancel();
    await updateSerialNumbers(this, true, this.isReturn);
    await this._updateBackReference();
    await this._updateItemsReturned();
  }

  async _updateBackReference() {
    if (!this.isCancelled && !this.isSubmitted) {
      return;
    }

    if (!this.backReference) {
      return;
    }

    const schemaName = this.isSales
      ? ModelNameEnum.SalesInvoice
      : ModelNameEnum.PurchaseInvoice;

    const invoice = (await this.fyo.doc.getDoc(
      schemaName,
      this.backReference
    )) as Invoice;

    // Pacioli (#61 part 2): a return made from a credit or debit note (its
    // backReference) takes back what the note has left to return. The
    // note's lines and the return's are negative, so what is left moves
    // toward 0 by what the return took, and back on its cancel, never past
    // 0 or the line's quantity. Frappe Books' clamp at 0 is for an
    // invoice's positive lines: a note returned in two parts (-4, then -1)
    // ended at +1. Only for a note: a return drafted from a shipment made
    // from an invoice carries that invoice (getReturnDoc copies it), and
    // gives it back what it returned, as in Frappe Books (lead r62).
    // #42 (lead core-task r70 §2a): each of this transfer's lines moves the
    // invoice line with its own item, cost centre and project first, then
    // the item's other lines, in line order (allocateToLines). With one
    // item on two lines on different centres, a shipment of one centre's
    // units no longer counts them as the other's (and the next shipment
    // drafted from the invoice then shipping that centre's units again).
    const rows = (invoice.items ?? []) as InvoiceItem[];
    const num = (v: unknown) => (typeof v === 'number' ? v : 0);
    // Issue 193: read and stored without float error, so that all of it
    // shipped in parts is 0 left.
    const setLeft = (row: InvoiceItem, left: number) =>
      row.set(
        'stockNotTransferred',
        leftToTransfer({ quantity: row.quantity, stockNotTransferred: left })
      );
    const lines = (this.items ?? []).filter((r) => r.item && r.quantity);
    if (this.isReturn && invoice.isReturn) {
      // A return taking back a note's goods: the note's lines and the
      // return's are negative; what is left moves toward 0 by what the
      // return took, and back on its cancel, never past 0 or the line's
      // quantity.
      const wanted = lines
        .filter((r) => num(r.quantity) < 0)
        .map((r) => ({ line: r, quantity: -num(r.quantity) }));
      const room = rows.map((row) =>
        this.isCancelled
          ? leftToTransfer(row) - num(row.quantity)
          : -leftToTransfer(row)
      );
      const { taken } = allocateToLines(rows, room, wanted);
      for (const [i, row] of rows.entries()) {
        if (taken[i] > 0) {
          await setLeft(
            row,
            this.isCancelled
              ? leftToTransfer(row) - taken[i]
              : leftToTransfer(row) + taken[i]
          );
        }
      }
      await invoice.setAndSync(
        'stockNotTransferred',
        invoice.getStockNotTransferred()
      );
      return;
    }

    // An invoice's lines: a shipment (or receipt) takes off what is left to
    // transfer; its cancel, or a goods return of it, puts it back, never
    // past the line's quantity.
    const sign = this.isCancelled ? -1 : 1;
    for (const takeOff of [true, false]) {
      const wanted = lines
        .filter((r) => sign * num(r.quantity) > 0 === takeOff)
        .map((r) => ({ line: r, quantity: Math.abs(num(r.quantity)) }));
      if (!wanted.length) {
        continue;
      }
      const room = rows.map((row) =>
        takeOff ? leftToTransfer(row) : num(row.quantity) - leftToTransfer(row)
      );
      const { taken } = allocateToLines(rows, room, wanted);
      for (const [i, row] of rows.entries()) {
        if (taken[i] > 0) {
          await setLeft(
            row,
            takeOff
              ? leftToTransfer(row) - taken[i]
              : leftToTransfer(row) + taken[i]
          );
        }
      }
    }

    const notTransferred = invoice.getStockNotTransferred();
    await invoice.setAndSync('stockNotTransferred', notTransferred);
  }

  async _updateItemsReturned() {
    if (!this.returnAgainst) {
      return;
    }

    const linkedReference = await this.loadAndGetLink('returnAgainst');
    if (!linkedReference) {
      return;
    }

    const referenceDoc = await this.fyo.doc.getDoc(
      this.schemaName,
      linkedReference.name
    );

    const isReturned = this.isSubmitted;
    await referenceDoc.setAndSync({ isReturned });
  }

  async _validateHasReturnDocs() {
    if (this.isCancelled) await this.assertNoReturnDocs();
  }

  /** Refuses while a return of it stands, which has to be cancelled first. */
  async assertNoReturnDocs(without?: Set<string>) {
    if (!this.name) return;
    // Pacioli (lead core2-task r9 item 5c): a cancelled return no longer
    // blocks the cancel; a draft or posted one still does.
    const returnDocs = (
      await this.fyo.db.getAll(this.schemaName, {
        filters: { returnAgainst: this.name, cancelled: false },
      })
    ).filter((d) => !without?.has(sourceOf(this.schemaName, String(d.name))));

    const hasReturnDocs = !!returnDocs.length;
    if (!hasReturnDocs) {
      return;
    }

    const returnDocNames = returnDocs.map((doc) => doc.name).join(', ');
    const label = this.fyo.schemaMap[this.schemaName]?.label ?? this.schemaName;

    throw new StandsFirstError(
      t`Cannot cancel ${this.schema.label} ${this.name} because of the following ${label}: ${returnDocNames}`,
      refsOf(
        this.schemaName,
        returnDocs.map((d) => String(d.name))
      )
    );
  }

  override duplicate(): Doc {
    const doc = super.duplicate() as StockTransfer;
    doc.backReference = undefined;
    return doc;
  }

  static createFilters: FiltersMap = {
    party: (doc: Doc) => ({
      role: doc.isSales ? 'Customer' : 'Supplier',
    }),
  };

  async addItem(name: string) {
    return await addItem(name, this);
  }

  override async change({ doc, changed }: ChangeArg): Promise<void> {
    if (doc.name === this.name && changed === 'backReference') {
      await this.setFieldsFromBackReference();
    }
  }

  async setFieldsFromBackReference() {
    const backReference = this.backReference;
    const { target } = this.fyo.getField(
      this.schemaName,
      'backReference'
    ) as TargetField;

    if (!backReference || !target) {
      return;
    }

    const brDoc = await this.fyo.doc.getDoc(target, backReference);
    if (!(brDoc instanceof Invoice)) {
      return;
    }

    const stDoc = await brDoc.getStockTransfer();
    if (!stDoc) {
      return;
    }

    await this.set('party', stDoc.party);
    await this.set('terms', stDoc.terms);
    await this.set('date', stDoc.date);
    await this.set('items', stDoc.items);

    if (this.items) {
      for (const item of this.items) {
        if (!item.item || !item.quantity) {
          continue;
        }

        const hasSerialNumber = await this.fyo.getValue(
          ModelNameEnum.Item,
          item.item,
          'hasSerialNumber'
        );

        if (hasSerialNumber) {
          const serialNumbers = await generateSerialNumbersForItem(
            this.fyo,
            item.item,
            Math.abs(item.quantity)
          );

          if (serialNumbers) {
            await item.set('serialNumber', serialNumbers);
          }
        }
      }
    }
  }

  async getInvoice(): Promise<Invoice | null> {
    if (!this.isSubmitted || this.backReference) {
      return null;
    }

    const schemaName = this.invoiceSchemaName;

    const defaults = (this.fyo.singles.Defaults as Defaults) ?? {};
    let terms;
    let numberSeries;
    if (this.isSales) {
      terms = defaults.salesInvoiceTerms ?? '';
      numberSeries = defaults.salesInvoiceNumberSeries ?? undefined;
    } else {
      terms = defaults.purchaseInvoiceTerms ?? '';
      numberSeries = defaults.purchaseInvoiceNumberSeries ?? undefined;
    }

    const data = {
      party: this.party,
      date: companyTodayDate(this.fyo).toISOString(),
      terms,
      numberSeries,
      backReference: this.name,
      // Pacioli (#47, lead r28): an invoice made from a transfer keeps its
      // order, and each line its order line.
      ...(this.order ? { order: this.order } : {}),
    };

    const invoice = this.fyo.doc.getNewDoc(schemaName, data) as Invoice;
    for (const row of this.items ?? []) {
      if (!row.item) {
        continue;
      }

      const item = row.item;
      const unit = row.unit;
      const quantity = row.quantity;
      const batch = row.batch || null;
      const rate = row.rate ?? this.fyo.pesa(0);
      const description = row.description;
      const hsnCode = row.hsnCode;

      if (!quantity) {
        continue;
      }

      await invoice.append('items', {
        item,
        quantity,
        unit,
        // Issue 190: the quantity is in the stock unit, not the schema's
        // default "Unit".
        ...(unit
          ? {
              transferUnit: unit,
              transferQuantity: quantity,
              unitConversionFactor: 1,
            }
          : {}),
        rate,
        batch,
        hsnCode,
        description,
        ...(row.orderItem ? { orderItem: row.orderItem } : {}),
        // #42 P2: the line's cost centre and project, when set.
        ...(row.costCenter ? { costCenter: row.costCenter } : {}),
        ...(row.project ? { project: row.project } : {}),
      });
    }

    if (!invoice.items?.length) {
      return null;
    }

    return invoice;
  }

  /**
   * What is left to return on each of `docItems` (this transfer's lines)
   * that is `plain`, after its submitted, uncancelled returns; 0 for the
   * others (#42, lead core-task r70 §2d). Issue 358: a return's line is first
   * for the lines at its price, since goods go back at the price of their line.
   */
  async #leftToReturnByLine(
    docItems: DocValueMap[],
    plain: (row: DocValueMap) => boolean
  ): Promise<number[]> {
    const returns = (await this.fyo.db.getAllRaw(this.schemaName, {
      fields: ['name'],
      filters: { returnAgainst: this.name!, submitted: true, cancelled: false },
    })) as { name: string }[];
    const back = returns.length
      ? ((await this.fyo.db.getAllRaw(`${this.schemaName}Item`, {
          fields: [
            'item',
            'costCenter',
            'project',
            'quantity',
            'rate',
            'batch',
            'serialNumber',
          ],
          filters: { parent: ['in', returns.map((r) => r.name)] },
          orderBy: 'idx',
          order: 'asc',
        })) as DocValueMap[])
      : [];
    const room = docItems.map((row) =>
      plain(row) ? Math.abs(Number(row.quantity ?? 0)) : 0
    );
    const wanted = back.filter(plain).map((row) => ({
      line: row,
      quantity: Math.abs(Number(row.quantity ?? 0)),
    }));
    const atPrice = (row: DocValueMap) => {
      const rate = this.fyo.pesa(
        String((row.rate as Money)?.store ?? row.rate)
      );
      return { ...row, item: `${String(row.item)}\u0000${rate.store}` };
    };
    const own = allocateToLines(
      docItems.map(atPrice),
      room,
      wanted.map((w) => ({ ...w, line: atPrice(w.line) }))
    );
    const left = room.map((r, i) => r - own.taken[i]);
    const { taken } = allocateToLines(
      docItems,
      left,
      wanted.map((w, i) => ({ ...w, quantity: own.leftover[i] }))
    );
    return left.map((r, i) => r - taken[i]);
  }

  async getReturnDoc(): Promise<StockTransfer | undefined> {
    if (!this.name) {
      return;
    }

    const docData = this.getValidDict(true, true);
    const docItems = docData.items as DocValueMap[];

    if (!docItems) {
      return;
    }

    let returnDocItems: DocValueMap[] = [];

    const returnBalanceItemsQty = await this.fyo.db.getReturnBalanceItemsQty(
      this.schemaName,
      this.name
    );
    // #42 (lead core-task r70 §2d): after a first return, a line without a
    // batch or serial number gets what is left of its own quantity, the
    // earlier returns' lines taken off the lines with their own item, cost
    // centre and project first, then the item's other lines
    // (allocateToLines). The per-item balance gave the item's first line
    // all of it, on that line's centre, and skipped the others.
    const plain = (row: DocValueMap) => !row.batch && !row.serialNumber;
    const leftOnLine = returnBalanceItemsQty
      ? await this.#leftToReturnByLine(docItems, plain)
      : [];
    for (const [i, item] of docItems.entries()) {
      if (returnBalanceItemsQty && plain(item)) {
        // Every line, as before, with what is left of its own quantity (0
        // when it is all back: valuation then refuses more, naming it).
        returnDocItems.push({
          ...item,
          name: undefined,
          quantity: leftOnLine[i] > NOTHING_LEFT ? -leftOnLine[i] : 0,
        });
        continue;
      }

      if (!returnBalanceItemsQty) {
        returnDocItems = docItems;
        returnDocItems.map((row) => {
          row.name = undefined;
          (row.quantity as number) *= -1;
          return row;
        });
        break;
      }

      const isItemExist = !!returnDocItems.filter(
        (balanceItem) => !item.batch && balanceItem.item === item.item
      ).length;

      if (isItemExist) {
        continue;
      }

      const returnedItem: ReturnDocItem | undefined =
        returnBalanceItemsQty[item.item as string];

      let quantity = returnedItem.quantity;
      let serialNumber: string | undefined =
        returnedItem.serialNumbers?.join('\n');

      if (
        item.batch &&
        returnedItem.batches &&
        returnedItem.batches[item.batch as string]
      ) {
        quantity = returnedItem.batches[item.batch as string].quantity;

        if (returnedItem.batches[item.batch as string].serialNumbers) {
          serialNumber =
            returnedItem.batches[item.batch as string].serialNumbers?.join(
              '\n'
            );
        }
      }

      returnDocItems.push({
        ...item,
        serialNumber,
        name: undefined,
        quantity: quantity,
      });
    }

    const returnDocData = {
      ...docData,
      name: undefined,
      date: companyTodayDate(this.fyo),
      items: returnDocItems,
      returnAgainst: docData.name,
    } as DocValueMap;

    const newReturnDoc = this.fyo.doc.getNewDoc(
      this.schema.name,
      returnDocData
    ) as StockTransfer;

    await newReturnDoc.runFormulas();
    return newReturnDoc;
  }
}

async function validateSerialNumberStatus(doc: StockTransfer) {
  if (doc.isCancelled) {
    return;
  }

  for (const { serialNumber, item } of getSerialNumberFromDoc(doc)) {
    const cannotValidate = !(await canValidateSerialNumber(item, serialNumber));
    if (cannotValidate) {
      continue;
    }

    const snDoc = await doc.fyo.doc.getDoc(
      ModelNameEnum.SerialNumber,
      serialNumber
    );

    if (!(snDoc instanceof SerialNumber)) {
      continue;
    }

    const status = snDoc.status ?? 'Inactive';
    const isSubmitted = !!doc.isSubmitted;
    const isReturn = !!doc.returnAgainst;

    if (isSubmitted || isReturn) {
      return;
    }

    if (
      doc.schemaName === ModelNameEnum.PurchaseReceipt &&
      status !== 'Inactive'
    ) {
      throw new ValidationError(
        t`Serial Number ${serialNumber} is not Inactive`
      );
    }

    if (doc.schemaName === ModelNameEnum.Shipment && status !== 'Active') {
      throw new ValidationError(
        t`Serial Number ${serialNumber} is not Active.`
      );
    }
  }
}
