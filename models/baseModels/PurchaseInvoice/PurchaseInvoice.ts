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
      await posting.debit(
        item.account!,
        atRate(amount, fx?.lines[i]),
        undefined,
        undefined,
        dims
      );
    }

    if (this.taxes) {
      for (const [j, tax] of this.taxes.entries()) {
        if (this.isReturn) {
          await posting.credit(tax.account!, m(atRate(tax.amount!, fx?.taxes[j])));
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
        await posting.debit(discountAccount, atRate(discountAmount, fx ? m(fx.discount) : undefined));
      } else {
        await posting.credit(discountAccount, atRate(discountAmount, fx ? m(fx.discount) : undefined));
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
