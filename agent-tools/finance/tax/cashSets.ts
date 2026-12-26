/**
 * The accounts that pay a tax (§4.4): the cash forecast's, so that payments
 * and cash agree, and those whose type says bank or cash.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { cashFlowData } from 'reports/statements/cashFlow';
import type { CashSets } from './common';

export async function cashSetsOf(
  fyo: Fyo,
  asOf: string,
  cash?: { cashAccounts: string[] }
): Promise<CashSets> {
  const { cashAccounts } =
    cash ?? (await cashFlowData(fyo, [{ fromDate: asOf, toDate: asOf }]));
  const typed = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { accountType: ['in', ['Bank', 'Cash']] } as never,
  })) as { name: string }[];
  return {
    cash: new Set(cashAccounts),
    bankOrCash: new Set(typed.map((a) => a.name)),
  };
}
