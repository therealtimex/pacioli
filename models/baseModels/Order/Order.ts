/**
 * Pacioli (#47, lead core2-task r15/r16/r28): sales and purchase orders.
 *
 * An order never posts (`Order` is not submittable). It is written as a
 * draft, then moved through its status only by the actions in
 * orderActions.ts (confirm, amend, close, cancel), each recorded as an
 * AuditRecord. Once an order has left `draft`, a plain save is refused: its
 * lines change only through `amendOrder`.
 *
 * Totals follow the invoice's rules (line amount = rate × quantity in the
 * stock unit, rounded to the currency's minor unit; taxes per account, and
 * per rate in Vietnam), so invoicing an order never re-prices it. Orders
 * carry no discounts.
 */
import { DocValue, DocValueMap } from 'fyo/core/types';
import { Doc } from 'fyo/model/doc';
import {
  FormulaMap,
  ListViewSettings,
  ReadOnlyMap,
  ValidationMap,
} from 'fyo/model/types';
import { ValidationError } from 'fyo/utils/errors';
import { getPostingGate } from 'models/posting/gate';
import { ModelNameEnum } from 'models/types';
import { Money } from 'pesa';
import { getCurrencyMinorUnit, roundHalfAwayFromZero } from 'utils/currency';
import { Tax } from '../Tax/Tax';
import type { InvoiceTaxItem, TaxDetail } from '../Invoice/Invoice';
import { TaxSummary } from '../TaxSummary/TaxSummary';
import { OrderError } from './orderDocuments';
import { isVietnamCompany, taxRowKey } from '../Invoice/vietnamInvoice';
import type { OrderItem } from './OrderItem';
import { assertLineDimensions } from '../CostCenter/dimensions';
import { assertTaxSides } from '../Tax/wrongSide';

export type OrderStatus = 'draft' | 'confirmed' | 'closed' | 'cancelled';

/** Set by orderActions.ts while it writes; a plain save never has it. */
const STATUS_PERMIT = Symbol('pacioli.orderStatusPermit');

export function withOrderPermit<T>(order: Order, fn: () => Promise<T>) {
  (order as unknown as Record<symbol, boolean>)[STATUS_PERMIT] = true;
  return fn().finally(() => {
    delete (order as unknown as Record<symbol, boolean>)[STATUS_PERMIT];
  });
}

export abstract class Order extends Doc {
  party?: string;
  date?: Date | string;
  expectedDate?: Date | string;
  status?: OrderStatus;
  statusReason?: string;
  currency?: string;
  exchangeRate?: number;
  items?: OrderItem[];
  netTotal?: Money;
  taxes?: TaxSummary[];
  grandTotal?: Money;
  paymentTermDays?: number;
  terms?: string;

  _taxes: Record<string, Tax> = {};

  get isSales() {
    return this.schemaName === ModelNameEnum.SalesOrder;
  }

  /** The invoice an order makes: SalesInvoice or PurchaseInvoice. */
  get invoiceSchemaName() {
    return this.isSales
      ? ModelNameEnum.SalesInvoice
      : ModelNameEnum.PurchaseInvoice;
  }

  /** The stock transfer an order makes: Shipment or PurchaseReceipt. */
  get transferSchemaName() {
    return this.isSales
      ? ModelNameEnum.Shipment
      : ModelNameEnum.PurchaseReceipt;
  }

  get companyCurrency() {
    return (this.fyo.singles.SystemSettings?.currency as string) ?? 'USD';
  }

  /**
   * Issue 190: the lines as loaded or just saved are saved lines. Frappe
   * Books leaves every child `notInserted`, so a line's formulas (OrderItem)
   * took it for a new one and filled its rate, tax and factor again.
   */
  override async _syncValues(data: DocValueMap) {
    await super._syncValues(data);
    for (const line of this.items ?? []) {
      line._notInserted = false;
    }
  }

  get hasStatusPermit() {
    return !!(this as unknown as Record<symbol, boolean>)[STATUS_PERMIT];
  }

  /** Round half away from zero to the order currency's minor unit. */
  roundToMinorUnit(amount: Money): Money {
    const decimals = getCurrencyMinorUnit(
      this.currency || this.companyCurrency
    )?.decimals;
    return decimals === undefined
      ? amount
      : roundHalfAwayFromZero(amount, decimals);
  }

  async getTax(tax: string) {
    this._taxes[tax] ??= (await this.fyo.doc.getDoc('Tax', tax)) as Tax;
    return this._taxes[tax];
  }

  /**
   * Task pr1 (Refs #175): each line's template rows, with the amount taxed
   * and its tax, unrounded, in the shape of Invoice.getTaxItems (an order
   * carries no discounts, so a line is taxed on its whole amount). A tax
   * row below is one per account outside Vietnam, with one line's rate when
   * its lines' rates differ; a reader that shows a rate takes it from here
   * (agent-tools/taxRowRates.ts). computeTaxes sums these same items.
   */
  async getTaxItems(): Promise<InvoiceTaxItem[]> {
    const items: InvoiceTaxItem[] = [];
    for (const item of this.items ?? []) {
      if (!item.tax || !item.amount) {
        continue;
      }
      const tax = await this.getTax(item.tax);
      for (const details of (tax.details ?? []) as TaxDetail[]) {
        items.push({
          details,
          fullAmount: item.amount,
          taxAmount: item.amount.mul(details.rate / 100),
        });
      }
    }
    return items;
  }

