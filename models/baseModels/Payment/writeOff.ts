/**
 * Pacioli (Spike 05 / WP1.2, posting change authorised by the brief): the
 * side of a payment's write-off.
 *
 * A payment settles `amount` with the party (its `for` rows add up to it);
 * `writeoff` is the part of it that does not move through the bank, so the
 * money is `amountPaid = amount − writeoff`. The posting moves the cash
 * account once, by that money, and puts the write-off on its account:
 *
 * - cash is `paymentAccount` (a receipt): Dr cash `amountPaid`, Dr write-off
 *   (an expense), Cr party `amount`;
 * - cash is `account` (a payment out): Dr party `amount`, Cr cash
 *   `amountPaid`, Cr write-off.
 *
 * Written off in full, no money moved and cash has no row. Until issue 263
 * the whole `amount` went through cash and the write-off came back out of
 * it (Dr cash `amount`, Cr cash `writeoff`): the same balance, both
 * movements too high. Payments posted so keep their rows.
 *
 * The party's account moves by the full `amount`, so after a fully allocated
 * payment the invoice's outstanding and the party's ledger balance are both 0.
 *
 * Upstream chose the branch by `paymentType` and had the two branches the
 * wrong way round, so a Receive debited the party's account and credited the
 * write-off account (Spike 04 report, risk 5), and Pay mirrored it. The cash
 * side is read from the accounts' types, as for the rest of the posting
 * (upstream's paymentType formula followed the party's role, not the side,
 * and payments stored before issue 271 keep the type it gave them).
 */
import type { Fyo } from 'fyo';
import { AccountTypeEnum } from 'models/baseModels/Account/types';
import { ModelNameEnum } from 'models/types';

export type CashSide = 'paymentAccount' | 'account';

/**
 * The side of a payment its cash or bank account is on, read from its two
 * accounts' types: `paymentAccount` when money comes in, `account` when it
 * goes out; null when the accounts don't say (one missing, or both alike).
 */
export async function cashSideOfAccounts(
  fyo: Fyo,
  payment: { account?: string | null; paymentAccount?: string | null }
): Promise<CashSide | null> {
  const typeOf = async (account?: string | null) =>
    account
      ? ((await fyo.getValue(ModelNameEnum.Account, account, 'accountType')) as
          | string
          | undefined)
      : undefined;
  const isCash = (type?: string) =>
    type === AccountTypeEnum.Bank || type === AccountTypeEnum.Cash;
  const isParty = (type?: string) =>
    type === AccountTypeEnum.Receivable || type === AccountTypeEnum.Payable;

  const onAccount = await typeOf(payment.account);
  const onPaymentAccount = await typeOf(payment.paymentAccount);
  if (isCash(onPaymentAccount) !== isCash(onAccount)) {
    return isCash(onPaymentAccount) ? 'paymentAccount' : 'account';
  }

  if (isParty(onAccount) !== isParty(onPaymentAccount)) {
    return isParty(onAccount) ? 'paymentAccount' : 'account';
  }

  return null;
}

export async function writeOffCashSide(
  fyo: Fyo,
  payment: {
    account?: string | null;
    paymentAccount?: string | null;
    paymentType?: string | null;
  }
): Promise<CashSide> {
  return (
    (await cashSideOfAccounts(fyo, payment)) ??
    (payment.paymentType === 'Pay' ? 'account' : 'paymentAccount')
  );
}
