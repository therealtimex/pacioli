/**
 * Issue 263 (task wo1): until then a payment with a write-off put its whole
 * amount through the cash account and the write-off back out of it (Dr 111
 * 110,000, Cr 111 10,000 for 100,000 received). The balance is right; both
 * movements are too high by the write-off. Those payments keep their rows,
 * so a book of the cash account and F01-DNN say it in one line.
 *
 * Found from the ledger and the payment, nothing stored: a live payment
 * whose cash account has exactly the whole amount on its own side and the
 * write-off on the other. A payment posted since has one cash row. One
 * whose write-off account is its cash account isn't taken: its rows are
 * merged, so they don't show that shape. A transfer has no write-off; one
 * that has (a fee kept back) is taken, on the account the write-off came
 * out of. A cancelled payment isn't in the ledger rows a book reads.
 */
import type { Fyo } from 'fyo';
import { writeOffCashSide } from 'models/baseModels/Payment/writeOff';
import type { Money } from 'pesa';
import type { Label } from 'regional/forms/types';
import type { LedgerEntry } from 'reports/types';

/**
 * What a tax book reads wrong from such a payment, when it also made VAT
 * held until payment due (vat.ts): the write-off going out of cash looked
 * like money paid to the tax office, so `paid` and the period's tax each
 * have it too much; `payable`, the same where the book has no paid row
 * (S1); `refunded`, its mirror on input tax. The closing is right.
 */
export interface OldWriteOffTax {
  kind: 'paid' | 'payable' | 'refunded';
  amount: string;
  words: Label;
}

/** What a section, or an account of F01-DNN, has too much on each side. */
export interface OldWriteOffs {
  amount: string;
  words: Label;
}

/** The row that took a write-off back out of cash, by its name: its amount. */
export async function oldWriteOffRows(
  fyo: Fyo,
  rows: LedgerEntry[]
): Promise<Map<LedgerEntry['name'], Money>> {
  const out = new Map<LedgerEntry['name'], Money>();
  const byPayment = new Map<string, LedgerEntry[]>();
  for (const r of rows) {
    if (r.referenceType !== 'Payment') continue;
    const of = byPayment.get(r.referenceName);
    if (of) of.push(r);
    else byPayment.set(r.referenceName, [r]);
  }
  if (!byPayment.size) return out;
  const payments = (await fyo.db.getAllRaw('Payment', {
    fields: [
      'name',
      'account',
      'paymentAccount',
      'paymentType',
      'amount',
      'writeoff',
    ],
    filters: { submitted: true, cancelled: false },
  })) as Record<string, string | null>[];
  for (const p of payments) {
    const off = fyo.pesa(p.writeoff ?? 0);
    const mine = byPayment.get(String(p.name));
    if (off.isZero() || !mine) continue;
    const side = await writeOffCashSide(fyo, p);
    const on = mine.filter((r) => r.account === p[side]);
    const received = side === 'paymentAccount';
    const has = (r: LedgerEntry, which: 'debit' | 'credit') =>
      fyo.pesa(0).add(r[which] ?? 0);
    const only = (which: 'debit' | 'credit', value: Money) => {
      const found = on.filter((r) => !has(r, which).isZero());
      return found.length === 1 && has(found[0], which).eq(value)
        ? found[0]
        : null;
    };
    const whole = only(received ? 'debit' : 'credit', fyo.pesa(p.amount ?? 0));
    const back = only(received ? 'credit' : 'debit', off);
    if (whole && back) out.set(back.name, off);
  }
  return out;
}

/** Under a book's section (finance-architect's words, task rcp1). */
export const oldWriteOffWords = (amount: string): Label => ({
  local: `Số phát sinh thu và chi đều gồm ${amount} không thực thu, thực chi: chênh lệch được ghi giảm khi thanh toán. Số dư là đúng.`,
  en: `Money in and money out each include ${amount} that didn't move: differences closed on payments. The balance is right.`,
});

/** Under F01-DNN, where 111 and 112 are rows of one table. */
export const oldWriteOffFormWords = (
  account: string,
  amount: string
): Label => ({
  local: `Tài khoản ${account}: số phát sinh Nợ và Có đều gồm ${amount} không thực thu, thực chi: chênh lệch được ghi giảm khi thanh toán. Số dư là đúng.`,
  en: `Account ${account}: debits and credits each include ${amount} that didn't move: differences closed on payments. The balance is right.`,
});

/**
 * Under a tax book, where a write-off read as tax paid or refunded
 * (finance-architect's words, task wo1).
 */
export const oldWriteOffTaxWords = (
  kind: OldWriteOffTax['kind'],
  amount: string
): Label =>
  ({
    paid: {
      local: `Số thuế phát sinh và số thuế đã nộp trong kỳ đều bị tính thừa ${amount} do chênh lệch được ghi giảm khi thanh toán, không phải tiền thuế đã nộp. Số cuối kỳ là đúng.`,
      en: `The period's tax and the tax paid are each ${amount} too high: differences closed on payments. No tax was paid by them. The closing amount is right.`,
    },
    payable: {
      local: `Số thuế phải nộp ở đây bị tính thừa ${amount} do chênh lệch được ghi giảm khi thanh toán. Đừng nộp thuế theo dòng này. Số dư tài khoản thuế là đúng.`,
      en: `The tax payable here is ${amount} too high: differences closed on payments. Don't pay from this line. The tax account's balance is right.`,
    },
    refunded: {
      local: `Số thuế đầu vào và số thuế đã được hoàn trong kỳ đều bị tính thừa ${amount} do chênh lệch được ghi giảm khi thanh toán, không phải tiền thuế được hoàn. Số cuối kỳ là đúng.`,
      en: `Input tax and the tax refunded are each ${amount} too high: differences closed on payments. No tax was refunded by them. The closing amount is right.`,
    },
  }[kind]);

/** Every line under a section, its amounts as `format` writes them. */
export const linesUnder = (
  section: { oldWriteOffs?: OldWriteOffs; oldWriteOffTax?: OldWriteOffTax[] },
  format: (amount: string) => string = (a) => a
): Label[] => [
  ...(section.oldWriteOffs
    ? [oldWriteOffWords(format(section.oldWriteOffs.amount))]
    : []),
  ...(section.oldWriteOffTax ?? []).map((x) =>
    oldWriteOffTaxWords(x.kind, format(x.amount))
  ),
];