  /** The tax rows, keyed as an invoice keys them; rounded per row. */
  async computeTaxes() {
    const perRate = isVietnamCompany(this.fyo);
    const rows = new Map<
      string,
      { account: string; rate: number; amount: Money }
    >();
    for (const { details, taxAmount } of await this.getTaxItems()) {
      const { account, rate } = details;
      const k = taxRowKey(perRate, account, rate);
      const row = rows.get(k) ?? {
        account,
        rate,
        amount: this.fyo.pesa(0),
      };
      row.amount = row.amount.add(taxAmount);
      rows.set(k, row);
    }
    return [...rows.values()].map((r) => ({
      ...r,
      amount: this.roundToMinorUnit(r.amount),
    }));
  }

  formulas: FormulaMap = {
    currency: {
      formula: () => this.currency || this.companyCurrency,
    },
    netTotal: {
      formula: () => this.getSum('items', 'amount', false),
      dependsOn: ['items'],
    },
    taxes: {
      formula: async () => await this.computeTaxes(),
      dependsOn: ['items'],
    },
    grandTotal: {
      formula: async () =>
        (await this.computeTaxes())
          .map((t) => t.amount)
          .reduce(
            (a, b) => a.add(b),
            this.getSum('items', 'amount', false) as Money
          ),
      dependsOn: ['items'],
    },
  };

  validations: ValidationMap = {
    exchangeRate: (value: DocValue) => {
      if (value !== undefined && value !== null && Number(value) <= 0) {
        throw new ValidationError(
          this.fyo.t`An exchange rate must be above zero.`
        );
      }
    },
  };

  readOnly: ReadOnlyMap = {
    party: () => this.status !== undefined && this.status !== 'draft',
  };

  async validate() {
    // #42 (lead core2-task r86): a line's cost centre and project, as an
    // invoice's are, at every save; a line stored unchanged is left alone,
    // so an order saved before on a centre since made a group or disabled
    // still confirms, closes and cancels. An amendment's new line is
    // checked.
    await assertLineDimensions(this);
    // Closing and cancelling don't save the order (orderActions.ts), so they
    // stay open to one saved with a zero line.
    this.assertLineQuantities();
    // An order already confirmed keeps its lines (orderActions.ts checks what
    // a confirm or an amendment sets), so an old one is never stuck.
    if (this.hasStatusPermit) {
      return;
    }
    if (this.notInserted) {
      if ((this.status ?? 'draft') !== 'draft') {
        throw new ValidationError(
          this.fyo
            .t`A new order is a draft; its status changes only by confirming, amending, closing or cancelling it.`
        );
      }
      await this.assertPartyCurrency();
      await assertTaxSides(this);
      return;
    }
    const stored = (await this.fyo.getValue(
      this.schemaName,
      this.name!,
      'status'
    )) as OrderStatus | undefined;
    if (stored !== 'draft' || this.status !== 'draft') {
      throw new ValidationError(
        this.fyo.t`Order ${this.name!} is ${
          stored ?? 'unknown'
        }: it changes only by amending, closing or cancelling it.`
      );
    }
    // The stored row, not fyo.getValue: that reads the cached document,
    // which may be this very instance.
    const row = (
      (await this.fyo.db.getAllRaw(this.schemaName, {
        fields: ['party', 'currency'],
        filters: { name: this.name! },
      })) as { party?: unknown; currency?: unknown }[]
    )[0];
    if (
      !row ||
      (row.party ?? null) !== (this.party ?? null) ||
      (row.currency ?? null) !== (this.currency ?? null)
    ) {
      await this.assertPartyCurrency();
    }
    // Issue 261: each line's tax is for this order's side.
    await assertTaxSides(this);
  }

  /**
   * Issue 190: a line in a unit its item has no conversion for comes to a
   * quantity of 0, so the order's total would be wrong. Refused when a
   * draft is saved, and when an order is confirmed or amended.
   */
  assertLineQuantities() {
    const messages: string[] = [];
    for (const [i, line] of (this.items ?? []).entries()) {
      if (!line.item || Number(line.quantity) > 0) {
        continue;
      }
      const unit = line.unit ?? '';
      messages.push(
        line.transferUnit && line.transferUnit !== line.unit
          ? this.fyo.t`Row ${i + 1}: item ${
              line.item
            } has no conversion for the unit ${
              line.transferUnit
            }. Add it to the item's unit conversions, or enter the line in ${unit}.`
          : this.fyo.t`An order line's quantity must be above zero.`
      );
    }
    if (messages.length) {
      throw new ValidationError(messages.join(' '));
    }
  }

  /**
   * Pacioli (#61, lead core2-task r60): an order is in its party's currency
   * (the party's, else the company's), the currency its invoices are made
   * in, so one that isn't is refused where it is made: none of its invoices
   * could be drafted (draftInvoiceFromOrder refuses CURRENCY_MISMATCH).
   * Asked of a new order, and of a draft's save that changes its party or
   * currency; an order saved before is not judged again otherwise.
   */
  async assertPartyCurrency() {
    if (!this.party) {
      return;
    }
    const company = this.companyCurrency;
    const orderCurrency = this.currency || company;
    const partyCurrency =
      ((await this.fyo.getValue(
        ModelNameEnum.Party,
        this.party,
        'currency'
      )) as string | undefined) || company;
    if (orderCurrency === partyCurrency) {
      return;
    }
    throw new OrderError(
      'CURRENCY_MISMATCH',
      this.fyo
        .t`This order is in ${orderCurrency}, and ${this.party} is invoiced in ${partyCurrency}: none of its invoices could be made. Nothing was saved; make the order in ${partyCurrency}.`
    );
  }

  /** #53: a deleted order's open confirm approvals lapse. */
  async afterDelete() {
    await super.afterDelete();
    await getPostingGate(this.fyo)?.orderClosed?.(
      this.fyo,
      { schemaName: this.schemaName, name: this.name! },
      'deleted'
    );
  }

  static getListViewSettings(): ListViewSettings {
    return {
      columns: ['name', 'party', 'date', 'status', 'grandTotal'],
    };
  }
}
