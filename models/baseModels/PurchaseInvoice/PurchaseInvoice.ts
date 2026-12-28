import { Fyo } from 'fyo';
import { Action, ListViewSettings } from 'fyo/model/types';
import { Money } from 'pesa';
import { foreignBaseAmounts } from '../Invoice/foreignInvoice';
import type { IssuedAmount, MadeAmount } from 'models/inventory/receiptUnits';
import { vatGoesToCost, vatInCostOf } from '../Invoice/vatInCost';
import { LedgerPosting } from 'models/Transactional/LedgerPosting';
import { ModelNameEnum } from 'models/types';
import { getInvoiceActions, getTransactionStatusColumn } from '../../helpers';
import { Invoice } from '../Invoice/Invoice';
import { PurchaseInvoiceItem } from '../PurchaseInvoiceItem/PurchaseInvoiceItem';
import { createBatch } from 'models/inventory/helpers';
import { assertCancelCosts } from 'models/inventory/costsTaken';
import {
  ReceiptDiscountPart,
  receiptDiscountParts,
  removeDiscountStock,
  writeDiscountStock,
} from 'models/inventory/receiptDiscount';
import {
  NoteBackPart,
  noteBackParts,
  writeNoteStock,
} from 'models/inventory/receiptBilling';
import {
  assertNoCorrectionStands,
  assertNoDiscountedReturnStands,
} from 'models/inventory/receiptDiscountCorrection';
import {
  assertNoSwapStands,
  isByPlace,
  isHeld,
  isToldByNotes,
  noteSwaps,
  writeSwaps,
} from 'models/inventory/noteSwaps';
import { ReturnsSince } from 'models/inventory/returnsSince';
import type { NoteSwap } from 'models/inventory/noteSwaps';
import {
  BY_NOTES_NEED,
  BY_PRICE_NEED,
  FOREIGN_BILL_NEED,
  INSTEAD_NEED,
  ENTERED_PRICE_NEED,
  needVersion,
  NOTE_WAITS_NEED,
} from 'models/needVersion';
import { assertNoYearMoveStands } from 'models/inventory/yearMoveEntries';

interface GoneTo {
  account: string;
  amount: Money;
  /** The cost centre and project; none on the stock. */
  dims?: { costCenter?: string | null; project?: string | null };
}

/**
 * What of `whole` goes to which account (issues 287, 302): goods in stock made
 * of the units to the stock, units issued to an account to that account, with
 * the cost centre and project of the issue, and the rest to the cost of goods
 * sold, with those of the line.
 */
function goneTo(
  whole: Money,
  { issued = [], made = [] }: { issued?: IssuedAmount[]; made?: MadeAmount[] },
  settings: { stockInHand: string; costOfGoodsSold: string },
  line: PurchaseInvoiceItem
): GoneTo[] {
  const zero = whole.sub(whole);
  const inMade = made.reduce((a, x) => a.add(x.amount), zero);
  const sold = issued.reduce((a, x) => a.sub(x.amount), whole.sub(inMade));
  const all: GoneTo[] = [
    { account: settings.stockInHand, amount: inMade },
    ...issued.map(({ account, amount, costCenter, project }) => ({
      account,
      amount,
      dims: {
        costCenter: costCenter ?? undefined,
        project: project ?? undefined,
      },
    })),
    {
      account: settings.costOfGoodsSold,
      amount: sold,
      dims: { costCenter: line.costCenter, project: line.project },
    },
  ];
  return all.filter((x) => !x.amount.isZero());
}

async function storedDiscountPostedTo(doc: Invoice): Promise<'Goods' | null> {
  const [row] = (await doc.fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
    fields: ['discountPostedTo'],
    filters: { name: doc.name! },
  })) as { discountPostedTo?: string | null }[];
  return row?.discountPostedTo === 'Goods' ? 'Goods' : null;
}

