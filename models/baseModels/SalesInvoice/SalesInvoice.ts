import { companyTodaySync } from 'models/companyTimeZone';
import { Fyo, t } from 'fyo';
import { Action, ListViewSettings, ValidationMap } from 'fyo/model/types';
import { foreignBaseAmounts } from '../Invoice/foreignInvoice';
import { LedgerPosting } from 'models/Transactional/LedgerPosting';
import { ModelNameEnum } from 'models/types';
import {
  getInvoiceActions,
  getReturnLoyaltyPoints,
  getTransactionStatusColumn,
  loyaltyAmountOf,
} from '../../helpers';
import { Invoice } from '../Invoice/Invoice';
import { SalesInvoiceItem } from '../SalesInvoiceItem/SalesInvoiceItem';
import { LoyaltyProgram } from '../LoyaltyProgram/LoyaltyProgram';
import { DocValue } from 'fyo/core/types';
import { ValidationError } from 'fyo/utils/errors';
import { Money } from 'pesa';
import { Doc } from 'fyo/model/doc';
import { isStoredSubmitted } from '../Invoice/addressSnapshot';
import { assertLoyaltyRedemptionCovered } from 'models/helpers';
import { storedCalendarDate, toCalendarDate } from 'utils/dates';
import { assertUnitOwner } from 'models/hoa/invoiceUnit';

export class SalesInvoice extends Invoice {
  items?: SalesInvoiceItem[];

  /**
   * Pacioli (#104 P3a): an invoice naming a unit bills the unit owner on
   * its date (Product/UX words-104 W5), so the unit's ledger and the
   * party's never disagree. A return keeps its invoice's party.
   */
  async validate() {
    await super.validate();
    await assertUnitOwner(this);
  }

