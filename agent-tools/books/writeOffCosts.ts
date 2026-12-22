/**
 * Issue 272 (task wo1): the write-offs of payments inside a costs book's
 * costs. Read from the payments' posted rows on the book's cost accounts, so
 * a write-off account changed since, or one outside the costs (711), can't
 * make the line wrong. Who paid whom gives the side of the entry:
 *
 * - a customer pays us less: a cost (`notPaid`);
 * - we pay a supplier less, or refund a customer less: costs lowered
 *   (`letOff`, `letOffIncome` for a company);
 * - a supplier refunds us less: a cost (`notPaidBack`).
 *
 * Each is added up by itself: 10,000 a customer didn't pay is still in the
 * costs when another was refunded 10,000 less. A transfer between two cash
 * accounts (a fee kept back) is nobody's write-off. A cancelled payment
 * isn't in the rows a book reads.
 */
import type { Fyo } from 'fyo';
import { AccountTypeEnum } from 'models/baseModels/Account/types';
import { writeOffCashSide } from 'models/baseModels/Payment/writeOff';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { WRITE_OFF_COST_WORDS } from 'regional/books/vnWriteOffCosts';
import type { WriteOffCostKind } from 'regional/books/vnWriteOffCosts';
import type { Label } from 'regional/forms/types';
import type { LedgerEntry } from 'reports/types';
import { moneyToString } from '../money';

export interface WriteOffCost {
  kind: WriteOffCostKind;
  /** Above zero; for `letOff` and `letOffIncome`, what the costs are lower by. */
  amount: string;
  words: Label;
}

export const writeOffCostWords = (
  kind: WriteOffCostKind,
  amount: string
): Label => {
  const { vi, en } = WRITE_OFF_COST_WORDS[kind];
  const fill = (s: string) => s.split('{amount}').join(amount);
  return { local: fill(vi), en: fill(en) };
};

const isCash = (type?: string) =>
  type === AccountTypeEnum.Bank || type === AccountTypeEnum.Cash;

/** Whose payment it is: by what it settles, else by the party's account. */
async function isCustomers(
  fyo: Fyo,
  p: Record<string, string | null>,
  partyAccountType: string | undefined
): Promise<boolean> {
  const settles = (await fyo.db.getAllRaw('PaymentFor', {
    fields: ['referenceType'],
    filters: { parent: p.name as string },
    // Its first invoice, the same on every read.
    orderBy: 'idx',
    order: 'asc',
  })) as { referenceType: string | null }[];
  const of = settles.find((r) => r.referenceType)?.referenceType;
  if (of) return of === ModelNameEnum.SalesInvoice;
  if (partyAccountType === AccountTypeEnum.Receivable) return true;
  if (partyAccountType === AccountTypeEnum.Payable) return false;
  const role = p.party
    ? await fyo.getValue(ModelNameEnum.Party, p.party, 'role')
    : undefined;
  if (role === 'Customer' || role === 'Supplier') return role === 'Customer';
  return p.paymentType === 'Receive';
}

/** The lines of a costs book, from the rows it counted; [] with none. */
export async function writeOffCosts(
  fyo: Fyo,
  rows: LedgerEntry[],
  isCost: (account: string) => boolean,
  letOff: 'letOff' | 'letOffIncome'
): Promise<WriteOffCost[]> {
  const byPayment = new Map<string, LedgerEntry[]>();
  for (const r of rows)
    if (r.referenceType === 'Payment' && isCost(r.account))
      byPayment.set(r.referenceName, [
        ...(byPayment.get(r.referenceName) ?? []),
        r,
      ]);
  if (!byPayment.size) return [];
  const totals = new Map<WriteOffCostKind, Money>();
  const payments = (await fyo.db.getAllRaw('Payment', {
    fields: [
      'name',
      'party',
      'account',
      'paymentAccount',
      'paymentType',
      'writeoff',
    ],
    filters: { submitted: true, cancelled: false },
  })) as Record<string, string | null>[];
  for (const p of payments) {
    const mine = byPayment.get(String(p.name));
    if (!mine || fyo.pesa(p.writeoff ?? 0).isZero()) continue;
    // Its own two accounts aren't the write-off's.
    const net = mine
      .filter((r) => r.account !== p.account && r.account !== p.paymentAccount)
      .reduce((a, r) => a.add(r.debit ?? 0).sub(r.credit ?? 0), fyo.pesa(0));
    if (net.isZero()) continue;
    const cash = await writeOffCashSide(fyo, p);
    const other = cash === 'account' ? p.paymentAccount : p.account;
    const type = other
      ? ((await fyo.getValue(ModelNameEnum.Account, other, 'accountType')) as
          | string
          | undefined)
      : undefined;
    if (isCash(type)) continue;
    const kind = net.isNegative()
      ? letOff
      : (await isCustomers(fyo, p, type))
      ? 'notPaid'
      : 'notPaidBack';
    totals.set(kind, (totals.get(kind) ?? fyo.pesa(0)).add(net.abs()));
  }
  return (['notPaid', letOff, 'notPaidBack'] as const).flatMap((kind) => {
    const total = totals.get(kind);
    if (!total) return [];
    const amount = moneyToString(total);
    return [{ kind, amount, words: writeOffCostWords(kind, amount) }];
  });
}