export class PurchaseInvoice extends Invoice {
  items?: PurchaseInvoiceItem[];
  /** Issue 287: its VAT was posted to its lines (Invoice/vatInCost.ts). */
  vatPostedTo?: 'Cost' | null;
  /** Issue 302: its discount went where its goods were (receiptDiscount.ts). */
  discountPostedTo?: 'Goods' | null;
  /**
   * Issue 221: the split of this submit, worked out while it is a draft
   * (beforeSubmit) and posted with it; `submitted` is already stored when
   * afterSubmit posts.
   */
  _receiptParts?: ReceiptDiscountPart[];
  /** Issue 221 S3: a debit note's units back at the receipt's rate. */
  _noteParts?: NoteBackPart[];
  /** Issue 337: what it moves between the lines' goods. */
  _noteSwaps?: NoteSwap[];

  /**
   * Issue 287: `vatPostedTo` is written by the submit's own save only. A
   * posted bill keeps what is stored, and a draft holds none.
   */
  async beforeSync(): Promise<void> {
    await super.beforeSync();
    const posted = this.submitted || this.cancelled;
    this.vatPostedTo = posted && (await vatGoesToCost(this)) ? 'Cost' : null;
    this.discountPostedTo = !posted
      ? null
      : this._receiptParts?.some((p) => !p.raised && !p.discount.isZero())
      ? 'Goods'
      : await storedDiscountPostedTo(this);
  }

  async beforeSubmit(): Promise<void> {
    this._receiptParts = await receiptDiscountParts(this);
    this._noteParts = await noteBackParts(this);
    this._noteSwaps = await noteSwaps(this);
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
    await writeDiscountStock(this, parts);
    const back = this._noteParts ?? [];
    this._noteParts = undefined;
    await writeNoteStock(this, back);
    const swaps = this._noteSwaps ?? [];
    this._noteSwaps = undefined;
    if (swaps.length) await writeSwaps(this, swaps);
    if (isHeld(this)) await needVersion(this.fyo, NOTE_WAITS_NEED);
    if (isToldByNotes(this)) await needVersion(this.fyo, BY_NOTES_NEED);
    if (parts.some((p) => p.byPrice || p.vatByLine))
      await needVersion(this.fyo, BY_PRICE_NEED);
    if (isByPlace(this)) await needVersion(this.fyo, INSTEAD_NEED);
    if (this.isMultiCurrency && parts.length)
      await needVersion(this.fyo, FOREIGN_BILL_NEED);
    if (this._isPricedAsEntered)
      await needVersion(this.fyo, ENTERED_PRICE_NEED);
  }

  /**
   * Issue 221: not while a correction of its discount stands, nor a receipt
   * return that went back at the price less its discount.
   */
  async assertNothingStands(without?: Set<string>): Promise<void> {
    await assertNoCorrectionStands(this);
    // Issue 301: nor while entries move a part of it to a later year.
    await assertNoYearMoveStands(this);
    await assertNoDiscountedReturnStands(this, without);
    // Issue 337: nor a goods return that went by this debit note.
    // Issue 358: or a later document that went by this bill.
    await assertNoSwapStands(this, without);
    // Issue 380: nor any goods return entered after this debit note.
    await ReturnsSince.assertNone(this, without);
    await super.assertNothingStands(without);
  }

  async beforeCancel(): Promise<void> {
    await super.beforeCancel();
    // Issues 221, 287: later goods went out at a cost that counted it.
    await assertCancelCosts(this);
  }

