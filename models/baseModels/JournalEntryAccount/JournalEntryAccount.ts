import { Doc } from 'fyo/model/doc';
import { FiltersMap, FormulaMap } from 'fyo/model/types';
import { Money } from 'pesa';
import { foreignCurrencyOf } from '../JournalEntry/foreignCurrency';

export class JournalEntryAccount extends Doc {
  getAutoDebitCredit(type: 'debit' | 'credit') {
    // Pacioli (Spike 04 / WP1.3): the entry sets foreign-currency lines and
    // the generated exchange-difference line.
    if ((this.currency && !this.fxAdjustment) || this.isExchangeDifference) {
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
    currency: {
      formula: async () => {
        if (this.isExchangeDifference) {
          return null;
        }

        return await foreignCurrencyOf(this.fyo, this.account as string);
      },
      dependsOn: ['account'],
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
