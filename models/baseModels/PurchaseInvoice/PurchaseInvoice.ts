import { Fyo } from 'fyo';
import { Action, ListViewSettings } from 'fyo/model/types';
import { Money } from 'pesa';
import { foreignBaseAmounts } from '../Invoice/foreignInvoice';
import { LedgerPosting } from 'models/Transactional/LedgerPosting';
import { ModelNameEnum } from 'models/types';
import { getInvoiceActions, getTransactionStatusColumn } from '../../helpers';
import { Invoice } from '../Invoice/Invoice';
import { PurchaseInvoiceItem } from '../PurchaseInvoiceItem/PurchaseInvoiceItem';
import { createBatch } from 'models/inventory/helpers';
import {
  ReceiptDiscountPart,
  receiptDiscountParts,
} from 'models/inventory/receiptDiscount';

export class PurchaseInvoice extends Invoice {
  items?: PurchaseInvoiceItem[];
  /**
   * Issue 221: the split of this submit, worked out while it is a draft
   * (beforeSubmit) and posted with it; `submitted` is already stored when
   * afterSubmit posts.
   */
  _receiptParts?: ReceiptDiscountPart[];

  async beforeSubmit(): Promise<void> {
    this._receiptParts = await receiptDiscountParts(this);
    await super.beforeSubmit();

    if (this.isReturn) {
      return;
    }

    const batchesToCreate: { item: string; batch: string }[] = [];

    for (const item of this.items ?? []) {
      if (!item.item || !item.batch) {
        continue;
      }

      const hasBatch = await this.fyo.getValue(
        ModelNameEnum.Item,
        item.item,
        'hasBatch'
      );

      if (hasBatch) {
        batchesToCreate.push({
          item: item.item,
          batch: item.batch,
        });
      }
    }

    for (const { item, batch } of batchesToCreate) {
      await createBatch(this.fyo, item, batch);
    }
  }

  /**
   * Issue 221: the part of the discount on goods of the receipt still in
   * stock lowers them: a stock ledger entry of no quantity and that value,
   * on the receipt's lot's last units (models/inventory/valuation.ts,
   * Valuer.lower). Made with the posting, in one transaction.
   */
  async afterSubmit(): Promise<void> {
    await super.afterSubmit();
    const parts = this._receiptParts ?? [];
    this._receiptParts = undefined;
    for (const p of parts) {
      if (p.inStock.isZero() || !p.left) continue;
      const entry = this.fyo.doc.getNewDoc(ModelNameEnum.StockLedgerEntry, {
        date: this.date,
        item: p.item,
        location: p.location,
        batch: p.batch || null,
        serialNumber: null,
        quantity: 0,
        rate: this.fyo.pesa(0),
        value: p.inStock.neg(),
        lots: JSON.stringify([
          {
            source: `${ModelNameEnum.PurchaseReceipt}:${p.receipt}`,
            quantity: p.left,
          },
        ]),
        referenceType: this.schemaName,
        referenceName: this.name,
      });
      await entry.sync();
    }
  }

  /** Issue 221: its stock entries go with it (after the reversal read them). */
  async afterCancel(): Promise<void> {
    await super.afterCancel();
    await this.fyo.db.deleteAll(ModelNameEnum.StockLedgerEntry, {
      referenceType: this.schemaName,
      referenceName: this.name!,
    });
  }

