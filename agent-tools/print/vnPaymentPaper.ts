/**
 * Issue 266 (task py1): a Vietnamese company's payment, printed in
 * Vietnamese. The finance architect's rules, which the lead confirmed:
 *
 * - **The title goes by the type of the account the money moved on**, never
 *   by the payment method's name. Cash is a phiếu thu or phiếu chi; a bank
 *   payment isn't, since its paper for the books is the bank's own advice or
 *   statement; anything else is named by neither.
 * - **One layout for every regime.** None makes the circulars' form
 *   compulsory, so no form number is printed. Only the signatures differ, and
 *   whether the accounts (Nợ, Có) are shown.
 * - **In words, the money that moved**, exactly the figure printed.
 * - No approver's name is ever put in a signature space: it is no signature.
 *
 * The direction is read from the accounts, as it posts: a payment posted
 * before issue 271 can be stored with the wrong type.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { AccountTypeEnum } from 'models/baseModels/Account/types';
import { cashSideOfAccounts } from 'models/baseModels/Payment/writeOff';
import {
  companyCountryCode,
  organizationTypeOn,
} from 'models/organizationType';
import type { LedgerPosting } from 'models/Transactional/LedgerPosting';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { parseUnits } from '../decimal';
import type { PrintModel } from './printModel';
import { amountInVietnamese } from './vnWords';

export interface VnPaymentPaper {
  direction: 'in' | 'out';
  /** The type of the account the money moved on; `other` too when none moved. */
  movedOn: 'cash' | 'bank' | 'other';
  title: string;
  /** What the company is called on the paper. */
  unitLabel: string;
  /** The accounts it posts to; null where the regime's paper has none. */
  accounts: { debit: string[]; credit: string[] } | null;
  /** "Thu tiền theo SINV-1001"; null with no invoice: a line to fill in. */
  reason: string | null;
  /** The money that moved, in words. */
  inWords: string | null;
  /** Who signs, left to right; none on a paper that isn't cash. */
  signatures: { role: string; how: string }[];
}

const TITLES: Record<
  VnPaymentPaper['movedOn'],
  Record<VnPaymentPaper['direction'], string>
> = {
  cash: { in: 'Phiếu thu', out: 'Phiếu chi' },
  bank: {
    in: 'Xác nhận thu tiền qua ngân hàng',
    out: 'Xác nhận thanh toán qua ngân hàng',
  },
  other: { in: 'Xác nhận thu tiền', out: 'Xác nhận thanh toán' },
};

const DIRECTOR = 'Giám đốc';
const ACCOUNTANT = 'Kế toán trưởng';
const CASHIER = 'Thủ quỹ';
const MAKER = 'Người lập phiếu';
const PAYER = 'Người nộp tiền';
const PAYEE = 'Người nhận tiền';
const OWNER = 'Người đại diện';

/** By regime, in the order of its own form. */
function signersOf(regime: string | null, direction: 'in' | 'out'): string[] {
  const cameIn = direction === 'in';
  if (regime === 'household' || regime === 'landlord')
    return [OWNER, MAKER, cameIn ? PAYER : PAYEE];
  if (regime === 'micro')
    return cameIn
      ? [DIRECTOR, ACCOUNTANT, PAYER, CASHIER]
      : [DIRECTOR, ACCOUNTANT, CASHIER, PAYEE];
  return cameIn
    ? [DIRECTOR, ACCOUNTANT, PAYER, MAKER, CASHIER]
    : [DIRECTOR, ACCOUNTANT, CASHIER, MAKER, PAYEE];
}

/**
 * The accounts it posted to, each on the side its rows come to: before issue
 * 263 a write-off went through the cash account twice. A draft's are those it
 * will post to; none while it can't be posted yet.
 */
async function accountsOf(
  fyo: Fyo,
  doc: Doc
): Promise<{ debit: string[]; credit: string[] }> {
  const rows = doc.submitted
    ? ((await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
        fields: ['name', 'account', 'debit', 'credit', 'reverts'],
        filters: {
          referenceType: doc.schemaName,
          referenceName: doc.name as string,
        },
        orderBy: 'name',
        order: 'asc',
      })) as Record<string, unknown>[])
    : await draftRows(doc);
  const net = new Map<string, Money>();
  for (const row of rows) {
    if (row.reverts) continue;
    const account = row.account as string;
    const amount = fyo
      .pesa((row.debit as string) ?? 0)
      .sub(fyo.pesa((row.credit as string) ?? 0));
    net.set(account, net.get(account)?.add(amount) ?? amount);
  }
  const named = async (keep: (n: Money) => boolean) =>
    Promise.all(
      [...net]
        .filter(([, n]) => keep(n))
        .map(
          async ([account]) =>
            ((await fyo.getValue(
              ModelNameEnum.Account,
              account,
              'accountNumber'
            )) as string | null) || account
        )
    );
  return {
    debit: await named((n) => n.isPositive()),
    credit: await named((n) => n.isNegative()),
  };
}

async function draftRows(doc: Doc): Promise<Record<string, unknown>[]> {
  try {
    const posting = await (
      doc as unknown as { buildPosting(): Promise<LedgerPosting> }
    ).buildPosting();
    return posting.entries.map((e) => ({
      account: e.account,
      debit: e.debit?.store,
      credit: e.credit?.store,
    }));
  } catch {
    return [];
  }
}

/** The payment's model with its Vietnamese paper, when it has one. */
export async function withVnPaymentPaper(
  fyo: Fyo,
  doc: Doc,
  model: PrintModel
): Promise<PrintModel> {
  const payment = model.payment;
  if (
    !payment ||
    model.language !== 'vi' ||
    (await companyCountryCode(fyo)) !== 'vn'
  )
    return model;

  const account = doc.account as string | null;
  const paymentAccount = doc.paymentAccount as string | null;
  const side =
    (await cashSideOfAccounts(fyo, { account, paymentAccount })) ??
    (payment.paymentType === 'Pay' ? 'account' : 'paymentAccount');
  const direction = side === 'paymentAccount' ? 'in' : 'out';
  const moved = payment.money?.moved ?? payment.amount;
  const moneyOn = side === 'paymentAccount' ? paymentAccount : account;
  const type =
    moneyOn && parseUnits(moved)
      ? await fyo.getValue(ModelNameEnum.Account, moneyOn, 'accountType')
      : null;
  const movedOn =
    type === AccountTypeEnum.Cash
      ? 'cash'
      : type === AccountTypeEnum.Bank
      ? 'bank'
      : 'other';

  const regime = await organizationTypeOn(fyo, model.date ?? '');
  const household = regime === 'household' || regime === 'landlord';
  const invoices = payment.for.map((f) => f.referenceName).join(', ');
  return {
    ...model,
    vnPaymentPaper: {
      direction,
      movedOn,
      title: TITLES[movedOn][direction],
      unitLabel: household ? 'Hộ, cá nhân kinh doanh' : 'Đơn vị',
      accounts:
        household || regime === 'micro' ? null : await accountsOf(fyo, doc),
      reason: invoices
        ? `${direction === 'in' ? 'Thu tiền theo' : 'Thanh toán'} ${invoices}`
        : null,
      inWords: amountInVietnamese(moved, model.currency),
      signatures:
        movedOn === 'cash'
          ? signersOf(regime, direction).map((role) => ({
              role,
              how:
                role === DIRECTOR ? '(Ký, họ tên, đóng dấu)' : '(Ký, họ tên)',
            }))
          : [],
    },
  };
}
