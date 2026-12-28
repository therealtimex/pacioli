import { amt, day } from './format';
import type { ForeignPaidBefore } from './view';

type T = (key: string, params?: Record<string, string>) => string;
type LeftOut = ForeignPaidBefore['leftOut'][number];
type TooMuch = ForeignPaidBefore['tooMuch'][number];
interface Line {
  text: string;
  documents: { schemaName: string; name: string }[];
}

const documents = (one: LeftOut | TooMuch) => [
  { schemaName: one.schemaName, name: one.name },
  ...one.payments.map((name) => ({ schemaName: 'Payment', name })),
];
/** By when it was paid: before the rates that were posted, or after them. */
const COUNTED = { before: 'counted', after: 'later', mixed: 'mixed' };
/** `loss` for a figure below 0, which is then shown without its minus. */
const result = (figure: string, currency: string) => ({
  way: figure.startsWith('-') ? 'loss' : 'gain',
  amount: `${amt(figure.replace('-', ''), currency)} ${currency}`,
});

/** Issue 432: an entry that pays more than about what is left. */
export const tooMuchLine = (one: TooMuch, t: T): Line => ({
  text: t('foreignPaidBefore.tooMuch.line', {
    left: `${amt(one.left, one.currency)} ${one.currency}`,
    more: `${amt(one.more, one.currency)} ${one.currency}`,
    invoice: one.name,
    payments: one.payments.join(', '),
    currency: one.currency,
  }),
  documents: documents(one),
});

/** One that year-end rates leave out as it was posted at a rate of 1. */
function atRateOneLine(one: LeftOut, currency: string, t: T): Line {
  const lines = [
    t('foreignPaidBefore.atRateOne', {
      invoice: one.name,
      currency: one.currency,
      books: currency,
      owed: `${amt(one.owed, one.currency)} ${one.currency}`,
    }),
  ];
  if (one.booked) {
    const { way, amount } = result(one.booked.gain, currency);
    const dates = one.booked.dates.map((date) => day(date)).join(', ');
    lines.push(t(`foreignPaidBefore.booked.${way}`, { dates, amount }));
  }
  return { text: lines.join(' '), documents: documents(one) };
}

/** Issue 432: an invoice that year-end rates leave out, and its figures. */
export function leftOutLine(one: LeftOut, currency: string, t: T): Line {
  if (one.atOne) return atRateOneLine(one, currency, t);
  const paid = !Number(one.owed);
  const before = one.countedBefore;
  const lines = [
    t(`foreignPaidBefore.leftOut.${paid ? 'paid' : 'part'}`, {
      invoice: one.name,
      payments: one.payments.join(', '),
      currency: one.currency,
      left: `${amt(one.owed, one.currency)} ${one.currency}`,
      bookValue: `${amt(one.bookValue, currency)} ${currency}`,
    }),
  ];
  if (before) {
    const { way, amount } = result(before.tooMuchGain, currency);
    lines.push(
      t(`foreignPaidBefore.${COUNTED[before.paid]}.${way}`, {
        dates: before.dates.map((date) => day(date)).join(', '),
        amount,
        payments: before.payments.join(', '),
      })
    );
  }
  if (one.gain) {
    const { way, amount } = result(one.gain, currency);
    lines.push(
      t(`foreignPaidBefore.${before ? 'inAll' : 'atRates'}.${way}`, { amount })
    );
  }
  return { text: lines.join(' '), documents: documents(one) };
}