  async buildPosting() {
    const exchangeRate = this.exchangeRate ?? 1;
    const posting: LedgerPosting = new LedgerPosting(this, this.fyo);
    // Pacioli (Spike 03 / WP1.1): a return's amounts are negative; it posts
    // their magnitudes in the reversed direction (see returnMagnitude).
    const m = (amount: Money) => this.returnMagnitude(amount);
    if (this.isReturn) {
      await posting.debit(this.account!, m(this.baseGrandTotal!));
    } else {
      await posting.credit(this.account!, this.baseGrandTotal!);
    }

    // Pacioli (Spike 04 r2, lead decision 4): a Vietnam company's line
    // discounts reduce the line's amount (Invoice.getPostedLineAmounts).
    // #122: the tax base state the posted amounts read (taxBase.ts).
    await this.loadTaxBase();
    const posted = this.getPostedLineAmounts();
    // Pacioli (#5): a foreign invoice posts each row at round(amount × rate),
    // and baseGrandTotal is their sum (foreignInvoice.ts).
    const fx = this.isMultiCurrency ? foreignBaseAmounts(this) : null;
    const atRate = (amount: Money, base: Money | undefined) =>
      fx && base ? base : amount.mul(exchangeRate);
    // Issue 221: a line's discount on goods of the receipt it was made from
    // clears 3389 whole (the receipt's price) and comes off the goods: Cr
    // 1561 for those still in stock, Cr 632 for those already gone.
    const parts = this.isReturn
      ? []
      : this._receiptParts ?? (await receiptDiscountParts(this));
    const lowered = new Map<number, Money>();
    for (const p of parts) {
      lowered.set(
        p.index,
        (lowered.get(p.index) ?? this.fyo.pesa(0)).add(p.discount)
      );
    }
    for (const [i, item] of this.items!.entries()) {
      const amount = posted.lines[i];
      // #42 P2: the line's cost centre and project (an expense row only).
      const dims = { costCenter: item.costCenter, project: item.project };
      if (this.isReturn) {
        await posting.credit(
          item.account!,
          m(atRate(amount, fx?.lines[i])),
          undefined,
          undefined,
          dims
        );
        continue;
      }
      const discount = lowered.get(i);
      await posting.debit(
        item.account!,
        discount
          ? atRate(amount, fx?.lines[i]).add(discount)
          : atRate(amount, fx?.lines[i]),
        undefined,
        undefined,
        dims
      );
    }
    if (parts.length) {
      const settings = this.fyo.singles.InventorySettings;
      const stockInHand = settings?.stockInHand as string;
      const costOfGoodsSold = settings?.costOfGoodsSold as string;
      for (const p of parts) {
        const line = this.items![p.index];
        const dims = { costCenter: line.costCenter, project: line.project };
        if (!p.inStock.isZero()) await posting.credit(stockInHand, p.inStock);
        if (!p.sold.isZero()) {
          await posting.credit(
            costOfGoodsSold,
            p.sold,
            undefined,
            undefined,
            dims
          );
        }
      }
    }

    if (this.taxes) {
      for (const [j, tax] of this.taxes.entries()) {
        if (this.isReturn) {
          await posting.credit(
            tax.account!,
            m(atRate(tax.amount!, fx?.taxes[j]))
          );
          continue;
        }
        await posting.debit(tax.account!, atRate(tax.amount!, fx?.taxes[j]));
      }
    }

    const discountAmount = m(posted.discount);
    // Pacioli: the account stored on the invoice (postedAccounts.ts), which
    // the approval signed; master data for one posted before it was kept.
    const discountAccount =
      this.discountAccount ||
      (this.fyo.singles.AccountingSettings?.discountAccount as
        | string
        | undefined);
    // Task w1216 (ld1 follow-up 1): a discount that comes out the other way
    // round (a completing note debiting back what an earlier note took too
    // much of) is posted too; moveNegativesToOtherSide puts it on its side.
    // It was dropped, and the round-off row took it.
    if (discountAccount && !discountAmount.isZero()) {
      if (this.isReturn) {
        await posting.debit(
          discountAccount,
          atRate(discountAmount, fx ? m(fx.discount) : undefined)
        );
      } else {
        await posting.credit(
          discountAccount,
          atRate(discountAmount, fx ? m(fx.discount) : undefined)
        );
      }
    }

    // Pacioli (#54 item 3, lead core2-task r30): every invoice posts
    // magnitudes, not only a return: a negative-rate tax (a rebate) posted
    // Cr -10 on an invoice; it posts Dr 10. An invoice with a negative
    // amount posts differently from before, so a pending approval of one
    // goes stale and is approved again.
    await posting.moveNegativesToOtherSide();

    await posting.makeRoundOffEntry();
    return posting;
  }

  static getListViewSettings(): ListViewSettings {
    return {
      columns: [
        'name',
        getTransactionStatusColumn(),
        'party',
        'date',
        'baseGrandTotal',
        'outstandingAmount',
      ],
    };
  }

  static getActions(fyo: Fyo): Action[] {
    return getInvoiceActions(fyo, ModelNameEnum.PurchaseInvoice);
  }
}
