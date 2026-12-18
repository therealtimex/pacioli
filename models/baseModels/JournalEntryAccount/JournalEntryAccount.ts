import { Doc } from 'fyo/model/doc';
import { FiltersMap, FormulaMap } from 'fyo/model/types';
import { Money } from 'pesa';
import {
  foreignCurrencyOf,
  settledForeignInvoice,
} from '../JournalEntry/foreignCurrency';
import {
  defaultCostCenterFor,
  isPostedInDb,
} from 'models/baseModels/CostCenter/dimensions';

export class JournalEntryAccount extends Doc {
  getAutoDebitCredit(type: 'debit' | 'credit') {
    // Pacioli (Spike 04 / WP1.3): the entry sets foreign-currency lines and
    // the generated exchange-difference line.
    // Issue 229: and the generated lines moving an invoice's held tax.
    if (
      (this.currency && !this.fxAdjustment) ||
      this.isExchangeDifference ||
      this.heldTaxOf
    ) {
      return;
    }

    const currentValue = this.get(type) as Money;
    if (!currentValue.isZero()) {
      return;
    }

    const otherType = type === 'debit' ? 'credit' : 'debit';
    const otherTypeValue = this.get(otherType) as Money;
    if (!otherTypeValue.isZero()) {
      return this.fyo.pesa(0);
    }

    const totalType = this.parentdoc!.getSum('accounts', type, false) as Money;
    const totalOtherType = this.parentdoc!.getSum(
      'accounts',
      otherType,
      false
    ) as Money;

    if (totalType.lt(totalOtherType)) {
      return totalOtherType.sub(totalType);
    }
  }

  formulas: FormulaMap = {
    // Pacioli (#42 P2): the line's own cost centre, else its account's
    // default (an income or expense account only); never changed once the
    // entry is posted (a cancel's save re-runs formulas, see below).
    costCenter: {
      formula: async () => {
        // #42 P3: a closing entry zeroes each account as a whole, so its
        // lines take no default (an account's default would put the
        // whole account's close in one centre).
        if (
          this.costCenter ||
          this.parentdoc?.entryType === 'Closing Entry' ||
          (await isPostedInDb(this.parentdoc))
        ) {
          return undefined;
        }
        return (
          (await defaultCostCenterFor(this.fyo, {
            account: this.account as string | undefined,
            hasAccount: true,
          })) ?? undefined
        );
      },
      dependsOn: ['account'],
    },
    // Pacioli (#5): a line settling a foreign-currency invoice is in the
    // invoice's currency, as the entry sets it (foreignCurrency.ts
    // applyForeignCurrency). Every save re-runs this formula, also a cancel's,
    // when the entry no longer re-applies its rules (stored as submitted);
    // the account's currency (none) there changed the posted content, and
    // the cancel no longer matched its approval.
    currency: {
      formula: async () => {
        if (this.isExchangeDifference) {
          return null;
        }

        const invoice = await settledForeignInvoice(this.fyo, {
          account: this.account as string | undefined,
          referenceType: this.referenceType,
          referenceName: this.referenceName,
        });
        if (invoice) {
          return invoice.currency;
        }

        return await foreignCurrencyOf(this.fyo, this.account as string);
      },
      dependsOn: ['account', 'referenceType', 'referenceName'],
    },
    // Spike 05 r3: setting the debit or credit of a foreign line without a
    // rate sets its company amount (the entry then posts it; see
    // foreignCurrency.ts). Never on a full re-run of the formulas, which
    // would read back the posted amount.
    transactionAmount: {
      formula: (changed?: string) => {
        if (changed !== 'debit' && changed !== 'credit') {
          return;
        }

        if (
          !this.currency ||
          this.fxAdjustment ||
          this.isExchangeDifference ||
          Number(this.exchangeRate ?? 0) > 0
        ) {
          return;
        }

        const value = this.get(changed) as Money;
        return value && !value.isZero() ? value : undefined;
      },
      dependsOn: ['debit', 'credit'],
    },
    debit: {
      formula: () => this.getAutoDebitCredit('debit'),
    },
    credit: {
      formula: () => this.getAutoDebitCredit('credit'),
    },
  };

  static filters: FiltersMap = {
    account: () => ({ isGroup: false }),
  };
}
