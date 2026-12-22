/**
 * Task ac1 (issue 245; Product/UX's v0.4.38 check, P1): how a payment with a
 * write-off is named by its figures: the money that moved first, then what
 * was written off, then the debt settled: "100,000 VND received · 10,000
 * written off · 110,000 settled". Its amount alone, beside "Payment
 * received", would say more was received than was. The figures are the
 * server's (agent-tools/paymentMoney.ts), never worked out here. No Vue and
 * no session, so inbox.ts and the specs can use it.
 */
import type { PaymentMoney } from './view';

type Tr = (key: string, params?: Record<string, string | number>) => string;

export interface PaymentPart {
  key: 'moved' | 'writtenOff' | 'settled';
  text: string;
}

/** `money` writes the figure with its currency; `num`, without. */
export function paymentParts(
  t: Tr,
  p: PaymentMoney,
  money: (amount: string) => string,
  num: (amount: string) => string = money
): PaymentPart[] {
  return [
    {
      key: 'moved',
      text: t(
        p.paymentType === 'Pay' ? 'paymentMoney.paid' : 'paymentMoney.received',
        { amount: money(p.moved) }
      ),
    },
    {
      key: 'writtenOff',
      text: t('paymentMoney.writtenOff', { amount: num(p.writtenOff) }),
    },
    {
      key: 'settled',
      text: t('paymentMoney.settled', { amount: num(p.settled) }),
    },
  ];
}

/** The same on one line, for a sentence or a cell of text. */
export const paymentText = (...args: Parameters<typeof paymentParts>) =>
  paymentParts(...args)
    .map((x) => x.text)
    .join(' · ');
