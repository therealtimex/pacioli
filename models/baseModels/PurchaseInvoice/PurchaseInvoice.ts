import { Fyo } from 'fyo';
import { Action, ListViewSettings } from 'fyo/model/types';
import { Money } from 'pesa';
import { LedgerPosting } from 'models/Transactional/LedgerPosting';
import { ModelNameEnum } from 'models/types';
import { getInvoiceActions, getTransactionStatusColumn } from '../../helpers';
import { Invoice } from '../Invoice/Invoice';
import { PurchaseInvoiceItem } from '../PurchaseInvoiceItem/PurchaseInvoiceItem';
import { createBatch } from 'models/inventory/helpers';

export class PurchaseInvoice extends Invoice {
  items?: PurchaseInvoiceItem[];

  async beforeSubmit(): Promise<void> {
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

  async getPosting() {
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
    const posted = this.getPostedLineAmounts();
    for (const [i, item] of this.items!.entries()) {
      const amount = posted.lines[i];
      if (this.isReturn) {
        await posting.credit(item.account!, m(amount.mul(exchangeRate)));
        continue;
      }
      await posting.debit(item.account!, amount.mul(exchangeRate));
    }

    if (this.taxes) {
      for (const tax of this.taxes) {
        if (this.isReturn) {
          await posting.credit(tax.account!, m(tax.amount!.mul(exchangeRate)));
          continue;
        }
        await posting.debit(tax.account!, tax.amount!.mul(exchangeRate));
      }
    }

    const discountAmount = m(posted.discount);
    const discountAccount = this.fyo.singles.AccountingSettings
      ?.discountAccount as string | undefined;
    if (discountAccount && discountAmount.isPositive()) {
      if (this.isReturn) {
        await posting.debit(discountAccount, discountAmount.mul(exchangeRate));
      } else {
        await posting.credit(discountAccount, discountAmount.mul(exchangeRate));
      }
    }

    if (this.isReturn) {
      await posting.moveNegativesToOtherSide();
    }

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