  /** Issue 221: its stock entries go with it (after the reversal read them). */
  async afterCancel(): Promise<void> {
    await super.afterCancel();
    await removeDiscountStock(this);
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
    // Issue 287: VAT the company can't deduct is in the lines, not on 133.
    const inCost = await vatInCostOf(this);
    const withVat = (i: number, base: Money) => {
      const share = inCost?.shares.get(i);
      return share ? base.add(share) : base;
    };
    // Issue 221: a line's discount on goods of the receipt it was made from
    // clears 3389 whole (the receipt's price) and comes off the goods: Cr
    // 1561 for those still in stock, Cr 632 for those already gone.
    const parts = this.isReturn
      ? []
      : this._receiptParts ?? (await receiptDiscountParts(this));
    const noteBack = this.isReturn
      ? this._noteParts ?? (await noteBackParts(this))
      : [];
    const swaps = this._noteSwaps ?? (await noteSwaps(this));
    const movedOn = (i: number) =>
      swaps
        .filter((s) => s.index === i)
        .reduce((a, s) => a.add(s.amount), this.fyo.pesa(0));
    const lowered = new Map<number, Money>();
    for (const p of parts) {
      lowered.set(
        p.index,
        (lowered.get(p.index) ?? this.fyo.pesa(0)).add(p.discount.sub(p.back))
      );
    }
    for (const [i, item] of this.items!.entries()) {
      const amount = posted.lines[i];
      // #42 P2: the line's cost centre and project (an expense row only).
      const dims = { costCenter: item.costCenter, project: item.project };
      if (this.isReturn) {
        // Issue 221 S3: units back at the receipt's rate clear 3389 at it.
        const extra = noteBack
          .filter((p) => p.index === i)
          .reduce((a, p) => a.add(p.toStock).add(p.toSales), this.fyo.pesa(0));
        const moved = extra.add(movedOn(i));
        await posting.credit(
          item.account!,
          m(withVat(i, atRate(amount, fx?.lines[i]))).add(moved),
          undefined,
          undefined,
          dims
        );
        continue;
      }
      // Issue 358: less what goes to the goods kept, for those that went back.
      const more = (lowered.get(i) ?? this.fyo.pesa(0)).sub(movedOn(i));
      await posting.debit(
        item.account!,
        more.isZero()
          ? withVat(i, atRate(amount, fx?.lines[i]))
          : withVat(i, atRate(amount, fx?.lines[i])).add(more),
        undefined,
        undefined,
        dims
      );
    }
    if (noteBack.length) {
      // Issue 221 S3: their discount back where the invoice took it off.
      const settings = this.fyo.singles.InventorySettings;
      for (const p of noteBack) {
        const line = this.items![p.index];
        const stockInHand = settings?.stockInHand as string;
        const costOfGoodsSold = settings?.costOfGoodsSold as string;
        if (!p.toStock.isZero()) await posting.debit(stockInHand, p.toStock);
        for (const x of goneTo(
          p.toSales,
          p,
          { stockInHand, costOfGoodsSold },
          line
        ))
          await posting.debit(
            x.account,
            x.amount,
            undefined,
            undefined,
            x.dims
          );
      }
    }
    for (const s of swaps) {
      const stockInHand = this.fyo.singles.InventorySettings?.stockInHand;
      if (!s.inStock.isZero())
        await posting.debit(stockInHand as string, s.inStock);
      for (const { account, amount, dims } of s.gone)
        await posting.debit(account, amount, undefined, undefined, {
          costCenter: dims.costCenter ?? undefined,
          project: dims.project ?? undefined,
        });
    }
    if (parts.length) {
      const settings = this.fyo.singles.InventorySettings;
      const stockInHand = settings?.stockInHand as string;
      const costOfGoodsSold = settings?.costOfGoodsSold as string;
      for (const p of parts) {
        const line = this.items![p.index];
        if (!p.inStock.isZero()) await posting.credit(stockInHand, p.inStock);
        for (const x of goneTo(
          p.sold,
          p,
          { stockInHand, costOfGoodsSold },
          line
        ))
          await posting.credit(
            x.account,
            x.amount,
            undefined,
            undefined,
            x.dims
          );
      }
    }

    if (this.taxes) {
      for (const [j, tax] of this.taxes.entries()) {
        if (inCost?.rows.has(j)) continue;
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
    // Issue 254: nor is it dropped for want of an account: a draft's posting
    // is refused as its submit is, or an approval would sign it as rounding.
    await this.validateDiscountAccount();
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