  async buildPosting() {
    const exchangeRate = this.exchangeRate ?? 1;
    const posting: LedgerPosting = new LedgerPosting(this, this.fyo);
    // Pacioli (Spike 03 / WP1.1): a return's amounts are negative; it posts
    // their magnitudes in the reversed direction (see returnMagnitude).
    const m = (amount: Money) => this.returnMagnitude(amount);
    if (this.isReturn) {
      await posting.credit(this.account!, m(this.baseGrandTotal!));
    } else {
      await posting.debit(this.account!, this.baseGrandTotal!);
    }

    // Pacioli (Spike 04 r2, lead decision 4): a Vietnam company's line
    // discounts reduce the line's amount (Invoice.getPostedLineAmounts).
    // #122: the tax base state the posted amounts read (taxBase.ts).
    const state = await this.loadTaxBase();
    const posted = this.getPostedLineAmounts();
    // Pacioli (#5): a foreign invoice posts each row at round(amount × rate),
    // and baseGrandTotal is their sum (foreignInvoice.ts).
    const fx = this.isMultiCurrency ? foreignBaseAmounts(this) : null;
    const atRate = (amount: Money, base: Money | undefined) =>
      fx && base ? base : amount.mul(exchangeRate);
    for (const [i, item] of this.items!.entries()) {
      const amount = posted.lines[i];
      // #42 P2: the line's cost centre and project (an income row only);
      // #90 (core2 r169b): its donor restriction, the same way.
      const dims = {
        costCenter: item.costCenter,
        project: item.project,
        donorRestriction: item.donorRestriction as string | undefined,
      };
      if (this.isReturn) {
        await posting.debit(
          item.account!,
          m(atRate(amount, fx?.lines[i])),
          undefined,
          undefined,
          dims
        );
        continue;
      }
      await posting.credit(
        item.account!,
        atRate(amount, fx?.lines[i]),
        undefined,
        undefined,
        dims
      );
    }

    if (this.redeemLoyaltyPoints) {
      const loyaltyProgramDoc = (await this.fyo.doc.getDoc(
        ModelNameEnum.LoyaltyProgram,
        this.loyaltyProgram
      )) as LoyaltyProgram;

      // Task ly1 (Refs #176): a posted sale's, as it posted; less the tax the
      // points carve out of themselves (#122), which is on the tax rows.
      // Issue 201: a return gives its share back, on the other side.
      const old = this.isOldPointsReturn;
      const loyaltyAmount = old
        ? this.fyo.pesa(await getReturnLoyaltyPoints(this))
        : await this.pointsRowAmount();

      // Pacioli: the stored account the approval signed (postedAccounts.ts).
      await posting[this.isReturn && !old ? 'credit' : 'debit'](
        this.loyaltyExpenseAccount ||
          (loyaltyProgramDoc.expenseAccount as string),
        loyaltyAmount
      );
    }

    if (this.taxes) {
      for (const [j, tax] of this.taxes.entries()) {
        if (this.isReturn) {
          await posting.debit(
            tax.account!,
            m(atRate(tax.amount!, fx?.taxes[j]))
          );
          continue;
        }
        await posting.credit(tax.account!, atRate(tax.amount!, fx?.taxes[j]));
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
        await posting.credit(
          discountAccount,
          atRate(discountAmount, fx ? m(fx.discount) : undefined)
        );
      } else {
        await posting.debit(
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

  validations: ValidationMap = {
    loyaltyPoints: async (value: DocValue) => {
      if (!this.redeemLoyaltyPoints || this.isSubmitted || this.isReturn) {
        return;
      }
      // Pacioli (#16, agent-dev r8): the balance check is for a redemption
      // being made. A document stored as submitted (being cancelled, or
      // re-saved after posting) redeemed when it posted; its cancel gives
      // the points back. isSubmitted is false while cancelling (it is
      // submitted && !cancelled), so the stored state decides.
      if (await isStoredSubmitted(this)) {
        return;
      }

      if ((value as number) <= 0) {
        throw new ValidationError(t`Points must be greather than 0`);
      }

      // Pacioli (#16): covered on the invoice's date once every posted
      // redemption, earlier or later, is replayed with it; points expired
      // on or before that date do not count.
      await assertLoyaltyRedemptionCovered(this.fyo, {
        party: this.party as string,
        invoice: (this.name as string) ?? '',
        date:
          toCalendarDate(this.date as Date | string) ??
          companyTodaySync(this.fyo),
        points: value as number,
        // Pacioli (#21): the session's other pending redemptions count.
        pendingSession: (this.tillSession as string | undefined) || undefined,
      });

      const loyaltyProgramDoc = (await this.fyo.doc.getDoc(
        ModelNameEnum.LoyaltyProgram,
        this.loyaltyProgram
      )) as LoyaltyProgram;
      // Pacioli (#60, lead): the program's end is judged by the invoice's
      // date, not today, and a redemption dated after it is refused
      // (Frappe Books returned here, skipping the check below).
      const toDate = storedCalendarDate(
        loyaltyProgramDoc?.toDate as Date | string
      );
      const invoiceDate = storedCalendarDate(this.date as Date | string);
      if (toDate && invoiceDate && invoiceDate > toDate) {
        throw new ValidationError(
          `Loyalty program ${
            this.loyaltyProgram as string
          } ended on ${toDate}; points are not redeemed on an invoice dated ${invoiceDate}`
        );
      }

      if (!this?.grandTotal) {
        return;
      }

      // r103: the same rounded amount the grand total and the ledger use. A
      // waiting till sale's points are worth what they were when it was rung
      // up (#178).
      const waiting =
        value === this.loyaltyPoints
          ? await this.waitingTillValue()
          : undefined;
      const loyaltyPoint =
        waiting ??
        loyaltyAmountOf(
          this.fyo,
          (value as number) || 0,
          (loyaltyProgramDoc?.conversionFactor as number) || 0
        );

      if (!this.isReturn) {
        await this.loadTaxBase();
        const totalDiscount = this.getTotalDiscount();
        // What the points can pay: the goods with their tax, before the points.
        // #122: the tax rows are less what the discount and the points carve;
        // the amount before the points is not. Points that pay for the whole
        // sale carve all its tax, so no tax row is left (issue 201): the carve
        // comes back then too. Without tax rows the goods keep their sign: a
        // sale below nothing takes no points.
        const rows = (this.taxes ?? []) as Doc[];
        const goods = this.netTotal as Money;
        const baseGrandTotal = rows
          .reduce(
            (sum, row) => sum.add((row.amount as Money).abs()),
            rows.length ? goods.abs() : goods
          )
          .sub(totalDiscount)
          .add(this.taxBaseState.carve.discount)
          .add(this.taxBaseState.carve.loyalty);

        if (baseGrandTotal.lt(loyaltyPoint)) {
          throw new ValidationError(
            t`no need ${value as number} points to purchase this item`
          );
        }
      }
    },
  };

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
    return getInvoiceActions(fyo, ModelNameEnum.SalesInvoice);
  }
}
